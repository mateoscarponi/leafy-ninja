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
//   cover: imagen opcional. Poné el archivo en /public/works/ y escribí
//          '/works/mi-proyecto.jpg'. Si queda vacío, se genera una portada.
export const works = [
  {
    id: 'project-01',
    title: 'Project One',
    year: '2026',
    role: 'Design & Development',
    description:
      'Space for your first project: what it is, the problem it solves, your role and the result. Two or three lines work best.',
    stack: ['three.js', 'WebGL', 'Vite'],
    link: 'https://example.com',
    repo: '',
    color: '#DBAB52',
    cover: '',
  },
  {
    id: 'project-02',
    title: 'Project Two',
    year: '2025',
    role: 'Frontend',
    description:
      'Space for your second project. Mention the stack, the interesting technical challenge and a number if you have one.',
    stack: ['React', 'TypeScript', 'Node'],
    link: 'https://example.com',
    repo: 'https://github.com/',
    color: '#E0733A',
    cover: '',
  },
  {
    id: 'project-03',
    title: 'Project Three',
    year: '2025',
    role: 'Creative Coding',
    description:
      'Space for your third project: an experiment, a game, a shader or a side project you are proud of.',
    stack: ['GLSL', 'WebAudio', 'Canvas'],
    link: 'https://example.com',
    repo: '',
    color: '#B3A548',
    cover: '',
  },
  {
    id: 'project-04',
    title: 'Project Four',
    year: '2024',
    role: 'Full-stack',
    description:
      'Space for your fourth project. Add or remove entries in this list: the gallery adapts to any number of works.',
    stack: ['Next.js', 'PostgreSQL', 'Tailwind'],
    link: 'https://example.com',
    repo: '',
    color: '#E8DBC0',
    cover: '',
  },
];

// ── ABOUT ────────────────────────────────────────────────────────────────────
export const about = {
  kicker: 'About',
  title: 'Hi, I’m Mateo.',
  paragraphs: [
    'Space for your bio: who you are, where you are based and what kind of work you love to do. Keep it short and personal.',
    'Second paragraph: your experience, the teams or clients you worked with, and what you are looking for right now.',
    'Third paragraph (optional): what you do outside of code — the things that shape how you build.',
  ],
  skills: ['JavaScript / TypeScript', 'three.js · WebGL', 'React', 'Node.js', 'GLSL', 'UI / Motion'],
  experience: [
    { when: '2025 — Now', what: 'Role · Company' },
    { when: '2023 — 2025', what: 'Role · Company' },
    { when: '2021 — 2023', what: 'Role · Company' },
  ],
  links: [
    { label: 'Email', href: 'mailto:hello@example.com' },
    { label: 'GitHub', href: 'https://github.com/' },
    { label: 'LinkedIn', href: 'https://www.linkedin.com/' },
    { label: 'X', href: 'https://x.com/' },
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
