// ─────────────────────────────────────────────────────────────────────────────
//  CONTENIDO DEL PORTFOLIO — editá este archivo con tu información.
//  Todo lo que es texto (nombre, rol, proyectos, bio, links) vive acá.
// ─────────────────────────────────────────────────────────────────────────────

export const site = {
  name: 'Leafy Ninja',
  year: '26’',
  // Líneas debajo del logo (arriba a la izquierda).
  role: ['Built by Oak - Creative Development', 'Web · 3D · Interactive'],
  // Texto del cartel luminoso que flota sobre el mundo.
  neon: 'Leafy Ninja',
};

// ── WORKS ────────────────────────────────────────────────────────────────────
// Un objeto por proyecto. Campos:
//   title, year, role, description, stack (lista), link (URL), repo (URL o ''),
//   color (color de la pantalla del proyecto),
//   video: opcional, el sitio animado en loop (lo graba scripts/record-works.mjs).
//   cover: imagen opcional. Poné el archivo en /public/works/ y escribí
//          '/works/mi-proyecto.jpg'. Si queda vacío, se genera una portada.
export const works = [
  {
    id: 'built-by-oak',
    title: 'Built by Oak',
    year: '2026',
    role: 'Studio site · Design & Development',
    description:
      'The home of our applied AI and software studio. An autumn oak drops its leaves as you scroll, and a 3D desk shows our real projects running on a tablet, a laptop and a phone. You talk straight to the engineers who build the work.',
    stack: ['three.js', 'WebGL', 'Vite', 'JavaScript'],
    link: 'https://www.builtbyoak.com',
    repo: '',
    color: '#DBAB52',
    cover: '/works/built-by-oak.jpg',
    video: '/works/built-by-oak.mp4',
  },
  {
    id: 'pampa-rentals',
    title: 'Pampa Rentals',
    year: '2026',
    role: 'Business website · Full-stack',
    description:
      'Website for a New York company that leases and manages TLC-licensed For-Hire Vehicle plates. Built phone first, so drivers can check plates, terms and payment plans with one thumb and send an inquiry in seconds.',
    stack: ['Next.js', 'TypeScript', 'Tailwind CSS', 'Resend'],
    link: 'https://pamparentals.com',
    repo: '',
    color: '#E0733A',
    cover: '/works/pampa-rentals.jpg',
    video: '/works/pampa-rentals.mp4',
  },
  {
    id: 'meridian-medical',
    title: 'Meridian Medical',
    year: '2026',
    role: 'Website & AI back office',
    description:
      'Website and care operations platform for an orthopedic and spine center, designed around HIPAA. Applied AI drafts prior authorizations, verifies insurance and flags missing clinical documents before deadlines lapse, so staff get their time back.',
    stack: ['Next.js', 'Claude API', 'FHIR', 'Python'],
    link: 'https://meridianmedical.vercel.app/',
    repo: '',
    color: '#6FA3C8',
    cover: '/works/meridian-medical.jpg',
    video: '/works/meridian-medical.mp4',
  },
];

// ── ABOUT ────────────────────────────────────────────────────────────────────
export const about = {
  kicker: 'About',
  title: 'Hi, I’m Mateo.',
  paragraphs: [
    'I’m the founder of Built by Oak, a software and applied AI studio. We design, build and ship websites, 3D experiences and AI automations for businesses, and clients work directly with the developers, from strategy to launch.',
    'Leafy Ninja is an indie 3D game that runs in any browser, and the place where I learn game design by building. I made it from scratch at Built by Oak, from the level layout to the physics, the collisions and the visual effects. It adapts its quality to each device and was tuned by measuring GPU cost, so it stays smooth on an everyday phone.',
    'Explore the floating islands, collect coins and complete quests. Bunch of zones to climb, from the starting towers, to the Oak Tree and a festival of lanterns, each with checkpoints and a clock from start to flag. Beat a time and your name goes up on the leaderboard. If other players are online, you’ll see them running next to you in real time.',
    'Based in New York, originally from Córdoba, Argentina. Bilingual in English and Spanish.',
  ],
  skills: ['JavaScript / TypeScript', 'Three.js · WebGL', 'Next.js · React', 'Node.js', 'Python', 'C++17'],
  // "How it's built": las herramientas del juego (columna izquierda = área).
  experience: [
    { when: '3D', what: 'Three.js · WebGL' },
    { when: 'Physics', what: 'Three Mesh BVH Collisions' },
    { when: 'Multiplayer', what: 'WebSockets · Cloudflare' },
    { when: 'Build', what: 'JavaScript · Vite' },
  ],
  links: [
    { label: 'Built by Oak', href: 'https://www.builtbyoak.com' },
    { label: 'LinkedIn', href: 'https://www.linkedin.com/in/mateogscarponi/' },
    { label: 'GitHub', href: 'https://github.com/mateoscarponi' },
  ],
};

// ── CAFÉ (DONACIONES) ────────────────────────────────────────────────────────
// Completá cada método con tus datos reales. Lo que quede vacío se muestra
// como "Coming soon" y no se puede usar.
//   url: link de pago (Stripe Payment Link, perfil de Venmo...).
//   address: tu dirección pública. Revisá la red: enviar a la red equivocada
//            puede hacer perder la plata de quien te dona.
export const support = {
  kicker: 'Support',
  title: 'Buy me a coffee',
  text: 'If something here made you smile or helped you out, a coffee keeps the next project going. Thank you!',
  soon: 'Coming soon',
  copy: 'Copy address',
  copied: 'Copied!',
  scan: 'Scan to send',
  methods: [
    { id: 'card', kind: 'link', label: 'Card', detail: 'Credit or debit', url: '' },
    { id: 'venmo', kind: 'link', label: 'Venmo', detail: 'Send a tip', url: '' },
    { id: 'usdc', kind: 'crypto', label: 'USDC', detail: 'On Solana', network: 'Solana', address: '', warning: 'Send USDC only on the Solana network.' },
    { id: 'btc', kind: 'crypto', label: 'Bitcoin', detail: 'BTC', network: 'Bitcoin', address: '', warning: 'Send only BTC on the Bitcoin network.' },
    { id: 'sol', kind: 'crypto', label: 'Solana', detail: 'SOL', network: 'Solana', address: '', warning: 'Send only SOL on the Solana network.' },
  ],
};

// ── TEXTOS DE LA INTERFAZ ────────────────────────────────────────────────────
export const copy = {
  loading: 'Gathering leaves…',
  start: 'Press any key to start',
  startTouch: 'Tap to start',
  prompts: {
    works: 'View works',
    about: 'About me',
    coffee: 'Buy me a coffee',
    travel: 'Travel',
    records: 'Records',
  },
  tutorial: [
    'Move with WASD or the arrow keys',
    'Press Space to jump',
    'Press Space in the air: you can jump up to 3 times',
    'Nice! Now explore — climb the tower straight ahead',
  ],
  tutorialTouch: [
    'Drag on the left side to move',
    'Tap Jump to jump',
    'Tap Jump in the air: you can jump up to 3 times',
    'Nice! Now explore — climb the tower straight ahead',
  ],
  quests: {
    tutorial: 'Tutorial completed',
    sections: 'Visited every section',
    works: 'Saw every project',
    summit: 'Reached the summit',
    bounce: 'Boing! Found the bounce pad',
    zones: 'Conquered every zone',
  },
  questTitle: 'Quest completed',
  oops: 'Oops! Back to solid ground',
  checkpoint: 'Back to your checkpoint',
  zone: {
    conquered: 'Zone conquered',
    saved: 'Checkpoint saved',
    unlocked: 'New zone unlocked',
    unlockedText: 'Keep climbing!',
    lantern: 'Lantern lit',
    lanternText: 'Checkpoint saved',
    all: 'Every zone conquered',
    allText: 'The lanterns are flying for you!',
  },
  // Árbol de las nubes: tablero de viajes a las zonas ya alcanzadas.
  records: {
    kicker: 'Hall of fame',
    title: 'Fastest ninjas',
    text: 'Each zone is timed from its start to its flag. Fall and the clock resets. Beat a time and your name goes up in the leaderboard.',
    board: 'RECORDS', // título del cartel
    foot: 'FASTEST FROM START TO FLAG',
    empty: 'Be the first',
    close: 'Close',
    hint: 'Esc to close',
    hintTouch: 'Tap outside to close',
    newRecord: 'NEW RECORD',
    newBest: 'NEW BEST',
    recordToast: 'New record',
  },
  travel: {
    kicker: 'The Cloud Tree',
    title: 'Where to?',
    text: 'Pick a zone you have reached and a cloud will fly you to its checkpoint.',
    board: 'TRAVEL', // título del cartel del tronco
    zones: ['The Tower', 'Mushroom Leap', 'Drifting Planks', 'Autumn Wind', 'The Great Oak', 'Lantern Festival'],
    done: 'Conquered',
    current: 'In progress',
    lantern: 'Lantern lit',
    locked: 'Locked',
    lockedHint: 'Conquer zone {n} first',
    go: 'Go',
    resume: 'Continue',
    close: 'Close',
    hint: 'Esc to close · arrows to choose',
    hintTouch: 'Tap a zone, then Go',
    arrived: 'Off you go!',
    zoneLabel: 'Zone',
  },
};
