# Leafy Ninja: portfolio interactivo

Un mundo 3D chiquito y jugable: islas flotantes en un atardecer de otoño con la paleta de Built by Oak, un **mini ninja** que se maneja con **WASD o flechas**, **hasta tres saltos con Space**, un **parkour por zonas** con banderas y monedas, una galería **Works** con pantalla gigante, una sección **About** en una casita y un **puesto de café** para recibir donaciones.
Escrito de cero: personaje, mapa, paleta, sonidos, música y código son originales, y no hay assets descargados. Todo el audio (efectos y música ambiente) se sintetiza en el navegador con WebAudio.

Se juega en <https://leafyninja.com>.

## Cómo verlo

```bash
npm install
npm run dev
```

Abrí <http://localhost:4176>. Usa el Node del sistema (Vite 8 pide Node ≥ 20.19).

Versión optimizada (la que subirías a un hosting):

```bash
npm run build
npm run preview
```

La build queda en `dist/` y se sirve en <http://localhost:4177>.
Las rutas `/works`, `/about` y `/coffee` necesitan que el hosting devuelva `index.html` para cualquier ruta (fallback de SPA).

## Multijugador y deploy (Cloudflare)

El sitio corre en Cloudflare Workers (plan gratuito): el Worker (`worker/index.js`) sirve la build de `dist/` y abre `/ws`, una sala compartida hecha con un Durable Object. Cada visitante manda su posición unas 8 veces por segundo mientras se mueve y ve a los demás ninjas en tiempo real; arriba a la izquierda aparece cuántos hay online.

```bash
npm run dev:cf   # build + servidor local de Cloudflare en http://localhost:8787 (con multijugador)
npm run deploy   # build + publicar en Cloudflare (necesita estar logueado: npx wrangler login)
```

Con `npm run dev` el juego anda igual, pero sin otros jugadores.

## Controles

| Acción | Teclado | Celular |
|---|---|---|
| Moverse | WASD / flechas | Joystick |
| Saltar (hasta 3 veces) | Space (soltar antes = salto más corto) | Botón Jump |
| Correr más rápido | Shift | — |
| Interactuar en un anillo | E o Enter | Tocar el cartel |
| Saludar | H | — |
| Works: anterior / siguiente | ← → (o A / D) | Botones |
| Volver a explorar | Esc | Explore |
| Sonido on/off · stats | M · P | Botón de sonido |
| Girar la cámara · zoom | Arrastrar · rueda | Arrastrar |

La cámara también gira sola, muy despacio, hacia atrás del personaje cuando corre de costado (casi nada en el aire). Si la arrastrás a mano, respeta esa posición un par de segundos.

## Qué editar

| Quiero cambiar… | Archivo |
|---|---|
| Nombre, rol, proyectos, bio, links y textos de la UI | `src/content.js` |
| Métodos de pago del café (links y wallets) | `support` en `src/content.js` |
| Colores (UI, mundo 3D, árboles y hojas) | `src/theme.js` |
| Imágenes de proyectos | `public/works/` + campo `cover` en `content.js` |
| Zonas de parkour (sumar niveles) | `ZONES` en `src/world/Parkour.js` |
| Personajes disponibles | `src/player/characters.js` |
| El mini ninja | `src/player/Ninja.js` (cuerpo y animación) y `NinjaFace.js` (expresiones) |
| La física y el "game feel" (velocidad, alturas de salto, coyote time) | `PHYS` en `src/player/Controller.js` |
| Las hojas (cantidades, viento, tiempo en el piso) | `src/fx/Leaves.js` |
| El mapa (islas, casa, decoración) | `src/world/World.js` |
| Los árboles de bloques | `src/world/Voxels.js` |
| El puesto de café | `src/world/CoffeeStand.js` |

**Café:** cada método que quede vacío se muestra como "Coming soon". Pegá tus datos reales en `support.methods`: un link de pago en `url` (Stripe, Venmo) y tu dirección pública en `address`. Revisá bien la red de cada wallet.

**Personajes:** cualquier clase con la misma API sirve: `root` (Object3D apoyado en los pies), `update(dt, t, state)`, `express(expr, seg)`, `startWave(seg)` y `snap()`; `cheer(seg)` es opcional. Se registra en `characters.js` y se prueba con `?character=bot`. Falta armar el selector para que cada visitante elija.

**Zonas:** agregá una entrada a `ZONES` y el contador ("ZONE 1/3"), la bandera, el checkpoint y las monedas se arman solos.

## Rendimiento

- **Sin descargas pesadas:** todo (geometría, texturas, cielo, nubes, hojas, audio) se genera por código. La primera carga son ~370 KB. La librería del QR se baja recién al abrir una wallet.
- **Mundo estático fusionado por material**, con colores por vértice. Los árboles de vóxeles solo generan las caras expuestas.
- **Hojas en una sola llamada de dibujo** instanciada. Toda la simulación cuesta ~0.1 ms de CPU por frame.
- **Colisiones con BVH** (`three-mesh-bvh`). Cada zona desbloqueada suma su propio BVH y las plataformas móviles son cajas analíticas.
- **Calidad adaptativa:** arranca en `high` (MSAA 4×, bloom, sombras 2048) y baja sola a `medium` o `low` si los FPS no alcanzan. También ajusta la cantidad de hojas. Se puede forzar con `?quality=low|medium|high`.
- **Shaders precompilados** durante la carga (sin tirones al empezar).

## Estructura

```
src/
├── main.js            ← orquesta todo: modos, tutorial, quests, zonas, reapariciones
├── content.js         ← TU CONTENIDO
├── theme.js           ← TU PALETA
├── styles.css         ← interfaz
├── core/              ← motor, input, audio sintetizado, router, colisiones
├── world/             ← mapa, parkour, vóxeles, café, cielo, teclas 3D, zonas, pantalla
├── player/            ← personajes (ninja, robot), controlador físico y cámara
├── fx/                ← partículas, hojas, vapor y texto 3D de bloques
├── game/Quests.js     ← logros guardados en localStorage
└── ui/UI.js           ← capa DOM
```

El progreso (quests, zonas, monedas, tutorial y sonido) se guarda en `localStorage` con claves `mateo.*`. Para empezar de cero, borralas desde las DevTools.

## Licencia

El código es open source bajo la licencia [MIT](LICENSE). Dependencias: three.js, three-mesh-bvh y qrcode-generator (MIT); fuentes Unbounded, Inter y JetBrains Mono vía Fontsource (SIL OFL).

La licencia MIT cubre el código. No cubre el nombre y la marca Leafy Ninja ni Built by Oak, ni las capturas y videos de otros sitios en `public/works/`.
