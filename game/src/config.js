// Every tuning number, colour and glyph in one place. The playfield is a fixed
// 1280x800 logical area; the renderer scales it to the window, so no rule below
// depends on the screen size. All glyphs are plain ASCII, drawn in monospace.

export const FIELD = { width: 1280, height: 800 };

// The map is a grid of 57 columns x 27 rows, laid out as 3x3 regions of 19x9.
export const MAP = { cols: 57, rows: 27, regionCols: 19, regionRows: 9 };

// Canvas layout (logical pixels): map on the left, panel on the right.
export const LAYOUT = {
  cellW: 15,
  cellH: 24,
  mapX: 8,
  mapY: 52,
  panelX: 880,
  panelW: 392,
  logY: 712,
};

export const PLAYER = {
  hp: 24,
  stamina: 14,
  attack: 3,
  vision: 8, // tiles seen in open ground
  visionDark: 3, // tiles seen on dark floor without a lantern
  visionLantern: 10, // tiles seen with the lantern lit
};

export const ENEMY = {
  goat: { hp: 6, dmg: 3, chargeDmg: 4, chargeRange: 6 },
  wraith: { hp: 4, dmg: 2, lightDmg: 1 },
  crow: { hp: 3, dmg: 1 },
  mite: { hp: 1, dmg: 1 },
  beast: { hp: 99, dmg: 5 },
};

export const ITEM = {
  rationHeal: 4,
  bandageHeal: 7,
  stoneDmg: 2,
  stoneRange: 4,
  flareLight: 3, // radius lit for a few turns
  flareWraithDmg: 3,
};

export const CARRY_MAX = 8;

// The nine regions of the pass, in reading order (row-major, 1..9).
export const REGIONS = [
  { name: 'Trailhead Meadow', terrain: 'meadow', flavour: 'Grass and a last warm wind.' },
  { name: 'Pinewood', terrain: 'pine', flavour: 'Tall pines. Crows watch from above.' },
  { name: 'Scree Slope', terrain: 'scree', flavour: 'Loose rock underfoot. Goats own this slope.' },
  { name: 'Mist Hollow', terrain: 'mist', flavour: 'Fog that swallows sound. Something drifts here.' },
  { name: 'Goat Trail', terrain: 'trail', flavour: 'A narrow ledge path, worn by hooves.' },
  { name: 'Frozen Lake', terrain: 'lake', flavour: 'Black ice. One wrong step and you slide.' },
  { name: 'Shrine Ruins', terrain: 'shrine', flavour: 'Old stones, older warnings.' },
  { name: 'Cold Caves', terrain: 'caves', flavour: 'Dark as a closed eye. Bring light.' },
  { name: 'The Summit', terrain: 'summit', flavour: 'The top of the world. The mountain watches.' },
];

export const QUESTS = {
  relic: { label: 'Recover the relic', verb: 'RELIC RECOVERED' },
  curse: { label: 'Break the curse', verb: 'CURSE BROKEN' },
  beast: { label: 'Drive out the beast', verb: 'BEAST DRIVEN OUT' },
};

// Glyphs. Everything on the map is one of these; the legend panel lists them.
export const GLYPH = {
  wall: '#',
  floor: '.',
  pine: 'T',
  rock: '^',
  water: '~',
  ice: '=',
  chasm: ' ',
  cliff: '|',
  cursed: ':',
  tuft: '"',
  dark: 'd',
  player: '@',
  trailhead: 'X',
  goat: 'G',
  wraith: 'W',
  crow: 'K',
  mite: 'm',
  beast: 'B',
  hermit: 'H',
  shrine: 'S',
  relic: 'O',
  rope: 'r',
  lantern: 'l',
  picks: 'p',
  charm: 'a',
  bell: 'b',
  ration: 'e',
  bandage: '+',
  flare: 'f',
  stone: 's',
};

export const PALETTE = {
  backdrop: '#0d1117',
  panel: '#131a24',
  panelLine: '#2b3648',
  text: '#e8eef5',
  muted: '#8b98a9',
  dim: '#5a6678',
  accent: '#f2c94c',
  danger: '#e5534b',
  good: '#6fcf97',
  cold: '#7ec8e3',
  player: '#ffd166',
  wall: '#4a5568',
  floor: '#9aa7b8',
  pine: '#4caf6d',
  rock: '#8d99ae',
  water: '#4aa8dd',
  ice: '#a8d8ea',
  chasm: '#05070a',
  cliff: '#b08968',
  cursed: '#b06fd6',
  tuft: '#7d8a6a',
  dark: '#3a2f4a',
  goat: '#e8b04b',
  wraith: '#c9d1ff',
  crow: '#c0c8d8',
  mite: '#9be15d',
  beast: '#ef6c6c',
  hermit: '#f2a65a',
  shrine: '#d8b4fe',
  relic: '#ffd700',
  item: '#f2c94c',
  trailhead: '#6fcf97',
};

export const FONT = '"JetBrains Mono", "Cascadia Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace';

export const BEST_KEY = 'mountain-calls.best';
