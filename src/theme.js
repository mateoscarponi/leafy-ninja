// ─────────────────────────────────────────────────────────────────────────────
//  PALETA — todos los colores del sitio salen de acá.
//  Cambiá estos valores y se actualizan la UI (variables CSS) y el mundo 3D.
//  La base es la paleta cálida de Built by Oak (madera, papel y hojas de otoño).
// ─────────────────────────────────────────────────────────────────────────────

export const oak = {
  paper: '#FBF7EC',
  oat: '#F3E9D7',
  birch: '#E8DBC0',
  honey: '#DBAB52',
  amber: '#CC9140',
  oak: '#B9742D',
  chestnut: '#8F5624',
  walnut: '#5E3A1F',
  espresso: '#1E1612',
  bark: '#2C211A',
  leaf: '#94933F',
  moss: '#6E6E2D',
  rust: '#BC5B2C',
  ember: '#7F3618',
};

// Colores de las hojas que caen: [peso, color].
export const leafTones = [
  [5, '#CC9140'],
  [4, '#B9742D'],
  [4, '#DBAB52'],
  [3, '#BC5B2C'],
  [2, '#9B5A2B'],
  [2, '#E0873A'],
  [1, '#94933F'],
];

// Juegos de colores para las copas de los árboles.
export const treeSets = {
  honey: { base: ['#DBAB52', '#E4B862', '#CC9140'], deep: ['#B9742D', '#A8682A'], spark: ['#F3D48A', '#BC5B2C'], trunk: ['#5E3A1F', '#6D4526', '#4D2F19'] },
  copper: { base: ['#B9742D', '#C27A30', '#BC5B2C'], deep: ['#8F5624', '#7F3618'], spark: ['#DBAB52', '#E0873A'], trunk: ['#4D2F19', '#5E3A1F', '#3D2614'] },
  birch: { base: ['#E2D0AE', '#CAB088', '#E8DBC0'], deep: ['#A98D66', '#BFA47C'], spark: ['#CC9140', '#BC5B2C'], trunk: ['#9C8160', '#B3A07E', '#7F6A4E'] },
  olive: { base: ['#94933F', '#A3A046', '#B3A548'], deep: ['#6E6E2D', '#7B7A33'], spark: ['#DBAB52', '#CC9140'], trunk: ['#5E3A1F', '#6D4526', '#4D2F19'] },
};

export const palette = {
  // Interfaz
  ink: oak.paper,
  inkSoft: '#D9C8A9',
  bg: oak.espresso,
  panel: 'rgba(30, 22, 18, 0.82)',
  panelBorder: 'rgba(219, 171, 82, 0.28)',
  accent: oak.honey,
  accent2: '#F0C674', // miel clara: estrellas y monedas
  rust: '#C9622B',
  olive: oak.leaf,

  // Cielo y ambiente (atardecer de otoño)
  skyTop: '#2C1D14',
  skyMid: '#74401F',
  skyHorizon: '#D08A44',
  skyBottom: '#5A3520',
  fog: '#A9713F',
  sun: '#FFF0CF',
  sunLight: '#FFD9A6',
  hemiSky: '#FFE0B8',
  hemiGround: '#6A4427',
  cloud: '#DDAB72',
  cloudDeep: '#5E3A1F',

  // Islas
  grass: '#8E8F3F',
  grassLight: '#A5A048',
  grassDark: '#6F7030',
  soil: oak.walnut,
  rock: '#54402F',
  rockDark: '#34261C',
  path: oak.birch,
  pathDark: '#CAB088',
  wood: oak.oak,
  woodDark: oak.chestnut,
  walnut: oak.walnut,
  metal: '#3A2A20',
  plaster: oak.birch,
  roof: oak.rust,
  roofDark: '#9C4A25',

  // Luces
  lampWarm: '#FFC877',
  glow: oak.honey,
  glowRust: '#E0733A',
  glowPaper: oak.oat,
  glowWind: '#D9D27E',
  glowFinal: '#FFD27A', // zona 5 (el Gran Roble)
  wind: '#FFE9BC', // corrientes de aire de la zona 4

  // Mini ninja
  ninjaCloth: '#4A3426',
  ninjaClothLight: oak.walnut,
  ninjaScarf: '#D2672C',
  ninjaScarfTip: '#E9A04A',
  ninjaWrap: oak.oat,
  ninjaGold: oak.honey,
  ninjaSkin: '#F6E4C8',
  ninjaEye: oak.bark,
  ninjaBlush: '#E08A5C',
  ninjaSteel: '#6B5238',

  // Robot "Bit" (personaje alternativo)
  botShell: oak.oat,
  botAccent: oak.honey,
  botDark: oak.bark,
  botScreen: oak.espresso,
  botEye: '#FFD98A',
  botAntenna: '#E0733A',
  botBlush: '#E0733A',
};

export function applyCssVars(root = document.documentElement) {
  const map = {
    '--ink': palette.ink,
    '--ink-soft': palette.inkSoft,
    '--bg': palette.bg,
    '--panel': palette.panel,
    '--panel-border': palette.panelBorder,
    '--accent': palette.accent,
    '--accent-2': palette.accent2,
    '--rust': palette.rust,
    '--olive': palette.olive,
  };
  for (const [k, v] of Object.entries(map)) root.style.setProperty(k, v);
}
