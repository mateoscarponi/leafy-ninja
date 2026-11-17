import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { StaticBuilder, mat4, rng, jitter } from './StaticBuilder.js';
import { glowTexture, neonTexture, signTexture, floorLabelTexture } from './textures.js';
import { KEYS, KEY_SIZE } from './Keycaps.js';
import { voxelTree, voxelRock } from './Voxels.js';
import { buildGreatOak } from './GreatOak.js';
import { CoffeeStand } from './CoffeeStand.js';
import { buildTravelTree } from './TravelTree.js';

const TAU = Math.PI * 2;
const UP = new THREE.Vector3(0, 1, 0);

// Disposición general del mapa (coordenadas en metros, Y hacia arriba).
// Al frente el parkour, a la izquierda Works y a la derecha About.
export const LAYOUT = {
  plaza: { x: 0, z: 0, r: 11 },
  play: { x: 0, z: -30, r: 8.5 },
  works: { x: -32, z: 0, r: 9.5 },
  about: { x: 32, z: 0, r: 8.5 },
};

export class World {
  constructor(engine, palette, site) {
    this.engine = engine;
    this.p = palette;
    this.site = site;
    this.b = new StaticBuilder();
    this.rand = rng(2026);
    this.group = new THREE.Group();
    this.group.name = 'world';
    engine.scene.add(this.group);

    this.avoid = []; // zonas libres de decoración: {x, z, r}
    this.spots = {};
    this.pads = [];
    this.fireflyAreas = [];
    this.zones = [];
    this.stars = [];
    this.leafSources = []; // copas de los árboles: de ahí caen las hojas
    this.litter = []; // lugares donde quedan hojas en el piso
    this.wisps = []; // vapor y humo: {x, y, z, w, h, color, strength}
    this.uWindT = { value: 0 };
    this.uFocus = { value: new THREE.Vector3() };
    this.uTube = { value: 1 };

    this._plaza();
    this._works();
    this._about();
    this._playground();
    this._bridges();
    this.coffee = new CoffeeStand(this);
    this._decorate();
    this._distant();
    buildGreatOak(this); // el árbol de la zona 5: se ve desde el comienzo

    this._materials();
    const { meshes, collider, surface } = this.b.build(this.materials);
    for (const mesh of Object.values(meshes)) this.group.add(mesh);
    meshes.std.castShadow = true;
    meshes.std.receiveShadow = true;
    meshes.canopy.castShadow = true;
    meshes.canopy.receiveShadow = true;
    if (meshes.pool) meshes.pool.renderOrder = 2;
    this.meshes = meshes;
    this.collider = collider;
    this.bvh = collider.geometry.boundsTree;
    this.surfaceBvh = surface;

    this._lights();
    this._environment();
  }

  // ── Materiales compartidos ────────────────────────────────────────────────
  _materials() {
    const canopy = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0, envMapIntensity: 0.4 });
    // Brisa en la copa: desplaza los vértices según su posición, así las caras
    // vecinas se mueven igual y no se abren grietas entre vóxeles.
    canopy.onBeforeCompile = (s) => {
      s.uniforms.uWindT = this.uWindT;
      s.uniforms.uFocus = this.uFocus;
      s.uniforms.uTube = this.uTube;
      // Si una copa queda entre la cámara y el personaje (o la cámara se mete
      // adentro), esa parte se calada con un tramado: nunca tapa la vista.
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uFocus;\nuniform float uTube;\nvarying vec3 vCanopyPos;').replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
        if (uTube > 0.5) {
          vec3 ab = uFocus - cameraPosition;
          vec3 ap = vCanopyPos - cameraPosition;
          float seg = clamp(dot(ap, ab) / max(dot(ab, ab), 0.001), 0.0, 1.0);
          float dist = length(ap - ab * seg);
          float radius = mix(7.0, 1.5, sqrt(seg));
          float keep = smoothstep(radius * 0.6, radius, dist);
          if (seg < 0.995 && keep < 1.0) {
            float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
            if (keep < noise) discard;
          }
        }`,
      );
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWindT;\nvarying vec3 vCanopyPos;').replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float wA = sin(uWindT * 1.15 + position.x * 0.7 + position.z * 0.5) + sin(uWindT * 2.1 + position.y * 1.3 + position.x * 0.4) * 0.5;
        float wB = cos(uWindT * 0.95 + position.z * 0.8 + position.y * 0.6);
        transformed.x += wA * 0.03;
        transformed.z += wB * 0.03;
        transformed.y += wA * wB * 0.012;
        vCanopyPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
    };
    canopy.customProgramCacheKey = () => 'canopy-wind';

    this.materials = {
      std: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84, metalness: 0, envMapIntensity: 0.55 }),
      glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
      pool: new THREE.MeshBasicMaterial({
        vertexColors: true,
        map: glowTexture(),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
      canopy,
    };
  }

  _lights() {
    const p = this.p;
    const hemi = new THREE.HemisphereLight(p.hemiSky, p.hemiGround, 1.2);
    this.engine.scene.add(hemi);
    this.hemi = hemi;

    const sun = new THREE.DirectionalLight(p.sunLight, 2.35);
    sun.shadow.camera.left = -17;
    sun.shadow.camera.right = 17;
    sun.shadow.camera.top = 17;
    sun.shadow.camera.bottom = -17;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 90;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.045;
    sun.shadow.radius = 2.5;
    this.lightDir = new THREE.Vector3(-0.5, 0.82, 0.46).normalize();
    this.engine.scene.add(sun);
    this.engine.scene.add(sun.target);
    this.sun = sun;

    const applyQuality = (q) => {
      sun.castShadow = q.shadows;
      if (sun.shadow.mapSize.x !== q.shadowSize) {
        sun.shadow.mapSize.set(q.shadowSize, q.shadowSize);
        sun.shadow.map?.dispose();
        sun.shadow.map = null;
      }
    };
    this.engine.on('quality', applyQuality);
    applyQuality(this.engine.quality);

    this.fogDensity = 0.0072;
    this.engine.scene.fog = new THREE.FogExp2(p.fog, this.fogDensity);
  }

  // Mapa de entorno chiquito y coherente con la paleta (reflejos del personaje).
  _environment() {
    const p = this.p;
    const envScene = new THREE.Scene();
    const sphere = new THREE.SphereGeometry(10, 24, 12);
    const colors = [];
    const top = new THREE.Color(p.skyMid).multiplyScalar(0.7);
    const mid = new THREE.Color(p.skyHorizon).multiplyScalar(0.8);
    const bottom = new THREE.Color(p.hemiGround).multiplyScalar(0.55);
    const pos = sphere.attributes.position;
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / 10;
      if (y > 0) c.copy(mid).lerp(top, y);
      else c.copy(mid).lerp(bottom, -y);
      colors.push(c.r, c.g, c.b);
    }
    sphere.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    envScene.add(new THREE.Mesh(sphere, new THREE.MeshBasicMaterial({ side: THREE.BackSide, vertexColors: true })));
    const panel = (hex, k, x, y, z, s) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(s, s), new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k), side: THREE.DoubleSide }));
      m.position.set(x, y, z);
      m.lookAt(0, 0, 0);
      envScene.add(m);
    };
    panel(p.sun, 5, -4.5, 3.5, -6, 3.2);
    panel(p.glow, 2.2, 6, 1.5, 2, 2.6);
    panel(p.lampWarm, 2.4, -5, 0.5, 5, 2.4);
    panel(p.glowRust, 1.6, 2, -2, -7, 2.4);
    const pmrem = new THREE.PMREMGenerator(this.engine.renderer);
    const rt = pmrem.fromScene(envScene, 0.02);
    this.engine.scene.environment = rt.texture;
    pmrem.dispose();
    envScene.traverse((o) => {
      o.geometry?.dispose();
      o.material?.dispose();
    });
  }

  // ── Piezas reutilizables ──────────────────────────────────────────────────
  island({ x, z, r, seed = 1, grass = this.p.grass }) {
    const b = this.b;
    const p = this.p;
    b.add(new THREE.CylinderGeometry(r, r, 0.6, 64, 1), { color: grass, matrix: mat4([x, -0.3, z]), collide: true });
    // Borde redondeado de pasto.
    b.add(new THREE.TorusGeometry(r - 0.02, 0.2, 6, 64), { color: p.grassDark, matrix: mat4([x, -0.16, z], [Math.PI / 2, 0, 0]) });
    // Banda de tierra.
    const band = new THREE.CylinderGeometry(r * 1.0, r * 0.9, 1.4, 44, 2);
    band.translate(0, -0.7, 0);
    jitter(band, 0.28, seed, true);
    b.add(band, { color: p.soil, matrix: mat4([x, -0.58, z]), flat: true });
    // Roca invertida.
    const h = r * 1.3;
    const cone = new THREE.ConeGeometry(r * 0.9, h, 11, 5);
    cone.translate(0, h / 2, 0);
    cone.rotateX(Math.PI);
    jitter(cone, r * 0.16, seed + 3, true);
    b.add(cone, { color: p.rock, matrix: mat4([x, -1.95, z]), flat: true });
    // Rocas colgantes.
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * TAU + this.rand() * 0.8;
      const s = r * (0.12 + this.rand() * 0.1);
      const g = jitter(new THREE.IcosahedronGeometry(s, 0), s * 0.4, seed + k);
      const rr = r * (0.55 + this.rand() * 0.3);
      b.add(g, { color: p.rockDark, matrix: mat4([x + Math.cos(a) * rr, -2.4 - this.rand() * r * 0.5, z + Math.sin(a) * rr], [this.rand(), this.rand(), this.rand()]), flat: true });
    }
    this.fireflyAreas.push({ x, z, y: 0, radius: r * 0.95, height: 3.2, count: Math.round(r * 1.5) });
    this.litter.push({ x, z, r: r - 0.5, weight: r * r * 0.4 });
  }

  rbox(w, h, d, radius = 0.12, seg = 2) {
    return new RoundedBoxGeometry(w, h, d, seg, Math.min(radius, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001));
  }

  lamp(x, z, h = 2.7) {
    const b = this.b;
    const p = this.p;
    b.add(new THREE.CylinderGeometry(0.2, 0.27, 0.22, 10), { color: p.metal, matrix: mat4([x, 0.11, z]), collide: true });
    b.add(new THREE.CylinderGeometry(0.055, 0.075, h, 8), { color: p.metal, matrix: mat4([x, h / 2, z]), collide: true });
    b.add(new THREE.ConeGeometry(0.3, 0.24, 10, 1, true), { color: p.walnut, matrix: mat4([x, h + 0.12, z]) });
    b.add(new THREE.SphereGeometry(0.15, 12, 8), { color: p.lampWarm, intensity: 3.2, layer: 'glow', matrix: mat4([x, h - 0.02, z]) });
    b.add(new THREE.PlaneGeometry(4.2, 4.2), { color: p.lampWarm, intensity: 0.42, layer: 'pool', matrix: mat4([x, 0.035, z], [-Math.PI / 2, 0, 0]) });
    this.avoid.push({ x, z, r: 0.6 });
  }

  // Árbol de vóxeles con los colores de Built by Oak.
  tree(x, z, { kind = 'oak', set = 'honey', seed = (x * 13 + z * 7) | 0, voxel = 0.34, flatTop = null } = {}) {
    const b = this.b;
    const t = voxelTree({ seed: Math.abs(seed) + 1, kind, set, voxel, flatTop });
    const matrix = mat4([x, 0, z]);
    b.addRaw(t.canopy, { layer: 'canopy', matrix });
    b.addRaw(t.trunk, { layer: 'std', matrix });
    // La copa es sólida: choca con el personaje y se puede subir y caminar arriba.
    b.addCollider(t.canopy, matrix);
    t.canopy.dispose();
    t.trunk.dispose();
    b.addCollider(new THREE.CylinderGeometry(t.trunkRadius, t.trunkRadius * 1.15, t.height, 8), mat4([x, t.height / 2, z]), { ghost: true });
    for (const l of t.lobes) this.leafSources.push({ x: x + l.x, y: l.y, z: z + l.z, rx: l.rx, ry: l.ry, rz: l.rz });
    this.litter.push({ x, z, r: t.canopyRadius * 1.15, weight: t.canopyRadius * t.canopyRadius * 5.5, inner: t.trunkRadius + 0.2 });
    this.avoid.push({ x, z, r: 0.9 });
    return t;
  }

  rock(x, z, s = 1, collide = true) {
    const t = voxelRock({ seed: Math.abs((x * 7 + z * 3) | 0) + 1, scale: s });
    this.b.addRaw(t.geometry, { matrix: mat4([x, 0, z], [0, this.rand() * TAU, 0]) });
    t.geometry.dispose();
    if (collide) {
      const c = new THREE.CylinderGeometry(t.radius * 0.85, t.radius, t.height * 0.95, 8);
      this.b.addCollider(c, mat4([x, (t.height * 0.95) / 2, z]));
    }
    this.avoid.push({ x, z, r: t.radius + 0.25 });
  }

  signpost(x, z, rotY, text, arrow) {
    const b = this.b;
    const p = this.p;
    b.add(new THREE.CylinderGeometry(0.07, 0.09, 2.1, 8), { color: p.woodDark, matrix: mat4([x, 1.05, z]), collide: true });
    const board = this.rbox(1.9, 0.62, 0.1, 0.08);
    const m = mat4([x, 1.72, z], [0, rotY, 0]);
    b.add(board, { color: p.wood, matrix: m });
    // Texto en ambas caras.
    const tex = signTexture(text, { bg: p.ninjaWrap, fg: p.metal, accent: p.accent, arrow });
    const front = new THREE.PlaneGeometry(1.76, 0.5);
    front.translate(0, 0, 0.056);
    const back = new THREE.PlaneGeometry(1.76, 0.5);
    back.rotateY(Math.PI);
    back.translate(0, 0, -0.056);
    const mesh = new THREE.Mesh(mergeGeometries([front, back]), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }));
    mesh.position.set(x, 1.72, z);
    mesh.rotation.y = rotY;
    mesh.castShadow = true;
    this.group.add(mesh);
    this.avoid.push({ x, z, r: 0.5 });
  }

  floorLabel(text, x, z, w = 3.2, color = this.p.ink) {
    const tex = floorLabelTexture(text, color);
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, w / 4),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.8, polygonOffset: true, polygonOffsetFactor: -3 }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.04, z);
    mesh.renderOrder = 3;
    this.group.add(mesh);
  }

  // ── Islas ─────────────────────────────────────────────────────────────────
  _plaza() {
    const { x, z, r } = LAYOUT.plaza;
    const b = this.b;
    const p = this.p;
    this.island({ x, z, r, seed: 3 });

    // Plataforma de inicio con anillo luminoso.
    b.add(new THREE.CylinderGeometry(2.1, 2.2, 0.14, 48), { color: p.path, matrix: mat4([0, -0.03, 1.4]), collide: true });
    b.add(new THREE.TorusGeometry(1.8, 0.045, 6, 72), { color: p.glow, intensity: 1.7, layer: 'glow', matrix: mat4([0, 0.05, 1.4], [Math.PI / 2, 0, 0]) });
    this.avoid.push({ x: 0, z: 1.4, r: 2.6 });

    // Senderos de piedras hacia cada puente.
    const path = (ax, az) => {
      for (let d = 2.9; d < r - 0.2; d += 0.95) {
        const jx = (this.rand() - 0.5) * 0.35;
        const sx = ax * d + az * jx;
        const sz = 1.4 * (1 - d / r) + az * d + ax * jx;
        const rr = 0.42 + this.rand() * 0.14;
        b.add(new THREE.CylinderGeometry(rr, rr * 1.05, 0.08, 10), { color: this.rand() > 0.5 ? p.path : p.pathDark, matrix: mat4([sx, 0.0, sz], [0, this.rand() * TAU, 0]) });
        this.avoid.push({ x: sx, z: sz, r: 0.75 });
      }
    };
    path(0, -1);
    path(1, 0);
    path(-1, 0);

    // Faroles en diagonal.
    for (const a of [0.25, 0.75, 1.25, 1.75]) this.lamp(Math.cos(a * Math.PI) * 9.4, Math.sin(a * Math.PI) * 9.4);

    // Árboles y rocas.
    this.tree(8.2, 4.6, { kind: 'oak', set: 'honey', seed: 11 });
    this.tree(-8.4, 4.2, { kind: 'oak', set: 'copper', seed: 23 });
    this.tree(-5.4, -8.4, { kind: 'tall', set: 'honey', seed: 37 });
    this.tree(5.8, -8.2, { kind: 'oak', set: 'birch', seed: 41 });
    this.tree(1.6, 8.6, { kind: 'sapling', set: 'copper', seed: 53 });
    this.rock(-6.2, 7.6, 1.1);
    this.rock(4.6, 8.9, 0.7);
    this.rock(-9.4, -2.8, 0.8);

    // Carteles en la entrada de cada puente.
    this.signpost(2.3, -9.3, 0, 'PLAY', '▲');
    this.signpost(9.3, 2.3, -Math.PI / 2, 'ABOUT', '▶');
    this.signpost(-9.3, 2.3, Math.PI / 2, 'WORKS', '◀');

    // Cartel luminoso con el nombre: flota detrás de la torre.
    const neon = new THREE.Mesh(
      new THREE.PlaneGeometry(18, 4.5),
      new THREE.MeshBasicMaterial({ map: neonTexture(this.site.neon, p.glow), transparent: true, depthWrite: false, fog: false, color: new THREE.Color(1.5, 1.45, 1.35) }),
    );
    neon.position.set(0, 16.5, -58);
    neon.renderOrder = 5;
    this.group.add(neon);
    this.neon = neon;

    // Leyendas pintadas en el piso del tutorial.
    this.floorLabel('MOVE', -3.3, -2.15, 2.6);
    this.floorLabel('JUMP ×3', 2.9, -2.15, 3.0);
    this.avoid.push({ x: -3.3, z: -3.6, r: 2.0 }, { x: 2.9, z: -3.4, r: 2.2 });

    // Teclas del tutorial: colisión y bases (las teclas animadas las crea Keycaps.js).
    for (const k of KEYS) {
      const lift = k.lift || 0;
      b.addCollider(new THREE.BoxGeometry(k.w || KEY_SIZE.w, KEY_SIZE.h + lift, KEY_SIZE.d), mat4([k.x, (KEY_SIZE.h + lift) / 2, k.z]));
      // Escalón bajo las teclas elevadas (para que se lean detrás de la fila de adelante).
      if (lift) b.add(this.rbox((k.w || KEY_SIZE.w) + 0.08, lift, KEY_SIZE.d + 0.08, 0.05), { color: p.metal, matrix: mat4([k.x, lift / 2, k.z]) });
    }
    b.add(this.rbox(3.5, 0.1, 2.45, 0.05), { color: p.metal, matrix: mat4([-3.3, 0.03, -4.17]) });
    b.add(this.rbox(3.4, 0.1, 1.3, 0.05), { color: p.metal, matrix: mat4([2.9, 0.03, -3.62]) });

    this.spots.spawn = new THREE.Vector3(0, 0.1, 1.6);
  }

  _works() {
    const { r } = LAYOUT.works;
    const b = this.b;
    const p = this.p;
    this.island({ x: LAYOUT.works.x, z: LAYOUT.works.z, r, seed: 5, grass: p.grassDark });

    // La isla se arma en un marco local: lz crece hacia la plaza y lx hacia la
    // izquierda de quien entra. L() lo pasa a coordenadas del mundo.
    const L = (lx, y, lz) => [LAYOUT.works.x + lz, y, LAYOUT.works.z - lx];
    const LR = Math.PI / 2;

    // Pantalla gigante: marco, patas y bordes luminosos.
    const sz = -6.0;
    const cy = 5.05;
    b.add(this.rbox(12.0, 7.1, 0.5, 0.18), { color: p.metal, matrix: mat4(L(0, cy, sz - 0.28), [0, LR, 0]), collide: true });
    const trim = (w, h, px, py) => b.add(this.rbox(w, h, 0.08, 0.03), { color: p.glow, intensity: 1.6, layer: 'glow', matrix: mat4(L(px, py, sz), [0, LR, 0]) });
    trim(11.7, 0.08, 0, cy + 3.36);
    trim(11.7, 0.08, 0, cy - 3.36);
    trim(0.08, 6.7, -5.86, cy);
    trim(0.08, 6.7, 5.86, cy);
    for (const lx of [-4.4, 4.4]) {
      b.add(this.rbox(0.5, 1.6, 0.5, 0.1), { color: p.walnut, matrix: mat4(L(lx, 0.8, sz - 0.3), [0, LR, 0]), collide: true });
      b.add(this.rbox(1.2, 0.2, 1.0, 0.08), { color: p.walnut, matrix: mat4(L(lx, 0.1, sz - 0.3), [0, LR, 0]), collide: true });
    }
    const [ax, ay, az] = L(0, cy, sz);
    this.screenAnchor = { position: new THREE.Vector3(ax, ay, az), width: 11.2, height: 6.3, rotationY: LR };
    const av = (lx, lz, rr) => {
      const [wx, , wz] = L(lx, 0, lz);
      this.avoid.push({ x: wx, z: wz, r: rr });
    };
    av(0, sz, 6.4);
    av(-3, sz + 1.2, 3);
    av(3, sz + 1.2, 3);

    // Pilares de entrada con faroles (a los costados, no tapan la cámara).
    for (const s of [-1, 1]) {
      const px = s * 2.4;
      const lz = 8.5;
      b.add(new THREE.CylinderGeometry(0.2, 0.27, 2.6, 10), { color: p.woodDark, matrix: mat4(L(px, 1.3, lz)), collide: true });
      b.add(new THREE.CylinderGeometry(0.3, 0.3, 0.16, 12), { color: p.walnut, matrix: mat4(L(px, 2.66, lz)) });
      b.add(new THREE.SphereGeometry(0.25, 16, 12), { color: p.lampWarm, intensity: 2.6, layer: 'glow', matrix: mat4(L(px, 2.98, lz)) });
      b.add(new THREE.TorusGeometry(0.29, 0.035, 6, 28), { color: p.glow, intensity: 1.8, layer: 'glow', matrix: mat4(L(px, 0.9, lz), [Math.PI / 2, 0, 0]) });
      b.add(new THREE.PlaneGeometry(3, 3), { color: p.lampWarm, intensity: 0.32, layer: 'pool', matrix: mat4(L(px, 0.035, lz), [-Math.PI / 2, 0, 0]) });
      av(px, lz, 0.8);
    }

    // Pedestales a los costados (se puede saltar encima).
    const peds = [
      [-6.6, 2.6, 1.0],
      [-6.4, -2.6, 1.5],
      [6.6, 2.6, 1.3],
      [6.9, -2.2, 0.9],
    ];
    peds.forEach(([px, pz, ph], i) => {
      b.add(new THREE.CylinderGeometry(0.62, 0.72, ph, 12), { color: p.path, matrix: mat4(L(px, ph / 2, pz)), collide: true });
      b.add(new THREE.TorusGeometry(0.62, 0.04, 6, 32), { color: [p.glow, p.glowRust, p.lampWarm, p.glowPaper][i], intensity: 1.8, layer: 'glow', matrix: mat4(L(px, ph + 0.02, pz), [Math.PI / 2, 0, 0]) });
      av(px, pz, 1.0);
    });

    const lampA = L(-7.6, 0, 6.4);
    const lampB = L(7.6, 0, 6.4);
    this.lamp(lampA[0], lampA[2]);
    this.lamp(lampB[0], lampB[2]);
    const t1 = L(-7.2, 0, -6.4);
    const t2 = L(7.6, 0, -6.0);
    this.tree(t1[0], t1[2], { kind: 'tall', set: 'copper', seed: 61 });
    this.tree(t2[0], t2[2], { kind: 'oak', set: 'honey', seed: 67 });

    const [px, , pz] = L(-4.3, 0, -4.0);
    this.spots.worksPresenter = new THREE.Vector3(px, 0.1, pz);
    const [zx, , zz] = L(0, 0, 5.4);
    this.zones.push({ id: 'works', route: '/works', x: zx, z: zz, radius: 2.0, color: p.glow });
    this.avoid.push({ x: zx, z: zz, r: 2.4 });

    const [s1x, , s1z] = L(-6.4, 0, 0.2);
    const [s2x, , s2z] = L(-6.4, 0, -2.6);
    this.stars.push({ id: 'works-air', x: s1x, y: 3.1, z: s1z });
    this.stars.push({ id: 'pedestal', x: s2x, y: 2.3, z: s2z });
  }

  _cottage(hx, hz, rot) {
    const b = this.b;
    const p = this.p;
    const v = new THREE.Vector3();
    const hm = (lx, ly, lz) => {
      v.set(lx, ly, lz).applyAxisAngle(UP, rot);
      return [hx + v.x, v.y, hz + v.z];
    };
    const box = (w, h, d, color, lx, ly, lz, opts = {}) => {
      const { zr = 0, ...rest } = opts;
      return b.add(new THREE.BoxGeometry(w, h, d), { color, matrix: mat4(hm(lx, ly, lz), [0, rot, zr]), ...rest });
    };
    const W = 4.2;
    const D = 3.4;
    const H = 2.5;
    const stone = ['#8A7760', '#75614A', '#9C8970'];

    // Base de piedra.
    box(W + 0.24, 0.3, D + 0.24, stone[1], 0, 0.15, 0, { collide: true });
    for (let i = 0; i < 9; i++) {
      const lx = -W / 2 + 0.2 + i * 0.47;
      if (lx > -1.3 && lx < -0.1) continue; // la puerta
      box(0.42, 0.22, 0.08, stone[i % 3], lx, 0.17, D / 2 + 0.12);
    }

    // Paredes y estructura de madera.
    box(W, H - 0.3, D, p.plaster, 0, 0.3 + (H - 0.3) / 2, 0, { collide: true });
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) box(0.24, H - 0.3, 0.24, p.woodDark, (sx * W) / 2, 0.3 + (H - 0.3) / 2, (sz * D) / 2);
    }
    box(W + 0.28, 0.2, 0.14, p.woodDark, 0, H - 0.08, D / 2 + 0.03);
    box(W + 0.28, 0.2, 0.14, p.woodDark, 0, H - 0.08, -D / 2 - 0.03);
    box(0.14, 0.2, D + 0.28, p.woodDark, W / 2 + 0.03, H - 0.08, 0);
    box(0.14, 0.2, D + 0.28, p.woodDark, -W / 2 - 0.03, H - 0.08, 0);
    box(W + 0.1, 0.12, 0.08, p.woodDark, 0, 1.0, D / 2 + 0.03);
    box(0.14, H - 0.3, 0.08, p.woodDark, 0.1, 0.3 + (H - 0.3) / 2, D / 2 + 0.03);
    // Riostras en diagonal a los lados de la ventana.
    box(0.1, 1.1, 0.06, p.woodDark, 1.95, 1.75, D / 2 + 0.05, { zr: 0.5 });

    // Puerta.
    box(1.08, 1.92, 0.12, p.woodDark, -0.7, 0.3 + 0.96, D / 2 + 0.02);
    [-0.29, 0, 0.29].forEach((dx, i) => box(0.27, 1.74, 0.06, i === 1 ? p.wood : '#A8682A', -0.7 + dx, 0.3 + 0.88, D / 2 + 0.09));
    box(0.84, 0.08, 0.04, p.walnut, -0.7, 0.75, D / 2 + 0.13);
    box(0.84, 0.08, 0.04, p.walnut, -0.7, 1.72, D / 2 + 0.13);
    b.add(new THREE.SphereGeometry(0.055, 10, 8), { color: p.lampWarm, intensity: 2.2, layer: 'glow', matrix: mat4(hm(-0.38, 1.22, D / 2 + 0.16)) });
    box(1.4, 0.16, 0.7, stone[0], -0.7, 0.08, D / 2 + 0.42, { collide: true });

    // Farol sobre la puerta.
    box(0.08, 0.08, 0.36, p.walnut, -0.7, 2.28, D / 2 + 0.22);
    box(0.18, 0.05, 0.18, p.walnut, -0.7, 2.22, D / 2 + 0.34);
    b.add(this.rbox(0.13, 0.17, 0.13, 0.03), { color: p.lampWarm, intensity: 3, layer: 'glow', matrix: mat4(hm(-0.7, 2.11, D / 2 + 0.34), [0, rot, 0]) });
    b.add(new THREE.PlaneGeometry(3.8, 3.8), { color: p.lampWarm, intensity: 0.34, layer: 'pool', matrix: mat4(hm(-0.7, 0.04, D / 2 + 1.2), [-Math.PI / 2, 0, 0]) });

    // Ventanas.
    const windowFront = (wx, wy) => {
      box(1.08, 0.98, 0.12, p.woodDark, wx, wy, D / 2 + 0.02);
      box(0.88, 0.78, 0.06, p.lampWarm, wx, wy, D / 2 + 0.06, { intensity: 2.0, layer: 'glow' });
      box(0.06, 0.78, 0.05, p.walnut, wx, wy, D / 2 + 0.1);
      box(0.88, 0.06, 0.05, p.walnut, wx, wy + 0.08, D / 2 + 0.1);
      box(1.2, 0.18, 0.3, p.wood, wx, wy - 0.56, D / 2 + 0.16);
      for (let i = 0; i < 6; i++) {
        const fx = wx - 0.47 + i * 0.19;
        b.add(new THREE.IcosahedronGeometry(0.085, 0), { color: [p.rust, p.accent, p.glowRust][i % 3], matrix: mat4(hm(fx, wy - 0.42 + (i % 2) * 0.05, D / 2 + 0.17), [i, i * 2, 0]), flat: true });
      }
    };
    windowFront(1.08, 1.62);
    // Ventana lateral (mira hacia el árbol y la cámara del About).
    box(0.12, 0.98, 1.08, p.woodDark, -W / 2 - 0.02, 1.62, 0);
    box(0.06, 0.78, 0.88, p.lampWarm, -W / 2 - 0.06, 1.62, 0, { intensity: 2.0, layer: 'glow' });
    box(0.05, 0.78, 0.06, p.walnut, -W / 2 - 0.1, 1.62, 0);
    box(0.05, 0.06, 0.88, p.walnut, -W / 2 - 0.1, 1.7, 0);
    box(0.3, 0.18, 1.2, p.wood, -W / 2 - 0.16, 1.06, 0);
    for (let i = 0; i < 6; i++) {
      b.add(new THREE.IcosahedronGeometry(0.085, 0), { color: [p.accent, p.rust, p.glowRust][i % 3], matrix: mat4(hm(-W / 2 - 0.17, 1.2 + (i % 2) * 0.05, -0.47 + i * 0.19), [i, i * 2, 0]), flat: true });
    }

    // Techo escalonado: núcleo de cada escalón y tejas por tandas.
    const n = 6;
    const stepH = 0.34;
    const over = 0.42;
    const total = D + over * 2;
    const stepZ = total / (2 * n);
    const roofTones = [p.roof, p.roofDark, '#C9622B', '#A8522A'];
    let tone = 0;
    for (let j = 0; j < n; j++) {
      const depth = total - j * 2 * stepZ;
      const y = H + stepH * (j + 0.5);
      // El núcleo tiene el color de la pared: se ve como un frontón escalonado.
      box(W, stepH, Math.max(0.1, depth - 0.1), p.plaster, 0, y, 0);
      b.addCollider(new THREE.BoxGeometry(W + 0.84, stepH, depth), mat4(hm(0, y, 0), [0, rot, 0]));
      const segW = 0.55;
      const segs = Math.round((W + 0.84) / segW);
      for (const s of [-1, 1]) {
        const lz = s * (depth / 2 - stepZ / 2);
        for (let k = 0; k < segs; k++) {
          const lx = -(W + 0.84) / 2 + (k + 0.5) * (W + 0.84) / segs;
          box((W + 0.84) / segs + 0.002, stepH + 0.03, stepZ + 0.06, roofTones[tone++ % 4 === 0 ? (k + j) % 4 : (k * 3 + j) % 2], lx, y + 0.015, lz);
        }
      }
      if (j === n - 1) box(W + 0.96, 0.16, stepZ * 2 + 0.14, p.woodDark, 0, y + stepH / 2 + 0.08, 0);
    }

    // Chimenea de piedra con humo.
    const cx = 1.25;
    const cz = -0.7;
    const stacks = [
      [0.66, 1.3, 3.4, stone[1]],
      [0.72, 0.5, 4.3, stone[0]],
      [0.82, 0.18, 4.64, stone[2]],
    ];
    for (const [w, h, y, c] of stacks) box(w, h, w, c, cx, y, cz, { collide: true });
    const [sx, sy, sz] = hm(cx, 4.8, cz);
    this.wisps.push({ x: sx, y: sy, z: sz, w: 1.25, h: 3.8, color: '#E6D8C2', strength: 0.55 });

    // Fuego adentro: un resplandor cálido en la base de la pared.
    b.add(new THREE.PlaneGeometry(3.6, 3.6), { color: p.lampWarm, intensity: 0.28, layer: 'pool', matrix: mat4(hm(1.08, 0.04, D / 2 + 1.1), [-Math.PI / 2, 0, 0]) });
    return { hm, W, D, H };
  }

  _about() {
    const { x, z, r } = LAYOUT.about;
    const b = this.b;
    const p = this.p;
    this.island({ x, z, r, seed: 8, grass: p.grassLight });

    // Casita.
    const hx = 34.6;
    const hz = -3.4;
    const rot = -0.32;
    const { hm } = this._cottage(hx, hz, rot);
    this.avoid.push({ x: hx, z: hz, r: 3.5 });

    // Cajas para subir al techo.
    b.add(this.rbox(1.0, 1.0, 1.0, 0.08), { color: p.wood, matrix: mat4(hm(3.05, 0.5, 1.2), [0, rot + 0.2, 0]), collide: true });
    b.add(this.rbox(0.7, 0.7, 0.7, 0.06), { color: p.woodDark, matrix: mat4(hm(3.1, 1.35, 1.2), [0, rot - 0.3, 0]), collide: true });
    this.avoid.push({ x: hm(3.05, 0, 1.2)[0], z: hm(3.05, 0, 1.2)[2], r: 1.0 });

    // Roble de copa ancha: arriba es plano y se puede caminar.
    const tx = 27.6;
    const tz = -4.6;
    const voxel = 0.34;
    const flatLayer = 11; // 11 vóxeles ≈ 3.74 m
    this.tree(tx, tz, { kind: 'wide', set: 'honey', seed: 77, voxel, flatTop: flatLayer });
    const canopyTop = flatLayer * voxel;
    b.addCollider(new THREE.BoxGeometry(3.7, 1.1, 3.7), mat4([tx, canopyTop - 0.55, tz]), { ghost: true });

    // Guirnalda de luces entre el árbol y la casa.
    const from = new THREE.Vector3(tx + 1.4, 3.05, tz + 0.7);
    const to = new THREE.Vector3(...hm(-2.15, 2.45, 1.6));
    const lightsColors = [p.lampWarm, p.glow, p.glowRust];
    const N = 13;
    let prev = null;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const pt = from.clone().lerp(to, t);
      pt.y -= Math.sin(t * Math.PI) * 0.75;
      if (i > 0 && i < N) b.add(new THREE.SphereGeometry(0.075, 8, 6), { color: lightsColors[i % 3], intensity: 2.6, layer: 'glow', matrix: mat4([pt.x, pt.y - 0.08, pt.z]) });
      if (prev) {
        const len = prev.distanceTo(pt);
        const wire = new THREE.CylinderGeometry(0.012, 0.012, len, 4);
        const m = new THREE.Matrix4().lookAt(prev, pt, UP);
        const rotM = new THREE.Matrix4().makeRotationX(Math.PI / 2);
        m.multiply(rotM);
        m.setPosition(prev.clone().add(pt).multiplyScalar(0.5));
        b.add(wire, { color: p.metal, matrix: m });
      }
      prev = pt;
    }

    // Banco frente a la cámara del About.
    const bx = 29.2;
    const bz = 2.6;
    const bRot = -0.15;
    const bm = (lx, ly, lz) => {
      const v = new THREE.Vector3(lx, ly, lz).applyAxisAngle(UP, bRot);
      return [bx + v.x, v.y, bz + v.z];
    };
    b.add(this.rbox(2.2, 0.14, 0.7, 0.05), { color: p.wood, matrix: mat4(bm(0, 0.5, 0), [0, bRot, 0]), collide: true });
    b.add(this.rbox(2.2, 0.55, 0.1, 0.04), { color: p.wood, matrix: mat4(bm(0, 0.88, -0.32), [-0.12, bRot, 0]), collide: true });
    for (const lx of [-0.9, 0.9]) b.add(this.rbox(0.12, 0.5, 0.6, 0.03), { color: p.woodDark, matrix: mat4(bm(lx, 0.25, 0), [0, bRot, 0]) });
    this.avoid.push({ x: bx, z: bz, r: 1.6 });
    this.spots.aboutSeat = { position: new THREE.Vector3(...bm(0.15, 0.57, 0.02)), yaw: bRot };

    // Buzón de contacto.
    const mx = 25.6;
    const mz = 4.2;
    b.add(new THREE.CylinderGeometry(0.06, 0.06, 1.0, 6), { color: p.woodDark, matrix: mat4([mx, 0.5, mz]), collide: true });
    b.add(this.rbox(0.42, 0.36, 0.62, 0.12), { color: p.roof, matrix: mat4([mx, 1.15, mz], [0, 0.4, 0]), collide: true });
    b.add(this.rbox(0.04, 0.3, 0.06, 0.01), { color: p.lampWarm, matrix: mat4([mx + 0.22, 1.38, mz - 0.1], [0, 0.4, 0]) });
    this.avoid.push({ x: mx, z: mz, r: 0.7 });

    this.lamp(26.2, -1.6);
    this.lamp(37.6, 2.6);
    this.tree(37.8, -6.0, { kind: 'tall', set: 'birch', seed: 83, voxel: 0.3 });
    this.rock(36.8, 5.0, 0.9);

    this.zones.push({ id: 'about', route: '/about', x: 25.8, z: -0.6, radius: 2.0, color: p.glowRust });
    this.avoid.push({ x: 25.8, z: -0.6, r: 2.4 });

    this.stars.push({ id: 'canopy', x: tx, y: canopyTop + 0.72, z: tz });
    this.stars.push({ id: 'roof', ...this._v(hm(0, 5.45, 0)) });
  }

  // La isla de juego: el recorrido de plataformas lo arma Parkour.js.
  _playground() {
    const { x, z, r } = LAYOUT.play;
    const p = this.p;
    this.island({ x, z, r, seed: 13 });

    // Hongo saltarín.
    const bx = -4.4;
    const bz = -24.6;
    this.b.add(new THREE.CylinderGeometry(0.42, 0.55, 0.42, 14), { color: p.ninjaWrap, matrix: mat4([bx, 0.21, bz]), collide: true });
    const cap = new THREE.SphereGeometry(1.0, 20, 8, 0, TAU, 0, Math.PI / 2);
    cap.scale(1, 0.38, 1);
    this.b.add(cap, { color: p.glowRust, intensity: 1.15, layer: 'glow', matrix: mat4([bx, 0.4, bz]) });
    this.b.addCollider(new THREE.CylinderGeometry(1.0, 1.0, 0.8, 16), mat4([bx, 0.4, bz]));
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * TAU;
      this.b.add(new THREE.SphereGeometry(0.11, 8, 6), { color: p.ninjaWrap, intensity: 1.2, layer: 'glow', matrix: mat4([bx + Math.cos(a) * 0.6, 0.66, bz + Math.sin(a) * 0.6]) });
    }
    this.pads.push({ x: bx, z: bz, y: 0.8, radius: 1.05, height: 9.5 });
    this.avoid.push({ x: bx, z: bz, r: 1.6 });

    // Lugares del recorrido que no deben llenarse de decoración.
    this.avoid.push({ x: 6.2, z: -26.4, r: 2.6 }, { x: -4.2, z: -36.4, r: 3.0 });

    this.lamp(3.4, -23.4);
    this.lamp(2.0, -35.6);
    this.tree(-6.6, -33.4 + 7.6, { kind: 'oak', set: 'copper', seed: 91 });
    this.rock(6.8, -28.2 + 6.4, 0.8);
    // Árbol de las nubes: el tablero de viajes a las zonas conquistadas.
    this.travelTree = buildTravelTree(this);

    this.stars.push({ id: 'plat-a', x: 6.2, y: 2.1, z: -26.4 });
    this.stars.push({ id: 'gap', x: 9.6, y: 5.6, z: -34.6 });
    this.stars.push({ id: 'plat-d', x: 2.6, y: 7.1, z: -40.6 });
    this.stars.push({ id: 'summit', x: -4.2, y: 10.7, z: -36.4 });
    this.stars.push({ id: 'bounce', x: bx, y: 8.4, z: bz });
  }

  _bridges() {
    this.bridge(new THREE.Vector2(0, -10.4), new THREE.Vector2(0, -22.1));
    this.bridge(new THREE.Vector2(10.4, 0), new THREE.Vector2(24.1, 0));
    this.bridge(new THREE.Vector2(-10.4, 0), new THREE.Vector2(-22.9, 0));

    this.stars.push({ id: 'keys', x: 2.9, y: 2.3, z: -3.6 });
    this.stars.push({ id: 'bridge', x: 17.2, y: 2.4, z: 0 });
  }

  bridge(a, c, width = 3.2) {
    const b = this.b;
    const p = this.p;
    const dir = c.clone().sub(a);
    const len = dir.length();
    const ang = Math.atan2(dir.x, dir.y);
    const mid = a.clone().add(c).multiplyScalar(0.5);
    const along = (t, side = 0) => {
      const px = a.x + dir.x * t + Math.cos(ang) * side;
      const pz = a.y + dir.y * t - Math.sin(ang) * side;
      return [px, pz];
    };
    const n = Math.floor(len / 0.5);
    const plank = new THREE.BoxGeometry(width, 0.14, 0.44);
    for (let i = 0; i < n; i++) {
      const [px, pz] = along((i + 0.5) / n);
      b.add(plank, { color: i % 3 === 0 ? p.woodDark : p.wood, matrix: mat4([px, -0.07 + (this.rand() - 0.5) * 0.02, pz], [0, ang + (this.rand() - 0.5) * 0.05, 0]) });
    }
    b.addCollider(new THREE.BoxGeometry(width, 0.3, len), mat4([mid.x, -0.15, mid.y], [0, ang, 0]));
    for (const side of [-1, 1]) {
      const off = side * (width / 2 - 0.35);
      const [bx, bz] = along(0.5, off);
      b.add(new THREE.BoxGeometry(0.2, 0.22, len), { color: p.walnut, matrix: mat4([bx, -0.25, bz], [0, ang, 0]) });
      const railOff = side * (width / 2 + 0.04);
      const posts = Math.max(2, Math.round(len / 2.4));
      let prev = null;
      for (let k = 0; k <= posts; k++) {
        const t = 0.05 + (k / posts) * 0.9;
        const [px, pz] = along(t, railOff);
        b.add(new THREE.CylinderGeometry(0.07, 0.085, 1.0, 6), { color: p.walnut, matrix: mat4([px, 0.45, pz]) });
        b.add(new THREE.SphereGeometry(0.05, 6, 4), { color: p.lampWarm, intensity: 2.2, layer: 'glow', matrix: mat4([px, 1.0, pz]) });
        const cur = new THREE.Vector3(px, 0.86, pz);
        if (prev) {
          const l = prev.distanceTo(cur);
          const rope = new THREE.CylinderGeometry(0.025, 0.025, l, 5);
          const m = new THREE.Matrix4().lookAt(prev, cur, UP).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
          m.setPosition(prev.clone().add(cur).multiplyScalar(0.5));
          b.add(rope, { color: p.birch ?? '#E8DBC0', matrix: m });
        }
        prev = cur;
      }
      const [wx, wz] = along(0.5, side * (width / 2 + 0.12));
      b.addCollider(new THREE.BoxGeometry(0.24, 1.6, len * 0.92), mat4([wx, 0.7, wz], [0, ang, 0]), { ghost: true });
    }
    // Las hojas también caen sobre los puentes.
    this.litter.push({ x: mid.x, z: mid.y, r: Math.max(len * 0.4, 2), weight: len * 1.2, bridge: { ang, len, width } });
  }

  // ── Decoración: pasto, flores, hongos y manchas de hojarasca ──────────────
  _free(x, z) {
    for (const a of this.avoid) if ((x - a.x) ** 2 + (z - a.z) ** 2 < a.r * a.r) return false;
    return true;
  }

  _decorate() {
    const p = this.p;
    const tuft = new THREE.ConeGeometry(0.07, 0.32, 4, 1, true).translate(0, 0.14, 0);
    const petal = new THREE.IcosahedronGeometry(0.075, 0);
    const stem = new THREE.CylinderGeometry(0.012, 0.012, 0.26, 4).translate(0, 0.13, 0);
    const mStem = new THREE.CylinderGeometry(0.045, 0.06, 0.24, 6).translate(0, 0.12, 0);
    const mCap = new THREE.SphereGeometry(0.15, 10, 5, 0, TAU, 0, Math.PI / 2).scale(1, 0.7, 1);
    const grassTones = [p.grassLight, '#B3A548', p.grass, '#C2A34E', p.grassDark];
    const flowerTones = [p.rust, p.lampWarm, p.ninjaWrap, p.glowRust];
    const mushTones = [p.glow, p.glowRust, p.lampWarm];
    const litterTones = ['#979039', '#8A8A3A', '#9A8E3C', '#83833A', '#A0953F'];

    for (const isl of Object.values(LAYOUT)) {
      const area = Math.PI * isl.r * isl.r;

      // Manchas de hojarasca que rompen el color liso del pasto.
      const patches = Math.round(area * 0.075);
      for (let i = 0; i < patches; i++) {
        const a = this.rand() * TAU;
        const rr = Math.sqrt(this.rand()) * (isl.r - 1.5);
        const x = isl.x + Math.cos(a) * rr;
        const z = isl.z + Math.sin(a) * rr;
        const s = 0.6 + this.rand() * 1.1;
        // Mancha plana de borde irregular.
        const g = new THREE.CircleGeometry(s, 14);
        const gp = g.attributes.position;
        for (let v = 1; v < gp.count; v++) {
          const k = 0.72 + Math.abs(Math.sin(v * 1.7 + i * 2.3)) * 0.42;
          gp.setXY(v, gp.getX(v) * k, gp.getY(v) * k);
        }
        this.b.add(g, { color: litterTones[(this.rand() * litterTones.length) | 0], matrix: mat4([x, 0.012 + i * 0.0006, z], [-Math.PI / 2, 0, this.rand() * TAU]) });
      }

      const tufts = Math.round(area * 0.9);
      for (let i = 0; i < tufts; i++) {
        const a = this.rand() * TAU;
        const rr = Math.sqrt(this.rand()) * (isl.r - 0.45);
        const x = isl.x + Math.cos(a) * rr;
        const z = isl.z + Math.sin(a) * rr;
        if (!this._free(x, z)) continue;
        const s = 0.7 + this.rand() * 0.8;
        this.b.add(tuft, { color: grassTones[(this.rand() * grassTones.length) | 0], matrix: mat4([x, 0, z], [(this.rand() - 0.5) * 0.4, this.rand() * TAU, (this.rand() - 0.5) * 0.4], [s, s * (0.8 + this.rand() * 0.6), s]) });
      }
      const flowers = Math.round(area * 0.1);
      for (let i = 0; i < flowers; i++) {
        const a = this.rand() * TAU;
        const rr = Math.sqrt(this.rand()) * (isl.r - 0.6);
        const x = isl.x + Math.cos(a) * rr;
        const z = isl.z + Math.sin(a) * rr;
        if (!this._free(x, z)) continue;
        this.b.add(stem, { color: p.grassDark, matrix: mat4([x, 0, z]) });
        this.b.add(petal, { color: flowerTones[(this.rand() * flowerTones.length) | 0], matrix: mat4([x, 0.28, z], [this.rand(), this.rand(), 0]) });
      }
      const clusters = Math.round(isl.r * 0.4);
      for (let c = 0; c < clusters; c++) {
        const a = this.rand() * TAU;
        const rr = (0.55 + this.rand() * 0.38) * isl.r;
        const cx = isl.x + Math.cos(a) * rr;
        const cz = isl.z + Math.sin(a) * rr;
        const tone = mushTones[c % mushTones.length];
        for (let k = 0; k < 3; k++) {
          const x = cx + (this.rand() - 0.5) * 0.7;
          const z = cz + (this.rand() - 0.5) * 0.7;
          if (!this._free(x, z) || (x - isl.x) ** 2 + (z - isl.z) ** 2 > (isl.r - 0.4) ** 2) continue;
          const s = 0.7 + this.rand() * 0.7;
          this.b.add(mStem, { color: p.ninjaWrap, matrix: mat4([x, 0, z], [0, 0, 0], s) });
          this.b.add(mCap, { color: tone, intensity: 1.3, layer: 'glow', matrix: mat4([x, 0.23 * s, z], [0, 0, 0], s) });
        }
      }
    }
  }

  // Islotes lejanos que dan profundidad (sin colisión).
  _distant() {
    const p = this.p;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU + this.rand() * 0.3;
      const d = 75 + this.rand() * 80;
      const x = Math.cos(a) * d;
      const z = Math.sin(a) * d - 10;
      const y = -18 + this.rand() * 34;
      const s = 2.5 + this.rand() * 5;
      const top = new THREE.CylinderGeometry(s, s * 0.95, 0.5, 14);
      this.b.add(top, { color: this.rand() > 0.5 ? p.grass : p.grassDark, matrix: mat4([x, y, z]) });
      const cone = jitter(new THREE.ConeGeometry(s * 0.92, s * 1.6, 8, 3).translate(0, s * 0.8, 0).rotateX(Math.PI), s * 0.2, i * 13, true);
      this.b.add(cone, { color: p.rock, matrix: mat4([x, y - 0.25, z]), flat: true });
      if (this.rand() > 0.35) {
        // Arbolitos de bloques, igual que los de las islas.
        const t = voxelTree({ seed: i + 5, kind: 'sapling', set: ['honey', 'copper', 'birch', 'olive'][i % 4], voxel: 0.16 + s * 0.05 });
        const m = mat4([x + s * 0.2, y + 0.25, z]);
        this.b.addRaw(t.canopy, { matrix: m });
        this.b.addRaw(t.trunk, { matrix: m });
        t.canopy.dispose();
        t.trunk.dispose();
      }
      if (this.rand() > 0.5) this.b.add(new THREE.SphereGeometry(0.25 + s * 0.04, 8, 6), { color: p.lampWarm, intensity: 3, layer: 'glow', matrix: mat4([x - s * 0.3, y + 0.6, z + s * 0.2]) });
    }
  }

  _v(arr) {
    return { x: arr[0], y: arr[1], z: arr[2] };
  }

  // follow: true mientras la cámara sigue al personaje (las tomas fijas no calan copas).
  update(dt, t, focus, follow = true) {
    // Las copas son sólidas: ya no se calan cuando tapan al personaje.
    this.uTube.value = 0;
    this.uWindT.value = t;
    this.uFocus.value.set(focus.x, focus.y + 0.7, focus.z);
    // La luz direccional (y su sombra) sigue al jugador, alineada a texels.
    const sun = this.sun;
    const step = 34 / (sun.shadow.mapSize.x || 1024);
    const fx = Math.round(focus.x / step) * step;
    const fy = Math.round(focus.y / step) * step;
    const fz = Math.round(focus.z / step) * step;
    sun.target.position.set(fx, fy, fz);
    sun.position.set(fx + this.lightDir.x * 40, fy + this.lightDir.y * 40, fz + this.lightDir.z * 40);
    sun.target.updateMatrixWorld();

    if (this.neon) this.neon.position.y = 16.5 + Math.sin(t * 0.7) * 0.2;
    this.coffee.update(dt, t);
    this.travelTree.update(dt, t);
  }
}
