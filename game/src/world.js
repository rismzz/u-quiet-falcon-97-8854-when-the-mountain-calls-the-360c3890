// The mountain itself: seeded generation of the nine-region pass, the quest, the
// clue, the gear, the enemies and their tactics, and the rockfall that changes
// the pass on the way back. Pure logic, no DOM: node can drive it directly.
// Every random draw comes from the seeded RNG, so the same seed is the same game.

import { CARRY_MAX, ENEMY, GLYPH, ITEM, MAP, PLAYER, QUESTS, REGIONS } from './config.js';
import { createRandom, seedString } from './random.js';

export const EVENT_NONE = 0;
export const EVENT_HIT = 1 << 0; // the player was hurt this turn
export const EVENT_PICKUP = 1 << 1;
export const EVENT_CLUE = 1 << 2;
export const EVENT_GATE = 1 << 3; // a gear gate refused the player
export const EVENT_QUEST = 1 << 4; // the quest objective is done
export const EVENT_CHANGED = 1 << 5; // the pass changed behind the player
export const EVENT_WIN = 1 << 6;
export const EVENT_OVER = 1 << 7; // death ended the run
export const EVENT_KILL = 1 << 8;

const GEAR_DEFS = {
  rope: { name: 'Climbing rope', glyph: GLYPH.rope, gear: 'rope', desc: 'Cross chasms.' },
  lantern: { name: 'Storm lantern', glyph: GLYPH.lantern, gear: 'lantern', desc: 'Light the dark floor. Press L to lift it.' },
  picks: { name: 'Climbing picks', glyph: GLYPH.picks, gear: 'picks', desc: 'Climb cliffs.' },
  charm: { name: 'Ward charm', glyph: GLYPH.charm, gear: 'charm', desc: 'Walk cursed ground unharmed.' },
  bell: { name: 'Goat bell', glyph: GLYPH.bell, gear: 'bell', desc: 'Drive out the beast. Press U beside it.' },
};

const CONSUMABLE_DEFS = {
  ration: { name: 'Ration', glyph: GLYPH.ration, desc: `Eat: heal ${ITEM.rationHeal}.` },
  bandage: { name: 'Bandage', glyph: GLYPH.bandage, desc: `Use: heal ${ITEM.bandageHeal}.` },
  flare: { name: 'Flare', glyph: GLYPH.flare, desc: 'Throw: light + hurt wraiths.' },
  stone: { name: 'Throwing stone', glyph: GLYPH.stone, desc: `Throw: ${ITEM.stoneDmg} damage.` },
};

const ENEMY_DEFS = {
  goat: { name: 'Rock-goat', glyph: GLYPH.goat, hp: ENEMY.goat.hp, dmg: ENEMY.goat.dmg },
  wraith: { name: 'Snow-wraith', glyph: GLYPH.wraith, hp: ENEMY.wraith.hp, dmg: ENEMY.wraith.dmg },
  crow: { name: 'Thieving crow', glyph: GLYPH.crow, hp: ENEMY.crow.hp, dmg: ENEMY.crow.dmg },
  mite: { name: 'Ice-mite', glyph: GLYPH.mite, hp: ENEMY.mite.hp, dmg: ENEMY.mite.dmg },
  beast: { name: 'The Beast', glyph: GLYPH.beast, hp: ENEMY.beast.hp, dmg: ENEMY.beast.dmg },
};

function inBounds(x, y) {
  return x >= 0 && y >= 0 && x < MAP.cols && y < MAP.rows;
}

function regionIndexAt(x, y) {
  const rx = Math.min(2, Math.floor(x / MAP.regionCols));
  const ry = Math.min(2, Math.floor(y / MAP.regionRows));
  return ry * 3 + rx;
}

function regionBounds(index) {
  const rx = index % 3;
  const ry = Math.floor(index / 3);
  return {
    x0: rx * MAP.regionCols,
    y0: ry * MAP.regionRows,
    x1: Math.min(MAP.cols - 1, (rx + 1) * MAP.regionCols - 1),
    y1: Math.min(MAP.rows - 1, (ry + 1) * MAP.regionRows - 1),
  };
}

/** Breadth-first path over walkable tiles for `who` ('player' | 'walker' | 'wraith'). */
export function findPath(state, sx, sy, tx, ty, who = 'player') {
  if (!inBounds(tx, ty) || !canEnter(state, tx, ty, who)) return null;
  const key = (x, y) => y * MAP.cols + x;
  const prev = new Map();
  const queue = [[sx, sy]];
  prev.set(key(sx, sy), null);
  while (queue.length > 0) {
    const [x, y] = queue.shift();
    if (x === tx && y === ty) {
      const path = [];
      let cur = key(tx, ty);
      while (cur !== null) {
        path.push([cur % MAP.cols, Math.floor(cur / MAP.cols)]);
        cur = prev.get(cur);
      }
      return path.reverse();
    }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (!inBounds(nx, ny) || prev.has(key(nx, ny))) continue;
      if (!canEnter(state, nx, ny, who)) continue;
      prev.set(key(nx, ny), key(x, y));
      queue.push([nx, ny]);
    }
  }
  return null;
}

export function tileAt(state, x, y) {
  if (!inBounds(x, y)) return GLYPH.wall;
  return state.grid[y][x];
}

function setTile(state, x, y, glyph) {
  if (inBounds(x, y)) state.grid[y] = state.grid[y].slice(0, x) + glyph + state.grid[y].slice(x + 1);
}

function enemyAt(state, x, y) {
  return state.enemies.find((e) => e.x === x && e.y === y) ?? null;
}

function itemAt(state, x, y) {
  return state.items.find((i) => i.x === x && i.y === y) ?? null;
}

function hasGear(state, gear) {
  return state.inv.some((i) => i.gear === gear);
}

function countKind(state, kind) {
  return state.inv.filter((i) => i.kind === kind).length;
}

/** Can `who` step onto this tile? Gear gates apply to the player only. */
export function canEnter(state, x, y, who = 'player') {
  if (!inBounds(x, y)) return false;
  const t = tileAt(state, x, y);
  if (t === GLYPH.wall || t === GLYPH.pine || t === GLYPH.rock || t === GLYPH.water) return false;
  if (who === 'wraith') return t !== GLYPH.chasm; // drifts through walls, not over gaps
  if (t === GLYPH.chasm) return who === 'player' && hasGear(state, 'rope');
  if (t === GLYPH.cliff) return who === 'player' && hasGear(state, 'picks');
  if (t === GLYPH.dark) return who === 'player' && hasGear(state, 'lantern');
  return true;
}

function log(state, message) {
  state.log.unshift(message);
  if (state.log.length > 6) state.log.length = 6;
}

function randomFloorCell(state, rng, regionIndex, avoid = []) {
  const b = regionBounds(regionIndex);
  for (let tries = 0; tries < 200; tries += 1) {
    const x = b.x0 + 1 + Math.floor(rng() * (b.x1 - b.x0 - 1));
    const y = b.y0 + 1 + Math.floor(rng() * (b.y1 - b.y0 - 1));
    if (tileAt(state, x, y) !== GLYPH.floor && tileAt(state, x, y) !== GLYPH.dark) continue;
    if (avoid.some((p) => p.x === x && p.y === y)) continue;
    if (enemyAt(state, x, y) || itemAt(state, x, y)) continue;
    return { x, y };
  }
  return null;
}

function scatter(state, rng, regionIndex, glyph, count, avoid = []) {
  const placed = [];
  for (let i = 0; i < count; i += 1) {
    const cell = randomFloorCell(state, rng, regionIndex, [...avoid, ...placed]);
    if (!cell) break;
    setTile(state, cell.x, cell.y, glyph);
    placed.push(cell);
  }
  return placed;
}

function placeItem(state, kind, x, y) {
  const def = GEAR_DEFS[kind] ?? CONSUMABLE_DEFS[kind] ?? { name: 'Sun Relic', glyph: GLYPH.relic, gear: null };
  state.items.push({ kind, name: def.name, glyph: def.glyph, gear: def.gear ?? null, x, y });
}

/** Build the whole pass from a seed. */
export function createWorld(seed) {
  const rng = createRandom(seed);
  const grid = [];
  for (let y = 0; y < MAP.rows; y += 1) {
    let row = '';
    for (let x = 0; x < MAP.cols; x += 1) {
      row += (x === 0 || y === 0 || x === MAP.cols - 1 || y === MAP.rows - 1) ? GLYPH.wall : GLYPH.floor;
    }
    grid.push(row);
  }
  const state = {
    seed,
    seedText: seedString(seed),
    turn: 0,
    grid,
    regions: REGIONS.map((r, i) => ({ ...r, index: i, dark: r.terrain === 'caves' })),
    player: { x: 2, y: 2, hp: PLAYER.hp, maxHp: PLAYER.hp, stamina: PLAYER.stamina, maxStamina: PLAYER.stamina, lanternLit: false },
    inv: [],
    enemies: [],
    items: [],
    quest: { type: 'relic', label: '', targetRegion: 8, done: false },
    clue: { text: '', found: false, region: 1, x: 0, y: 0 },
    trailhead: { x: 2, y: 2 },
    target: { x: 0, y: 0, kind: 'relic' },
    shrine: { x: 0, y: 0, blessed: false },
    changed: false,
    storm: false,
    won: false,
    dead: false,
    log: [],
    kills: 0,
    itemsFound: 0,
    flareLight: null,
    explored: new Set(),
  };

  // Region border walls, with doorways carved by a seeded spanning tree (+ loops).
  const vBorders = [MAP.regionCols, MAP.regionCols * 2];
  const hBorders = [MAP.regionRows, MAP.regionRows * 2];
  for (const bx of vBorders) for (let y = 1; y < MAP.rows - 1; y += 1) setTile(state, bx - 1, y, GLYPH.wall);
  for (const by of hBorders) for (let x = 1; x < MAP.cols - 1; x += 1) setTile(state, x, by - 1, GLYPH.wall);
  // Corner crossings stay walls; doorways open them.
  const edges = [];
  for (let ry = 0; ry < 3; ry += 1) {
    for (let rx = 0; rx < 3; rx += 1) {
      if (rx < 2) edges.push([ry * 3 + rx, ry * 3 + rx + 1, 'v']);
      if (ry < 2) edges.push([ry * 3 + rx, (ry + 1) * 3 + rx, 'h']);
    }
  }
  // Shuffle edges, keep a spanning tree, then add one loop edge.
  for (let i = edges.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [edges[i], edges[j]] = [edges[j], edges[i]];
  }
  const parent = Array.from({ length: 9 }, (_, i) => i);
  const find = (a) => (parent[a] === a ? a : (parent[a] = find(parent[a])));
  const doorways = [];
  const carveDoorway = (a, b, kind) => {
    if (kind === 'v') {
      const bx = (Math.max(a, b) % 3) * MAP.regionCols - 1;
      const y = Math.floor(a / 3) * MAP.regionRows + 1 + Math.floor(rng() * (MAP.regionRows - 2));
      setTile(state, bx, y, GLYPH.floor);
      doorways.push({ x: bx, y, kind, a, b });
    } else {
      const by = Math.floor(Math.max(a, b) / 3) * MAP.regionRows - 1;
      const x = (a % 3) * MAP.regionCols + 1 + Math.floor(rng() * (MAP.regionCols - 2));
      setTile(state, x, by, GLYPH.floor);
      doorways.push({ x, y: by, kind, a, b });
    }
  };
  for (const [a, b, kind] of edges) {
    if (find(a) !== find(b)) {
      parent[find(a)] = find(b);
      carveDoorway(a, b, kind);
    }
  }
  // One extra loop doorway so the pass has an alternate route.
  const loop = edges.find(([a, b]) => find(a) === find(b));
  if (loop) carveDoorway(loop[0], loop[1], loop[2]);
  state.doorways = doorways;

  // Quest: one of three. The target region is one of the far regions (7..9)
  // when the pass allows it: the gate into it must be its only entrance, so
  // the gear that opens it is never optional — and removing the target's other
  // doorways must never cut the pass in two. Otherwise the target is a leaf
  // region of the pass, whose single doorway is the gate by construction.
  const questTypes = ['relic', 'curse', 'beast'];
  const questType = questTypes[Math.floor(rng() * 3)];
  const graphConnectedWithout = (skip) => {
    const adj = Array.from({ length: 9 }, () => []);
    for (const d of doorways) {
      if (skip.has(d)) continue;
      adj[d.a].push(d.b);
      adj[d.b].push(d.a);
    }
    const seen = new Set([0]);
    const queue = [0];
    while (queue.length > 0) {
      const r = queue.shift();
      for (const n of adj[r]) {
        if (!seen.has(n)) { seen.add(n); queue.push(n); }
      }
    }
    return seen.size === 9;
  };
  let targetRegion = null;
  let gateDoor = null;
  const candidates = [6, 7, 8].sort(() => rng() - 0.5);
  for (const cand of candidates) {
    const doors = doorways.filter((d) => d.a === cand || d.b === cand);
    if (doors.length === 0) continue;
    const gate = doors[0];
    const others = new Set(doors.filter((d) => d !== gate));
    if (graphConnectedWithout(others)) {
      targetRegion = cand;
      gateDoor = gate;
      for (const d of others) {
        setTile(state, d.x, d.y, GLYPH.wall);
        doorways.splice(doorways.indexOf(d), 1);
      }
      break;
    }
  }
  if (targetRegion === null) {
    const degree = Array(9).fill(0);
    for (const d of doorways) { degree[d.a] += 1; degree[d.b] += 1; }
    const leaves = [1, 2, 3, 4, 5, 6, 7, 8].filter((r) => degree[r] === 1);
    targetRegion = leaves[Math.floor(rng() * leaves.length)];
    gateDoor = doorways.find((d) => d.a === targetRegion || d.b === targetRegion)
      ?? doorways[doorways.length - 1];
  }
  state.quest = { type: questType, label: QUESTS[questType].label, targetRegion, done: false };

  // The gate into the target region: chasm, cliff or a dark strip.
  const gateKinds = ['chasm', 'cliff', 'dark'];
  const gateKind = gateKinds[Math.floor(rng() * 3)];
  const gateGear = gateKind === 'chasm' ? 'rope' : gateKind === 'cliff' ? 'picks' : 'lantern';
  state.gate = { kind: gateKind, gear: gateGear, x: gateDoor.x, y: gateDoor.y };
  const gateGlyph = gateKind === 'chasm' ? GLYPH.chasm : gateKind === 'cliff' ? GLYPH.cliff : GLYPH.dark;
  setTile(state, gateDoor.x, gateDoor.y, gateGlyph);
  // Widen a chasm gate to two tiles so it reads as a real gap.
  if (gateKind === 'chasm') {
    if (gateDoor.kind === 'v') { setTile(state, gateDoor.x, gateDoor.y - 1, GLYPH.chasm); setTile(state, gateDoor.x, gateDoor.y + 1, GLYPH.chasm); }
    else { setTile(state, gateDoor.x - 1, gateDoor.y, GLYPH.chasm); setTile(state, gateDoor.x + 1, gateDoor.y, GLYPH.chasm); }
  }

  // Regions the player can reach WITHOUT crossing the gate: the clue and every
  // piece of gear the quest needs must live here, or the run could never start.
  const regionAdj = Array.from({ length: 9 }, () => []);
  for (const d of doorways) {
    if (d === gateDoor) continue;
    regionAdj[d.a].push(d.b);
    regionAdj[d.b].push(d.a);
  }
  const reachable = new Set([0]);
  const reachQueue = [0];
  while (reachQueue.length > 0) {
    const r = reachQueue.shift();
    for (const n of regionAdj[r]) {
      if (!reachable.has(n)) { reachable.add(n); reachQueue.push(n); }
    }
  }
  state.reachable = [...reachable];
  // The same, but never setting foot on the Cold Caves' dark floor: the
  // lantern itself, the clue and every piece of quest gear must live here, or
  // the player could need the lantern to reach the lantern.
  const lanternFree = new Set([0]);
  const lfQueue = [0];
  while (lfQueue.length > 0) {
    const r = lfQueue.shift();
    for (const n of regionAdj[r]) {
      if (n === 7) continue; // the Cold Caves: dark floor, needs the lantern
      if (!lanternFree.has(n)) { lanternFree.add(n); lfQueue.push(n); }
    }
  }
  state.lanternFree = [...lanternFree];
  const pickReachable = (exclude = []) => {
    const opts = state.lanternFree.filter((r) => !exclude.includes(r));
    return opts[Math.floor(rng() * opts.length)];
  };

  // The cells just inside a doorway must stay open: terrain scatter and the
  // rockfall are never allowed to plant an obstacle on them, or a region seals.
  state.protected = new Set();
  for (const d of doorways) {
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      state.protected.add(`${d.x + dx},${d.y + dy}`);
    }
  }
  const protectedCells = [...state.protected].map((k) => {
    const [x, y] = k.split(',').map(Number);
    return { x, y };
  });

  // Terrain scatter per region.
  const terrainScatter = {
    pine: [[GLYPH.pine, 14], [GLYPH.rock, 3]],
    scree: [[GLYPH.rock, 12], [GLYPH.tuft, 4]],
    mist: [[GLYPH.tuft, 10], [GLYPH.rock, 4]],
    trail: [[GLYPH.rock, 6], [GLYPH.tuft, 4]],
    lake: [[GLYPH.water, 10], [GLYPH.ice, 12]],
    shrine: [[GLYPH.rock, 6], [GLYPH.cursed, 8]],
    caves: [[GLYPH.rock, 8]],
    summit: [[GLYPH.rock, 10], [GLYPH.ice, 6]],
    meadow: [[GLYPH.tuft, 10]],
  };
  for (let i = 0; i < 9; i += 1) {
    const terrain = REGIONS[i].terrain;
    for (const [glyph, count] of terrainScatter[terrain] ?? []) scatter(state, rng, i, glyph, count, protectedCells);
    if (terrain === 'caves') {
      // The Cold Caves floor is dark: impassable without the lantern.
      const b = regionBounds(i);
      for (let y = b.y0 + 1; y < b.y1; y += 1) {
        for (let x = b.x0 + 1; x < b.x1; x += 1) {
          if (tileAt(state, x, y) === GLYPH.floor) setTile(state, x, y, GLYPH.dark);
        }
      }
    }
  }

  // Trailhead and player start (region 1).
  const start = randomFloorCell(state, rng, 0) ?? { x: 2, y: 2 };
  state.trailhead = { ...start };
  state.player.x = start.x;
  state.player.y = start.y;

  // The true clue: a hermit who names the target region and the gear the gate
  // needs. He stands in the Pinewood when the pass allows it, else in the
  // nearest reachable region — always somewhere the player can reach. Never a lie.
  const hermitRegion = state.lanternFree.includes(1) ? 1 : pickReachable([0]);
  const hermitCell = randomFloorCell(state, rng, hermitRegion, [start]) ?? { x: 20, y: 4 };
  state.clue = {
    text: `The hermit points uphill: "${QUESTS[questType].label} — in ${REGIONS[targetRegion].name.toUpperCase()} (region ${targetRegion + 1}). The way in is ${gateKind === 'chasm' ? 'a chasm — bring ROPE' : gateKind === 'cliff' ? 'a cliff — bring PICKS' : 'dark ground — bring the LANTERN'}."`,
    found: false, region: hermitRegion, x: hermitCell.x, y: hermitCell.y,
  };
  state.enemies.push({ id: 'hermit', kind: 'hermit', x: hermitCell.x, y: hermitCell.y, hp: 99, maxHp: 99, state: 'idle' });

  // Quest target.
  const targetCell = randomFloorCell(state, rng, targetRegion, [start]) ?? { x: 50, y: 22 };
  state.target = { x: targetCell.x, y: targetCell.y, kind: questType };
  if (questType === 'relic') {
    placeItem(state, 'relic', targetCell.x, targetCell.y);
  } else if (questType === 'beast') {
    state.enemies.push({ id: 'beast', kind: 'beast', x: targetCell.x, y: targetCell.y, hp: ENEMY.beast.hp, maxHp: ENEMY.beast.hp, state: 'den', homeX: targetCell.x, homeY: targetCell.y });
  }
  // The shrine: for a curse quest it stands in the target region itself, where
  // the curse must be broken; otherwise it stands in the Shrine Ruins and
  // offers a blessing to whoever finds it.
  const shrineRegion = questType === 'curse' ? targetRegion : 6;
  const shrineCell = randomFloorCell(state, rng, shrineRegion, [start]) ?? { x: 10, y: 20 };
  state.shrine = { x: shrineCell.x, y: shrineCell.y, blessed: false };

  // Gear: everything the quest needs lives in regions reachable without the
  // gate gear — the gate gear itself, the lantern when the target is the dark
  // Cold Caves, and the charm or bell the quest itself demands. The rest of
  // the gear is scattered through the same reachable ground.
  const requiredGear = [gateGear];
  if (targetRegion === 7 && gateGear !== 'lantern') requiredGear.push('lantern');
  if (questType === 'curse') requiredGear.push('charm');
  if (questType === 'beast') requiredGear.push('bell');
  const gearSpots = [
    ...requiredGear.map((g) => [g, pickReachable()]),
    ['lantern', pickReachable()],
    ['picks', pickReachable()],
    ['charm', pickReachable()],
    ['bell', pickReachable()],
  ];
  const placedGear = new Set();
  for (const [gear, region] of gearSpots) {
    if (placedGear.has(gear)) continue;
    placedGear.add(gear);
    const cell = randomFloorCell(state, rng, Math.min(8, region), [start]);
    if (cell) placeItem(state, gear, cell.x, cell.y);
  }
  // Consumables scattered across the pass.
  const consumables = ['ration', 'ration', 'ration', 'bandage', 'bandage', 'flare', 'flare', 'stone', 'stone', 'stone'];
  for (const kind of consumables) {
    const region = Math.floor(rng() * 9);
    const cell = randomFloorCell(state, rng, region, [start]);
    if (cell) placeItem(state, kind, cell.x, cell.y);
  }

  // Enemies: 2-4 per region, types matched to the terrain.
  const regionEnemies = {
    pine: ['crow', 'crow', 'mite'],
    scree: ['goat', 'goat', 'mite'],
    mist: ['wraith', 'wraith', 'crow'],
    trail: ['goat', 'crow', 'mite'],
    lake: ['mite', 'mite', 'mite', 'goat'],
    shrine: ['wraith', 'crow', 'mite'],
    caves: ['wraith', 'wraith', 'mite'],
    summit: ['goat', 'mite', 'mite', 'wraith'],
    meadow: ['mite', 'crow', 'goat'],
  };
  let enemyId = 0;
  for (let i = 0; i < 9; i += 1) {
    const kinds = regionEnemies[REGIONS[i].terrain] ?? ['mite'];
    const count = 2 + Math.floor(rng() * 2);
    for (let n = 0; n < count; n += 1) {
      const kind = kinds[Math.floor(rng() * kinds.length)];
      const cell = randomFloorCell(state, rng, i, [start]);
      if (!cell) break;
      const def = ENEMY_DEFS[kind];
      state.enemies.push({
        id: `e${enemyId++}`, kind, x: cell.x, y: cell.y,
        hp: def.hp, maxHp: def.hp, state: 'roam', turns: 0, stolen: null,
      });
    }
  }

  log(state, `Seed ${state.seedText}. ${QUESTS[questType].label} — somewhere up the pass.`);
  log(state, `Find the hermit in ${REGIONS[state.clue.region].name}. He knows the way.`);
  return { state, seed };
}

function visionRadius(state) {
  const p = state.player;
  let r = PLAYER.vision;
  if (state.regions[regionIndexAt(p.x, p.y)].dark && !hasGear(state, 'lantern')) r = PLAYER.visionDark;
  if (p.lanternLit && hasGear(state, 'lantern')) r = PLAYER.visionLantern;
  if (state.storm) r -= 1;
  return Math.max(2, r);
}

/** Chebyshev distance, the grid's natural measure. */
function dist(ax, ay, bx, by) {
  return Math.max(Math.abs(ax - bx), Math.abs(ay - by));
}

function lineClear(state, ax, ay, bx, by) {
  // Straight lines only (same row or column); walls, pines and rocks block.
  if (ax !== bx && ay !== by) return false;
  const steps = Math.max(Math.abs(bx - ax), Math.abs(by - ay));
  const dx = bx === ax ? 0 : (bx - ax) / steps;
  const dy = by === ay ? 0 : (by - ay) / steps;
  for (let i = 1; i < steps; i += 1) {
    const t = tileAt(state, ax + dx * i, ay + dy * i);
    if (t === GLYPH.wall || t === GLYPH.pine || t === GLYPH.rock) return false;
  }
  return true;
}

function damagePlayer(world, amount, source) {
  const { state } = world;
  state.player.hp -= amount;
  log(state, `${source} hits you for ${amount}. (${Math.max(0, state.player.hp)}/${state.player.maxHp} HP)`);
  if (state.player.hp <= 0) {
    state.player.hp = 0;
    state.dead = true;
    log(state, 'You fall in the snow. The mountain keeps you.');
  }
  return EVENT_HIT;
}

function killEnemy(world, enemy) {
  const { state } = world;
  state.enemies = state.enemies.filter((e) => e !== enemy);
  state.kills += 1;
  if (enemy.stolen) {
    placeItem(state, enemy.stolen, enemy.x, enemy.y);
    log(state, `The crow drops your ${CONSUMABLE_DEFS[enemy.stolen].name.toLowerCase()}!`);
  }
  log(state, `You slay the ${ENEMY_DEFS[enemy.kind].name.toLowerCase()}.`);
}

function playerAttack(world, enemy) {
  const { state } = world;
  if (enemy.kind === 'beast') {
    log(state, 'Your blade skitters off the beast’s hide. It fears the bell, not steel.');
    return EVENT_NONE;
  }
  enemy.hp -= PLAYER.attack;
  log(state, `You strike the ${ENEMY_DEFS[enemy.kind].name.toLowerCase()} for ${PLAYER.attack}.`);
  if (enemy.hp <= 0) {
    killEnemy(world, enemy);
    return EVENT_KILL;
  }
  return EVENT_NONE;
}

function pickupAt(world, x, y) {
  const { state } = world;
  const item = itemAt(state, x, y);
  if (!item) return EVENT_NONE;
  if (item.kind === 'relic') {
    state.items = state.items.filter((i) => i !== item);
    state.itemsFound += 1;
    log(state, 'You lift the Sun Relic. It is warm as a coal.');
    return completeQuest(world);
  }
  if (state.inv.length >= CARRY_MAX) {
    log(state, `Your pack is full — you leave the ${item.name.toLowerCase()} here.`);
    return EVENT_NONE;
  }
  state.items = state.items.filter((i) => i !== item);
  state.inv.push({ kind: item.kind, name: item.name, glyph: item.glyph, gear: item.gear ?? null });
  state.itemsFound += 1;
  log(state, `Picked up: ${item.name}. ${GEAR_DEFS[item.kind]?.desc ?? CONSUMABLE_DEFS[item.kind]?.desc ?? ''}`);
  return EVENT_PICKUP;
}

function completeQuest(world) {
  const { state } = world;
  state.quest.done = true;
  log(state, `${QUESTS[state.quest.type].verb}! Now get back to the trailhead — alive.`);
  applyRockfall(world);
  return EVENT_QUEST | EVENT_CHANGED;
}

/** The return journey: rockfall blocks old doorways, opens a new gap, moves the mountain. */
export function applyRockfall(world) {
  const { state } = world;
  if (state.changed) return;
  state.changed = true;
  state.storm = true;
  const rng = createRandom(state.seed + 777);
  // Collapse two doorways that are not the one the player stands near.
  const doors = [...state.doorways].sort(() => rng() - 0.5).slice(0, 2);
  for (const d of doors) {
    setTile(state, d.x, d.y, GLYPH.wall);
    log(state, `A rockfall seals a pass at ${REGIONS[regionIndexAt(d.x, d.y)].name}!`);
  }
  // Open a fresh gap in a random region border, so the way back is different.
  const border = Math.floor(rng() * 4);
  if (border < 2) {
    const bx = MAP.regionCols * (border + 1) - 1;
    const y = 1 + Math.floor(rng() * (MAP.rows - 2));
    if (tileAt(state, bx, y) === GLYPH.wall) { setTile(state, bx, y, GLYPH.floor); log(state, 'A slide tears a new gap in the ridge!'); }
  } else {
    const by = MAP.regionRows * (border - 1) - 1;
    const x = 1 + Math.floor(rng() * (MAP.cols - 2));
    if (tileAt(state, x, by) === GLYPH.wall) { setTile(state, x, by, GLYPH.floor); log(state, 'A slide tears a new gap in the ridge!'); }
  }
  // Rubble across the pass; enemies shift ground.
  let rubble = 0;
  for (let i = 0; i < 60 && rubble < 12; i += 1) {
    const x = 1 + Math.floor(rng() * (MAP.cols - 2));
    const y = 1 + Math.floor(rng() * (MAP.rows - 2));
    if (tileAt(state, x, y) !== GLYPH.floor) continue;
    if (state.protected.has(`${x},${y}`)) continue;
    if (dist(x, y, state.player.x, state.player.y) < 3) continue;
    if (itemAt(state, x, y) || enemyAt(state, x, y)) continue;
    if (state.trailhead.x === x && state.trailhead.y === y) continue;
    setTile(state, x, y, GLYPH.rock);
    rubble += 1;
  }
  for (const e of state.enemies) {
    if (e.kind === 'hermit' || e.kind === 'beast') continue;
    const cell = randomFloorCell(state, rng, regionIndexAt(e.x, e.y), [{ x: state.player.x, y: state.player.y }]);
    if (cell && dist(cell.x, cell.y, state.player.x, state.player.y) > 4) { e.x = cell.x; e.y = cell.y; }
  }
  // The way back must stay possible: if the rockfall sealed the player in,
  // reopen collapsed doorways until a path to the trailhead exists again.
  if (!findPath(state, state.player.x, state.player.y, state.trailhead.x, state.trailhead.y, 'player')) {
    for (const d of doors) {
      setTile(state, d.x, d.y, GLYPH.floor);
      log(state, '...but one blocked pass cracks open again. The mountain is not done with you.');
      if (findPath(state, state.player.x, state.player.y, state.trailhead.x, state.trailhead.y, 'player')) break;
    }
  }
  log(state, 'The mountain groans — a rockfall reshapes the pass behind you!');
}

function stepEnemies(world) {
  const { state } = world;
  const p = state.player;
  state._mitePackSpent = false; // the swarm's pack bonus is spent once per turn
  let events = EVENT_NONE;
  for (const e of [...state.enemies]) {
    if (state.dead || state.won) break;
    if (e.kind === 'hermit') continue;
    const d = dist(e.x, e.y, p.x, p.y);
    const adjacent = d === 1;

    if (e.kind === 'goat') {
      if (e.state === 'stunned') { e.state = 'roam'; e.turns = 0; continue; }
      if (e.state === 'aim') {
        // Charge in a straight line at the player (or where they stood).
        const dx = p.x === e.x ? 0 : (p.x > e.x ? 1 : -1);
        const dy = p.y === e.y ? 0 : (p.y > e.y ? 1 : -1);
        let hit = false;
        for (let i = 0; i < ENEMY.goat.chargeRange; i += 1) {
          const nx = e.x + dx;
          const ny = e.y + dy;
          if (nx === p.x && ny === p.y) { hit = true; break; }
          if (!canEnter(state, nx, ny, 'walker') || enemyAt(state, nx, ny)) break;
          e.x = nx; e.y = ny;
        }
        if (hit) {
          events |= damagePlayer(world, ENEMY.goat.chargeDmg, 'The charging rock-goat');
        } else {
          log(state, 'The rock-goat thunders past and stumbles!');
        }
        e.state = 'stunned';
        continue;
      }
      if (d <= ENEMY.goat.chargeRange && (e.x === p.x || e.y === p.y) && lineClear(state, e.x, e.y, p.x, p.y)) {
        e.state = 'aim';
        log(state, 'The rock-goat lowers its horns and paws the ground — SIDESTEP!');
        continue;
      }
      if (adjacent) { events |= damagePlayer(world, ENEMY.goat.dmg, 'The rock-goat'); continue; }
      // Goats are territorial: they chase only inside their own region.
      moveToward(state, e, p.x, p.y, d <= 8 && regionIndexAt(e.x, e.y) === regionIndexAt(p.x, p.y));
      continue;
    }

    if (e.kind === 'wraith') {
      e.turns += 1;
      // Light hurts it: lantern or a burning flare drives it back.
      const lit = (p.lanternLit && hasGear(state, 'lantern') && d <= PLAYER.visionLantern)
        || (state.flareLight && dist(e.x, e.y, state.flareLight.x, state.flareLight.y) <= state.flareLight.r);
      if (lit) {
        e.hp -= ENEMY.wraith.lightDmg;
        log(state, 'Light sears the snow-wraith!');
        if (e.hp <= 0) { killEnemy(world, e); events |= EVENT_KILL; continue; }
        moveAway(state, e, p.x, p.y);
        continue;
      }
      if (e.turns % 2 === 0) continue; // it drifts slowly, one step every two turns
      if (adjacent) { events |= damagePlayer(world, ENEMY.wraith.dmg, 'The snow-wraith'); continue; }
      moveToward(state, e, p.x, p.y, d <= 10, 'wraith');
      continue;
    }

    if (e.kind === 'crow') {
      if (e.state === 'flee') {
        e.turns -= 1;
        if (e.turns <= 0) e.state = 'roam';
        moveAway(state, e, p.x, p.y);
        continue;
      }
      if (adjacent) {
        const stealable = state.inv.findIndex((i) => CONSUMABLE_DEFS[i.kind]);
        if (stealable >= 0) {
          const stolen = state.inv.splice(stealable, 1)[0];
          e.stolen = stolen.kind;
          e.state = 'flee';
          e.turns = 5;
          log(state, `The crow snatches your ${stolen.name.toLowerCase()} and flaps away! Chase it or let it go.`);
          moveAway(state, e, p.x, p.y);
          continue;
        }
        events |= damagePlayer(world, ENEMY.crow.dmg, 'The thieving crow');
        continue;
      }
      moveToward(state, e, p.x, p.y, d <= 6 && regionIndexAt(e.x, e.y) === regionIndexAt(p.x, p.y));
      continue;
    }

    if (e.kind === 'mite') {
      if (adjacent) {
        // The pack bites together, once per turn: the first mite in the pack
        // deals the pack's damage, the rest deal a single bite each.
        const pack = state.enemies.filter((o) => o.kind === 'mite' && dist(o.x, o.y, p.x, p.y) === 1).length;
        const dmg = state._mitePackSpent ? ENEMY.mite.dmg : ENEMY.mite.dmg + Math.max(0, pack - 1);
        state._mitePackSpent = true;
        events |= damagePlayer(world, dmg, `The ice-mite swarm (${pack} biting)`);
        continue;
      }
      // Mites are territorial too: they hunt only inside their own region.
      moveToward(state, e, p.x, p.y, d <= 7 && regionIndexAt(e.x, e.y) === regionIndexAt(p.x, p.y));
      continue;
    }

    if (e.kind === 'beast') {
      if (adjacent) { events |= damagePlayer(world, ENEMY.beast.dmg, 'The Beast'); continue; }
      if (d <= 5) moveToward(state, e, p.x, p.y, true);
      continue;
    }
  }
  return events;
}

function moveToward(state, e, tx, ty, active, who = 'walker') {
  if (!active) {
    // Wander: one deterministic step, rotating by position and turn.
    const order = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const start = (e.x * 7 + e.y * 13 + state.turn) % 4;
    for (let i = 0; i < 4; i += 1) {
      const [dx, dy] = order[(start + i) % 4];
      const nx = e.x + dx;
      const ny = e.y + dy;
      if (canEnter(state, nx, ny, who) && !enemyAt(state, nx, ny) && !(state.player.x === nx && state.player.y === ny)) {
        e.x = nx; e.y = ny;
        return;
      }
    }
    return;
  }
  // Greedy step that most reduces Chebyshev distance.
  let best = null;
  let bestD = dist(e.x, e.y, tx, ty);
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const nx = e.x + dx;
    const ny = e.y + dy;
    if (!canEnter(state, nx, ny, who)) continue;
    if (enemyAt(state, nx, ny)) continue;
    if (state.player.x === nx && state.player.y === ny) continue;
    const dd = dist(nx, ny, tx, ty);
    if (dd < bestD) { bestD = dd; best = [nx, ny]; }
  }
  if (best) { e.x = best[0]; e.y = best[1]; }
}

function moveAway(state, e, tx, ty) {
  let best = null;
  let bestD = dist(e.x, e.y, tx, ty);
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = e.x + dx;
    const ny = e.y + dy;
    if (!canEnter(state, nx, ny, 'walker')) continue;
    if (enemyAt(state, nx, ny)) continue;
    if (state.player.x === nx && state.player.y === ny) continue;
    const dd = dist(nx, ny, tx, ty);
    if (dd > bestD) { bestD = dd; best = [nx, ny]; }
  }
  if (best) { e.x = best[0]; e.y = best[1]; }
}

function endTurn(world) {
  const { state } = world;
  state.turn += 1;
  // You catch your breath as the turn passes: stamina comes back slowly.
  state.player.stamina = Math.min(state.player.maxStamina, state.player.stamina + 1);
  // Cursed ground bites the unwarded.
  if (tileAt(state, state.player.x, state.player.y) === GLYPH.cursed && !hasGear(state, 'charm')) {
    state.player.hp -= 1;
    log(state, 'The cursed ground chills you. (-1 HP)');
    if (state.player.hp <= 0) {
      state.player.hp = 0;
      state.dead = true;
      log(state, 'You fall in the snow. The mountain keeps you.');
      return EVENT_HIT | EVENT_OVER;
    }
  }
  // Flare light burns down.
  if (state.flareLight) {
    state.flareLight.turns -= 1;
    if (state.flareLight.turns <= 0) state.flareLight = null;
  }
  // The hermit speaks when you come close.
  if (!state.clue.found) {
    const h = state.enemies.find((e) => e.kind === 'hermit');
    if (h && dist(h.x, h.y, state.player.x, state.player.y) <= 1) {
      state.clue.found = true;
      log(state, state.clue.text);
      return EVENT_CLUE;
    }
  }
  // Win: back at the trailhead with the quest done.
  if (state.quest.done && state.player.x === state.trailhead.x && state.player.y === state.trailhead.y) {
    state.won = true;
    log(state, 'You step back onto the trailhead, quest done. The mountain lets you go.');
    return EVENT_WIN;
  }
  return EVENT_NONE;
}

/** One player action, then the enemies answer. Returns an event bitmask. */
export function act(world, action) {
  const { state } = world;
  if (state.dead || state.won) return EVENT_NONE;
  let events = EVENT_NONE;
  const p = state.player;

  if (action.type === 'wait') {
    p.stamina = Math.min(p.maxStamina, p.stamina + 3);
    log(state, 'You catch your breath. (+4 stamina)');
  } else if (action.type === 'move') {
    const nx = p.x + action.dx;
    const ny = p.y + action.dy;
    const foe = inBounds(nx, ny) ? enemyAt(state, nx, ny) : null;
    if (foe && foe.kind !== 'hermit') {
      if (p.stamina < 2) { log(state, 'Too winded to strike — wait (.) to catch your breath.'); return EVENT_NONE; }
      p.stamina -= 2;
      events |= playerAttack(world, foe);
    } else if (foe && foe.kind === 'hermit') {
      log(state, 'The hermit nods. "Up. Always up."');
    } else if (!canEnter(state, nx, ny, 'player')) {
      const t = tileAt(state, nx, ny);
      if (t === GLYPH.chasm) log(state, 'A chasm yawns ahead — you need ROPE to cross.');
      else if (t === GLYPH.cliff) log(state, 'A sheer cliff — you need PICKS to climb.');
      else if (t === GLYPH.dark) log(state, 'Dark as a closed eye — you need the LANTERN.');
      else log(state, 'No way through there.');
      return EVENT_GATE;
    } else {
      if (p.stamina < 1) { log(state, 'Too winded to move — wait (.) to catch your breath.'); return EVENT_NONE; }
      p.stamina -= 1;
      p.x = nx; p.y = ny;
      // Ice: slide on while the floor stays frozen.
      let slides = 0;
      while (tileAt(state, p.x, p.y) === GLYPH.ice && slides < 4) {
        const sx = p.x + action.dx;
        const sy = p.y + action.dy;
        if (!canEnter(state, sx, sy, 'player') || enemyAt(state, sx, sy)) break;
        p.x = sx; p.y = sy;
        slides += 1;
        if (tileAt(state, p.x, p.y) !== GLYPH.ice) break;
      }
      if (slides > 0) log(state, 'You slide across the black ice!');
      events |= pickupAt(world, p.x, p.y);
      if (state.quest.done && p.x === state.trailhead.x && p.y === state.trailhead.y) {
        // Win is checked in endTurn; fall through to enemy turns first.
      }
    }
  } else if (action.type === 'use') {
    events |= useSlot(world, action.slot);
    if (events === EVENT_NONE && !state.dead) { /* useSlot logs its own failures */ }
  } else if (action.type === 'throw') {
    events |= throwItem(world, action.kind, action.dx, action.dy);
  } else if (action.type === 'interact') {
    events |= interact(world);
  } else if (action.type === 'lantern') {
    if (!hasGear(state, 'lantern')) { log(state, 'You carry no lantern.'); return EVENT_NONE; }
    p.lanternLit = !p.lanternLit;
    log(state, p.lanternLit ? 'You lift the lantern high. The dark steps back.' : 'You shutter the lantern.');
  }

  if (state.dead || state.won) return events;
  events |= stepEnemies(world);
  if (state.dead) return events | EVENT_OVER;
  events |= endTurn(world);
  if (state.won) events |= EVENT_WIN;
  if (state.dead) events |= EVENT_OVER;
  return events;
}

function useSlot(world, slot) {
  const { state } = world;
  const item = state.inv[slot];
  if (!item) { log(state, 'Nothing in that pack slot.'); return EVENT_NONE; }
  if (item.kind === 'ration') {
    state.inv.splice(slot, 1);
    state.player.hp = Math.min(state.player.maxHp, state.player.hp + ITEM.rationHeal);
    log(state, `You eat a ration. (+${ITEM.rationHeal} HP)`);
    return EVENT_PICKUP;
  }
  if (item.kind === 'bandage') {
    state.inv.splice(slot, 1);
    state.player.hp = Math.min(state.player.maxHp, state.player.hp + ITEM.bandageHeal);
    log(state, `You bind your wounds. (+${ITEM.bandageHeal} HP)`);
    return EVENT_PICKUP;
  }
  if (item.kind === 'flare' || item.kind === 'stone') {
    log(state, `Press ${item.kind === 'flare' ? 'F' : 'T'} then a direction to throw the ${item.name.toLowerCase()}.`);
    return EVENT_NONE;
  }
  log(state, `The ${item.name.toLowerCase()} is carried, not used.`);
  return EVENT_NONE;
}

function throwItem(world, kind, dx, dy) {
  const { state } = world;
  const slot = state.inv.findIndex((i) => i.kind === kind);
  if (slot < 0) { log(state, `You carry no ${kind}.`); return EVENT_NONE; }
  state.inv.splice(slot, 1);
  const p = state.player;
  let x = p.x;
  let y = p.y;
  const range = kind === 'stone' ? ITEM.stoneRange : 5;
  for (let i = 0; i < range; i += 1) {
    const nx = x + dx;
    const ny = y + dy;
    const t = tileAt(state, nx, ny);
    if (t === GLYPH.wall || t === GLYPH.pine || t === GLYPH.rock) break;
    x = nx; y = ny;
    const foe = enemyAt(state, x, y);
    if (foe && foe.kind !== 'hermit') {
      if (kind === 'stone') {
        foe.hp -= ITEM.stoneDmg;
        log(state, `Your stone cracks into the ${ENEMY_DEFS[foe.kind].name.toLowerCase()} for ${ITEM.stoneDmg}.`);
        if (foe.hp <= 0) killEnemy(world, foe);
      } else {
        state.flareLight = { x, y, r: ITEM.flareLight, turns: 6 };
        foe.hp -= ITEM.flareWraithDmg;
        log(state, `The flare bursts — light floods the dark and sears the ${ENEMY_DEFS[foe.kind].name.toLowerCase()}!`);
        if (foe.hp <= 0) killEnemy(world, foe);
      }
      return EVENT_KILL;
    }
  }
  if (kind === 'flare') {
    state.flareLight = { x, y, r: ITEM.flareLight, turns: 6 };
    log(state, 'The flare hisses and burns, lighting the dark.');
  } else {
    log(state, 'The stone clatters away into the dark.');
  }
  return EVENT_NONE;
}

function interact(world) {
  const { state } = world;
  const p = state.player;
  const near = (x, y) => dist(x, y, p.x, p.y) <= 1;
  // Beast first: the bell drives it out.
  const beast = state.enemies.find((e) => e.kind === 'beast');
  if (beast && near(beast.x, beast.y)) {
    if (state.quest.type !== 'beast') return EVENT_NONE;
    if (!hasGear(state, 'bell')) {
      log(state, 'The Beast bares its teeth. Something that rings might drive it off...');
      return EVENT_NONE;
    }
    state.enemies = state.enemies.filter((e) => e !== beast);
    log(state, 'You ring the goat bell — the Beast flinches, turns, and flees down the pass!');
    return completeQuest(world);
  }
  // Shrine: break the curse, or take a blessing.
  if (near(state.shrine.x, state.shrine.y)) {
    if (state.quest.type === 'curse' && !state.quest.done) {
      if (!hasGear(state, 'charm')) {
        log(state, 'The shrine hums with cold. A ward charm would let you break this curse.');
        return EVENT_NONE;
      }
      log(state, 'You set the ward charm on the shrine. The cold lifts like morning fog.');
      return completeQuest(world);
    }
    if (!state.shrine.blessed) {
      state.shrine.blessed = true;
      state.player.maxHp += 2;
      state.player.hp = Math.min(state.player.maxHp, state.player.hp + 2);
      log(state, 'The old shrine blesses you. (+2 max HP)');
      return EVENT_PICKUP;
    }
    log(state, 'The shrine is quiet now.');
    return EVENT_NONE;
  }
  // Hermit: hear the clue again.
  const hermit = state.enemies.find((e) => e.kind === 'hermit');
  if (hermit && near(hermit.x, hermit.y)) {
    state.clue.found = true;
    log(state, state.clue.text);
    return EVENT_CLUE;
  }
  log(state, 'Nothing here answers you.');
  return EVENT_NONE;
}

/** A fresh world for this seed (used by reset and the screenshot scenes). */
export function resetWorld(world) {
  const fresh = createWorld(world.seed);
  world.state = fresh.state;
  return world;
}

/** One-line run summary for the end screens. */
export function runSummary(state) {
  const outcome = state.won ? 'QUEST COMPLETE — home safe' : state.dead ? 'DIED ON THE MOUNTAIN' : 'STILL CLIMBING';
  return {
    outcome,
    seed: state.seedText,
    turns: state.turn,
    kills: state.kills,
    itemsFound: state.itemsFound,
    quest: state.quest.label,
    region: REGIONS[regionIndexAt(state.player.x, state.player.y)].name,
    regionNumber: regionIndexAt(state.player.x, state.player.y) + 1,
  };
}

export { regionIndexAt, visionRadius, hasGear, countKind, GEAR_DEFS, CONSUMABLE_DEFS, ENEMY_DEFS };
