import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { StaticBuilder, mat4 } from './StaticBuilder.js';
import { boardTexture } from './textures.js';

const TAU = Math.PI * 2;
const UP = new THREE.Vector3(0, 1, 0);
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));

const rbox = (w, h, d, radius = 0.05, seg = 2) => new RoundedBoxGeometry(w, h, d, seg, Math.min(radius, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001));

// Puesto de café de la isla principal: mesita de madera con toldo, cafetera
// y una taza humeante. La madera va al mundo estático; lo que brilla o se mueve
// (cafetera, taza, cartel colgante) son unas pocas mallas propias.
export class CoffeeStand {
  constructor(world) {
    this.world = world;
    const p = world.p;
    const b = world.b;

    // Posición: a la derecha de la plaza, mirando al punto de inicio.
    const S = new THREE.Vector3(8.0, 0, -3.0);
    const front = new THREE.Vector3(-0.876, 0, 0.482).normalize();
    const rot = Math.atan2(front.x, front.z);
    this.position = S;
    this.front = front;
    this.rot = rot;
    this.near = 0;

    const v = new THREE.Vector3();
    const at = (lx, ly, lz) => {
      v.set(lx, ly, lz).applyAxisAngle(UP, rot);
      return [S.x + v.x, v.y, S.z + v.z];
    };
    this.at = at;
    const R = [0, rot, 0];
    // Inclinación local y después el giro del puesto.
    const tilted = (pos, tiltX, tiltZ = 0) => new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(tiltX, rot, tiltZ, 'YXZ')), new THREE.Vector3(1, 1, 1));

    const woodLight = '#C98F45';
    const woodMid = p.wood;
    const woodDark = p.woodDark;

    // ── Mesa ──
    b.add(rbox(2.5, 0.1, 1.0, 0.04), { color: woodLight, matrix: mat4(at(0, 1.0, 0), R) });
    for (let i = 0; i < 5; i++) b.add(new THREE.BoxGeometry(0.012, 0.012, 0.98), { color: woodDark, matrix: mat4(at(-1.0 + i * 0.5, 1.052, 0), R) });
    // Frente y costados de tablas verticales.
    const boards = 8;
    for (let i = 0; i < boards; i++) {
      const lx = -1.12 + (i * 2.24) / (boards - 1);
      b.add(rbox(0.28, 0.92, 0.05, 0.02), { color: i % 2 ? woodMid : '#A8682A', matrix: mat4(at(lx, 0.49, 0.42), R) });
    }
    b.add(rbox(0.06, 0.92, 0.84, 0.02), { color: woodDark, matrix: mat4(at(-1.2, 0.49, 0), R) });
    b.add(rbox(0.06, 0.92, 0.84, 0.02), { color: woodDark, matrix: mat4(at(1.2, 0.49, 0), R) });
    b.add(rbox(2.42, 0.92, 0.05, 0.02), { color: woodDark, matrix: mat4(at(0, 0.49, -0.4), R) });
    b.add(rbox(2.5, 0.08, 0.95, 0.02), { color: p.walnut, matrix: mat4(at(0, 0.05, 0), R) });
    b.addCollider(new THREE.BoxGeometry(2.5, 1.05, 1.0), mat4(at(0, 0.525, 0), R));

    // Toldo sobre dos postes traseros y dos delanteros.
    for (const [lx, lz, h] of [[-1.16, -0.44, 2.75], [1.16, -0.44, 2.75], [-1.16, 0.42, 2.15], [1.16, 0.42, 2.15]]) {
      b.add(new THREE.CylinderGeometry(0.05, 0.06, h, 8), { color: woodDark, matrix: mat4(at(lx, h / 2, lz)) });
    }
    b.addCollider(new THREE.CylinderGeometry(0.07, 0.07, 2.75, 6), mat4(at(-1.16, 1.375, -0.44)), { ghost: true });
    b.addCollider(new THREE.CylinderGeometry(0.07, 0.07, 2.75, 6), mat4(at(1.16, 1.375, -0.44)), { ghost: true });
    const strips = 7;
    const stripW = 2.9 / strips;
    const tilt = 0.42;
    for (let i = 0; i < strips; i++) {
      const lx = -1.45 + (i + 0.5) * stripW;
      const color = i % 2 ? p.ninjaWrap : p.roof;
      b.add(new THREE.BoxGeometry(stripW + 0.002, 0.03, 1.72), { color, matrix: tilted(at(lx, 2.46, 0.08), tilt) });
      // Faldón festoneado al frente.
      const cap = new THREE.CylinderGeometry(stripW / 2, stripW / 2, 0.03, 12, 1, false, 0, Math.PI);
      cap.rotateX(Math.PI / 2);
      cap.rotateZ(-Math.PI / 2);
      b.add(cap, { color, matrix: tilted(at(lx, 2.115, 0.875), 0.1) });
    }
    // El toldo es sólido: se puede trepar y caminar arriba.
    b.addCollider(new THREE.BoxGeometry(2.9, 0.08, 1.72), tilted(at(0, 2.46, 0.08), tilt));
    // Luces cálidas bajo el toldo.
    for (let i = 0; i < 6; i++) {
      const lx = -1.0 + i * 0.4;
      b.add(new THREE.SphereGeometry(0.05, 8, 6), { color: i % 2 ? p.lampWarm : p.glow, intensity: 2.8, layer: 'glow', matrix: mat4(at(lx, 2.08 - Math.sin((i / 5) * Math.PI) * 0.1, 0.72)) });
    }
    b.add(new THREE.PlaneGeometry(5.2, 5.2), { color: p.lampWarm, intensity: 0.34, layer: 'pool', matrix: mat4(at(0, 0.04, 1.0), [-Math.PI / 2, 0, 0]) });

    // Banquito y bolsa de granos.
    b.add(new THREE.CylinderGeometry(0.24, 0.24, 0.07, 14), { color: woodLight, matrix: mat4(at(-1.72, 0.56, 0.72)), collide: true });
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU + 0.5;
      b.add(new THREE.CylinderGeometry(0.025, 0.03, 0.54, 6), { color: woodDark, matrix: mat4(at(-1.72 + Math.cos(a) * 0.16, 0.27, 0.72 + Math.sin(a) * 0.16)) });
    }
    const sack = new THREE.SphereGeometry(0.36, 14, 10);
    sack.scale(1, 0.92, 0.8);
    b.add(sack, { color: '#B9A17C', matrix: mat4(at(1.74, 0.32, -0.08), [0, 0.5, 0]), collide: false });
    b.add(new THREE.CylinderGeometry(0.17, 0.2, 0.12, 12), { color: '#A18A66', matrix: mat4(at(1.74, 0.66, -0.08)) });
    b.addCollider(new THREE.CylinderGeometry(0.34, 0.36, 0.7, 8), mat4(at(1.74, 0.35, -0.08)));
    for (let i = 0; i < 8; i++) {
      const a = i * 2.4;
      const g = new THREE.SphereGeometry(0.045, 6, 5);
      g.scale(1.2, 0.8, 0.9);
      b.add(g, { color: p.walnut, matrix: mat4(at(1.74 + Math.cos(a) * 0.09, 0.73 + (i % 3) * 0.01, -0.08 + Math.sin(a) * 0.09), [a, a * 2, 0]) });
    }

    // ── Pizarra en A delante de la mesa ──
    const boardTex = boardTexture(['BUY ME', 'A COFFEE'], { bg: p.metal, fg: p.ink, accent: p.accent, size: 66 });
    const board = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.72 * 0.5), new THREE.MeshStandardMaterial({ map: boardTex, roughness: 0.75 }));
    const A = at(-1.62, 0.62, 1.34);
    board.position.set(A[0], A[1], A[2]);
    board.rotation.set(-0.2, rot + 0.45, 0, 'YXZ');
    board.castShadow = true;
    world.group.add(board);
    const backing = new THREE.BoxGeometry(0.8, 0.46, 0.04);
    b.add(backing, { color: woodDark, matrix: new THREE.Matrix4().compose(new THREE.Vector3(A[0], A[1], A[2]).addScaledVector(new THREE.Vector3(Math.sin(rot + 0.45), 0, Math.cos(rot + 0.45)), -0.022), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.2, rot + 0.45, 0, 'YXZ')), new THREE.Vector3(1, 1, 1)) });
    for (const s of [-1, 1]) {
      const legPos = at(-1.62 + s * 0.3, 0.36, 1.3);
      b.add(new THREE.BoxGeometry(0.05, 0.76, 0.04), { color: woodDark, matrix: new THREE.Matrix4().compose(new THREE.Vector3(...legPos), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.2, rot + 0.45, 0, 'YXZ')), new THREE.Vector3(1, 1, 1)) });
    }
    world.avoid.push({ x: A[0], z: A[2], r: 0.8 });

    // ── Cafetera y vajilla (material con brillo) ──
    const g = new StaticBuilder();
    const mx = -0.46;
    const my = 1.05;
    const mz = -0.08;
    const cream = p.ninjaWrap;
    const steel = '#C9B48E';
    const dark = p.metal;
    const honey = p.accent;
    const M = (lx, ly, lz) => mat4(at(mx + lx, my + ly, mz + lz), R);
    g.add(rbox(0.86, 0.09, 0.56, 0.03), { color: dark, matrix: M(0, 0.045, 0) });
    g.add(rbox(0.8, 0.03, 0.34, 0.01), { color: steel, matrix: M(0, 0.1, 0.06) });
    for (let i = 0; i < 9; i++) g.add(new THREE.BoxGeometry(0.03, 0.006, 0.3), { color: dark, matrix: M(-0.32 + i * 0.08, 0.118, 0.06) });
    g.add(rbox(0.8, 0.62, 0.26, 0.05), { color: cream, matrix: M(0, 0.42, -0.14) });
    g.add(rbox(0.86, 0.06, 0.3, 0.02), { color: honey, matrix: M(0, 0.22, -0.13) });
    g.add(rbox(0.88, 0.14, 0.56, 0.05), { color: p.rust, matrix: M(0, 0.79, 0) });
    g.add(rbox(0.74, 0.03, 0.46, 0.01), { color: steel, matrix: M(0, 0.875, 0) });
    for (const sx of [-1, 1]) {
      g.add(new THREE.CylinderGeometry(0.075, 0.085, 0.09, 16), { color: steel, matrix: M(sx * 0.2, 0.67, 0.08) });
      g.add(new THREE.CylinderGeometry(0.058, 0.05, 0.05, 14), { color: dark, matrix: M(sx * 0.2, 0.6, 0.08) });
      const handle = new THREE.CylinderGeometry(0.018, 0.024, 0.2, 10);
      handle.rotateX(Math.PI / 2);
      g.add(handle, { color: p.walnut, matrix: M(sx * 0.2, 0.6, 0.23) });
    }
    // Vaporizador.
    const wand = new THREE.CylinderGeometry(0.009, 0.012, 0.32, 8);
    g.add(wand, { color: steel, matrix: tilted(at(mx + 0.46, my + 0.42, mz + 0.06), 0.25, -0.2) });
    g.add(new THREE.SphereGeometry(0.035, 10, 8), { color: dark, matrix: M(0.42, 0.62, 0.02) });
    // Perillas.
    for (const kx of [-0.28, 0, 0.28]) {
      const knob = new THREE.CylinderGeometry(0.03, 0.035, 0.03, 14);
      knob.rotateX(Math.PI / 2);
      g.add(knob, { color: dark, matrix: M(kx, 0.34, 0.0) });
    }
    // Tazas chicas sobre la máquina.
    for (const [cx, cz] of [[-0.24, -0.1], [-0.08, -0.1], [0.08, -0.1], [-0.16, 0.08]]) {
      g.add(new THREE.CylinderGeometry(0.05, 0.04, 0.07, 12), { color: cream, matrix: M(cx, 0.925 + (cz > 0 ? 0 : 0), cz) });
    }
    // Frasco de granos y vasos.
    g.add(new THREE.CylinderGeometry(0.12, 0.12, 0.26, 16), { color: '#A38B62', matrix: mat4(at(0.2, my + 0.13, -0.28)) });
    g.add(new THREE.CylinderGeometry(0.128, 0.128, 0.04, 16), { color: p.woodDark, matrix: mat4(at(0.2, my + 0.28, -0.28)) });
    for (let i = 0; i < 3; i++) g.add(new THREE.CylinderGeometry(0.075, 0.058, 0.13, 14), { color: cream, matrix: mat4(at(0.98, my + 0.065 + i * 0.05, -0.24)) });

    const { meshes } = g.build({
      std: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.28, envMapIntensity: 1.25 }),
    });
    meshes.std.castShadow = true;
    meshes.std.receiveShadow = true;
    world.group.add(meshes.std);
    this.machine = meshes.std;

    // Manómetro: disco que late suave.
    const gaugeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(p.lampWarm).multiplyScalar(1.8) });
    this.gauge = new THREE.Mesh(new THREE.CircleGeometry(0.075, 20), gaugeMat);
    const G = at(mx, my + 0.5, mz + 0.0 + 0.002);
    this.gauge.position.set(G[0], G[1], G[2]);
    this.gauge.rotation.y = rot;
    world.group.add(this.gauge);
    this.gaugeMat = gaugeMat;
    this.gaugeBase = new THREE.Color(p.lampWarm);

    // ── Taza principal (se mueve apenas) ──
    const cup = new THREE.Group();
    const CP = at(0.56, 1.05, 0.14);
    cup.position.set(CP[0], CP[1], CP[2]);
    cup.rotation.y = rot - 0.5;
    const ceramic = new THREE.MeshStandardMaterial({ color: cream, roughness: 0.35, envMapIntensity: 1 });
    const profile = [
      [0.0, 0.0],
      [0.085, 0.0],
      [0.102, 0.03],
      [0.112, 0.1],
      [0.116, 0.17],
      [0.108, 0.17],
      [0.103, 0.1],
      [0.09, 0.04],
      [0.0, 0.03],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    const mug = new THREE.Mesh(new THREE.LatheGeometry(profile, 28), ceramic);
    mug.position.y = 0.024;
    mug.castShadow = true;
    cup.add(mug);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.1145, 0.1105, 0.03, 28, 1, true), new THREE.MeshStandardMaterial({ color: p.rust, roughness: 0.4 }));
    band.position.y = 0.024 + 0.105;
    cup.add(band);
    const coffee = new THREE.Mesh(new THREE.CircleGeometry(0.104, 28), new THREE.MeshStandardMaterial({ color: '#3A2214', roughness: 0.18, envMapIntensity: 1.3 }));
    coffee.rotation.x = -Math.PI / 2;
    coffee.position.y = 0.024 + 0.142;
    cup.add(coffee);
    const crema = new THREE.Mesh(new THREE.RingGeometry(0.082, 0.104, 28), new THREE.MeshStandardMaterial({ color: '#A8723A', roughness: 0.5 }));
    crema.rotation.x = -Math.PI / 2;
    crema.position.y = 0.024 + 0.1425;
    cup.add(crema);
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.015, 8, 18, Math.PI), ceramic);
    handle.position.set(0.112, 0.024 + 0.085, 0);
    handle.rotation.z = -Math.PI / 2;
    handle.castShadow = true;
    cup.add(handle);
    const saucer = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.13, 0.024, 28), ceramic);
    saucer.position.y = 0.012;
    saucer.castShadow = true;
    cup.add(saucer);
    world.group.add(cup);
    this.cup = cup;
    this.cupY = CP[1];

    // ── Cartel colgante ──
    const signTex = boardTexture(['COFFEE'], { w: 512, h: 170, bg: p.ninjaWrap, fg: p.walnut, accent: p.rust, size: 74 });
    const sign = new THREE.Group();
    const SP = at(0, 2.02, 0.84);
    sign.position.set(SP[0], SP[1], SP[2]);
    sign.rotation.y = rot;
    const signBoard = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 0.32), new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.7, side: THREE.DoubleSide }));
    signBoard.position.y = -0.3;
    signBoard.castShadow = true;
    sign.add(signBoard);
    const ropeMat = new THREE.MeshStandardMaterial({ color: p.woodDark, roughness: 0.9 });
    for (const s of [-1, 1]) {
      const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.14, 5), ropeMat);
      rope.position.set(s * 0.34, -0.07, 0);
      sign.add(rope);
    }
    world.group.add(sign);
    this.sign = sign;

    // Vapor de la taza y de la cafetera.
    const V = at(0.56, 1.05 + 0.17, 0.14);
    world.wisps.push({ x: V[0], y: V[1], z: V[2], w: 0.42, h: 1.25, color: '#FFF4E2', strength: 1.0 });
    const V2 = at(mx + 0.2, my + 0.52, mz + 0.16);
    world.wisps.push({ x: V2[0], y: V2[1], z: V2[2], w: 0.3, h: 0.72, color: '#FFF4E2', strength: 0.6 });
    this.steamIndex = world.wisps.length - 2;

    // Dónde se para el personaje, zona de interacción y decoración libre.
    const Z = at(0, 0, 2.25);
    world.zones.push({ id: 'coffee', route: '/coffee', x: Z[0], z: Z[2], radius: 2.0, color: p.accent });
    const standAt = at(0.1, 0.1, 1.05);
    world.spots.coffee = { position: new THREE.Vector3(standAt[0], 0.1, standAt[2]), yaw: rot + 0.1 };
    world.avoid.push({ x: S.x, z: S.z, r: 2.7 }, { x: Z[0], z: Z[2], r: 2.4 });
  }

  // near: 0..1, cuánto se acercó el jugador (anima sin saltos).
  setNear(near) {
    this.nearTarget = near;
  }

  update(dt, t) {
    this.near = damp(this.near, this.nearTarget || 0, 3, dt);
    const n = this.near;
    this.sign.rotation.z = Math.sin(t * 1.3) * (0.025 + n * 0.03);
    this.sign.rotation.x = Math.sin(t * 0.9 + 1) * 0.02;
    // Cuando te acercás, la taza da un saltito suave cada tanto y el manómetro late.
    const hop = Math.max(0, Math.sin(t * 2.2)) ** 6 * 0.02 * n;
    this.cup.position.y = this.cupY + hop;
    this.cup.rotation.z = Math.sin(t * 2.2) * 0.012 * n;
    this.gaugeMat.color.copy(this.gaugeBase).multiplyScalar(1.3 + Math.sin(t * 2.6) * 0.25 + n * 0.8);
  }
}
