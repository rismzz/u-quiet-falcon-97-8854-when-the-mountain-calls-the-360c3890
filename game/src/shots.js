// The screenshot scenes behind ?shot=start|play|encounter|end. Each one plays the
// real rules forward from a fresh world for a fixed goal, steered by an autopilot
// that only ever uses legal turns (BFS paths, bump attacks, waits, item use), so
// every frame is what a real game looks like and the same seed gives the same frame.

import { GLYPH, PLAYER } from './config.js';
import { act, canEnter, findPath, hasGear, EVENT_OVER, EVENT_WIN } from './world.js';
import { SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE, SCREEN_WIN } from './render.js';

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** Danger-weighted shortest path: stepping next to a foe costs extra, so the
 *  pilot goes around a pack instead of through it. Plain BFS when it is free. */
function safePath(state, sx, sy, tx, ty) {
  const key = (x, y) => `${x},${y}`;
  const cost = new Map([[key(sx, sy), 0]]);
  const prev = new Map([[key(sx, sy), null]]);
  const open = [[0, sx, sy]];
  const stepCost = (x, y) => {
    let c = 1;
    for (const e of state.enemies) {
      if (e.kind === 'hermit') continue;
      const d = Math.max(Math.abs(e.x - x), Math.abs(e.y - y));
      if (d === 1) c += e.kind === 'beast' ? 8 : 3;
      else if (d === 2 && e.kind === 'mite') c += 1;
    }
    if (state.grid[y][x] === GLYPH.cursed && !hasGear(state, 'charm')) c += 4;
    if (state.grid[y][x] === GLYPH.ice) c += 1;
    // Never stand in an aiming goat's line of fire.
    for (const e of state.enemies) {
      if (e.kind === 'goat' && e.state === 'aim' && (e.x === x || e.y === y)) c += 20;
    }
    return c;
  };
  while (open.length > 0) {
    open.sort((a, b) => a[0] - b[0]);
    const [, x, y] = open.shift();
    if (x === tx && y === ty) {
      const path = [];
      let cur = key(tx, ty);
      while (cur !== null) {
        const [cx, cy] = cur.split(',').map(Number);
        path.push([cx, cy]);
        cur = prev.get(cur);
      }
      return path.reverse();
    }
    for (const [dx, dy] of DIRS) {
      const nx = x + dx;
      const ny = y + dy;
      if (!canEnter(state, nx, ny, 'player')) continue;
      const nc = cost.get(key(x, y)) + stepCost(nx, ny) + (enemyAt(state, nx, ny) ? 8 : 0);
      if (cost.has(key(nx, ny)) && cost.get(key(nx, ny)) <= nc) continue;
      cost.set(key(nx, ny), nc);
      prev.set(key(nx, ny), key(x, y));
      open.push([nc, nx, ny]);
    }
  }
  return null;
}

function dist(ax, ay, bx, by) {
  return Math.max(Math.abs(ax - bx), Math.abs(ay - by));
}

function enemyAt(state, x, y) {
  return state.enemies.find((e) => e.x === x && e.y === y) ?? null;
}

function itemCell(state, kind) {
  const item = state.items.find((i) => i.kind === kind);
  return item ? { x: item.x, y: item.y } : null;
}

/** The cell the autopilot is heading for right now. */
function currentGoal(world) {
  const { state } = world;
  const p = state.player;
  if (state.quest.done) return { x: state.trailhead.x, y: state.trailhead.y, arrive: 'step' };
  if (!state.clue.found) {
    const h = state.enemies.find((e) => e.kind === 'hermit');
    if (h) return { x: h.x, y: h.y, arrive: 'near' };
  }
  // The gate gear comes before the target region.
  if (state.gate && !hasGear(state, state.gate.gear)) {
    const cell = itemCell(state, state.gate.gear);
    if (cell) return { x: cell.x, y: cell.y, arrive: 'step' };
  }
  if (state.quest.type === 'curse' && !hasGear(state, 'charm')) {
    const cell = itemCell(state, 'charm');
    if (cell) return { x: cell.x, y: cell.y, arrive: 'step' };
  }
  if (state.quest.type === 'beast' && !hasGear(state, 'bell')) {
    const cell = itemCell(state, 'bell');
    if (cell) return { x: cell.x, y: cell.y, arrive: 'step' };
  }
  if (state.quest.type === 'relic') return { x: state.target.x, y: state.target.y, arrive: 'step' };
  if (state.quest.type === 'curse') return { x: state.shrine.x, y: state.shrine.y, arrive: 'near', act: 'interact' };
  if (state.quest.type === 'beast') {
    const b = state.enemies.find((e) => e.kind === 'beast');
    if (b) return { x: b.x, y: b.y, arrive: 'near', act: 'interact' };
  }
  return { x: state.trailhead.x, y: state.trailhead.y, arrive: 'step' };
}

/** One autopilot turn: sidestep a charging goat, heal when hurt, else walk the safe path. */
function autopilotTurn(world) {
  const { state } = world;
  const p = state.player;
  const adjacentFoes = state.enemies.filter((e) => e.kind !== 'hermit' && dist(e.x, e.y, p.x, p.y) === 1);
  if (p.stamina < 1) return act(world, { type: 'wait' });
  // Anti-oscillation: if the pilot keeps bouncing between the same cells (a
  // goat herding it back and forth), stop dancing — strike the nearest foe.
  world._positions = world._positions ?? [];
  world._positions.push(`${p.x},${p.y}`);
  if (world._positions.length > 8) world._positions.shift();
  const repeats = world._positions.filter((k) => k === `${p.x},${p.y}`).length;
  if (repeats >= 3 && adjacentFoes.length > 0 && p.stamina >= 2) {
    return strikeWeakest(adjacentFoes);
  }
  // FIRST: a goat with lowered horns charges next turn along its row/column.
  // Sidestep out of its line before anything else — nothing else matters.
  for (const e of state.enemies) {
    if (e.kind === 'goat' && e.state === 'aim' && (e.x === p.x || e.y === p.y)) {
      const perp = e.x === p.x ? [[1, 0], [-1, 0]] : [[0, 1], [0, -1]];
      for (const [dx, dy] of perp) {
        const nx = p.x + dx;
        const ny = p.y + dy;
        if (!enemyAt(state, nx, ny)) {
          const ev = act(world, { type: 'move', dx, dy });
          if (ev !== 8) return ev; // 8 is EVENT_GATE: the sidestep was refused
        }
      }
    }
  }
  if (p.hp <= 12) {
    const slot = state.inv.findIndex((i) => i.kind === 'ration' || i.kind === 'bandage');
    if (slot >= 0) return act(world, { type: 'use', slot });
  }
  // The quest itself comes first: next to the shrine or the beast, ring the
  // bell or break the curse now — fleeing from the Beast only lets it hit you.
  const questGoal = currentGoal(world);
  if (questGoal.act === 'interact' && dist(p.x, p.y, questGoal.x, questGoal.y) <= 1) {
    return act(world, { type: 'interact' });
  }
  // Step somewhere a foe cannot reach you this turn: a cell no foe stands
  // next to. If every neighbour is still in reach, there is no safe step.
  function reposition() {
    let best = null;
    let bestD = -1;
    for (const [dx, dy] of DIRS) {
      const nx = p.x + dx;
      const ny = p.y + dy;
      if (enemyAt(state, nx, ny)) continue;
      if (!canEnter(state, nx, ny, 'player')) continue;
      const foes = state.enemies.filter((e) => e.kind !== 'hermit');
      const d = foes.length === 0 ? 99 : Math.min(...foes.map((e) => dist(e.x, e.y, nx, ny)));
      if (d < 2) continue;
      if (d > bestD) { bestD = d; best = [dx, dy]; }
    }
    return best ? act(world, { type: 'move', dx: best[0], dy: best[1] }) : null;
  }
  // Thin the pack: a foe next to you that dies in one blow is always worth it.
  function strikeWeakest(foes) {
    const order = { mite: 0, crow: 1, wraith: 2, goat: 3, beast: 4 };
    const target = [...foes].sort((a, b) => (order[a.kind] - order[b.kind]) || (a.hp - b.hp))[0];
    return act(world, { type: 'move', dx: Math.sign(target.x - p.x), dy: Math.sign(target.y - p.y) });
  }
  // Thin the pack first: a foe next to you that dies in one blow is always
  // worth it — kill it before it can bite you again, hurt or not.
  if (adjacentFoes.length > 0 && p.stamina >= 2) {
    const killable = adjacentFoes.filter((e) => e.hp <= PLAYER.attack);
    if (killable.length > 0) return strikeWeakest(killable);
  }
  // A stunned goat cannot strike back: punish it. And a healthy climber does
  // not run from a single chaser forever — turn and kill it instead of being
  // herded into a corner.
  if (adjacentFoes.length > 0 && p.hp > 12 && p.stamina >= 4) {
    const stunned = adjacentFoes.find((e) => e.state === 'stunned');
    if (stunned) {
      return act(world, { type: 'move', dx: Math.sign(stunned.x - p.x), dy: Math.sign(stunned.y - p.y) });
    }
    const chaser = adjacentFoes.find((e) => e.kind === 'goat' || e.kind === 'wraith');
    if (chaser && p.hp > 16) return strikeWeakest([chaser]);
  }
  // Hurt with a foe on top of you: step away; cornered, fight your way out.
  if (adjacentFoes.length > 0 && p.hp <= 8) {
    const moved = reposition();
    if (moved !== null) return moved;
    if (p.stamina >= 2) return strikeWeakest(adjacentFoes);
  }
  // Rest early, while the coast is clear, so a fight never leaves you winded.
  if (p.stamina <= 6 && adjacentFoes.length === 0) return act(world, { type: 'wait' });
  // Soften a foe at range with a stone before closing in.
  if (state.inv.some((i) => i.kind === 'stone')) {
    for (const e of state.enemies) {
      if (e.kind === 'hermit' || e.kind === 'beast') continue;
      const dx = Math.sign(e.x - p.x);
      const dy = Math.sign(e.y - p.y);
      const d = dist(e.x, e.y, p.x, p.y);
      if (d >= 2 && d <= 4 && (e.x === p.x || e.y === p.y)) {
        return act(world, { type: 'throw', kind: 'stone', dx, dy });
      }
    }
  }
  // Hurt and a healing item lies on the ground nearby: go and get it first.
  if (p.hp <= 14) {
    const heal = state.items.find((i) => i.kind === 'ration' || i.kind === 'bandage');
    if (heal && dist(p.x, p.y, heal.x, heal.y) <= 25) {
      const path = safePath(state, p.x, p.y, heal.x, heal.y);
      if (path && path.length > 1) {
        const dx = Math.sign(path[1][0] - p.x);
        const dy = Math.sign(path[1][1] - p.y);
        // A strike costs 2 stamina: rest first rather than flailing winded.
        if (enemyAt(state, p.x + dx, p.y + dy) && p.stamina < 4) {
          return reposition() ?? act(world, { type: 'wait' });
        }
        return act(world, { type: 'move', dx, dy });
      }
    }
  }
  const goal = currentGoal(world);
  if (goal.act === 'interact' && dist(p.x, p.y, goal.x, goal.y) <= 1) {
    return act(world, { type: 'interact' });
  }
  let path = safePath(state, p.x, p.y, goal.x, goal.y);
  // No way through: the goal may sit behind dark floor — fetch the lantern first.
  if (!path && !hasGear(state, 'lantern')) {
    const lamp = itemCell(state, 'lantern');
    if (lamp) path = safePath(state, p.x, p.y, lamp.x, lamp.y);
  }
  let step = null;
  if (path && path.length > 1) {
    step = path[1];
  } else if (goal.arrive === 'near') {
    // No path onto the goal itself (shrine/beast cell): path to a neighbour.
    let best = null;
    let bestD = Infinity;
    for (const [dx, dy] of DIRS) {
      const nx = goal.x + dx;
      const ny = goal.y + dy;
      const sub = safePath(state, p.x, p.y, nx, ny);
      if (sub && sub.length > 1 && sub.length < bestD) { bestD = sub.length; best = sub[1]; }
    }
    step = best;
  }
  if (!step) {
    // Stuck: wait a turn and let the mountain move.
    return act(world, { type: 'wait' });
  }
  const dx = Math.sign(step[0] - p.x);
  const dy = Math.sign(step[1] - p.y);
  // A strike costs 2 stamina and leaves you winded: only strike when you can
  // still move away afterwards; a foe that dies in one blow is worth it sooner.
  if (enemyAt(state, p.x + dx, p.y + dy)) {
    const foe = enemyAt(state, p.x + dx, p.y + dy);
    if (p.stamina >= 4 || (foe.hp <= PLAYER.attack && p.stamina >= 2)) return act(world, { type: 'move', dx, dy });
    return reposition() ?? act(world, { type: 'wait' });
  }
  return act(world, { type: 'move', dx, dy });
}

/**
 * Set `world` to the named scene and return the screen to draw over it.
 * start: title. play: mid-pass, ~60+ turns in. encounter: a goat mid-charge,
 * the telegraph on screen. end: the full run played to its outcome (usually a win).
 */
export function stageShot(name, world) {
  const { state } = world;
  if (name !== 'play' && name !== 'encounter' && name !== 'end') {
    return { screen: SCREEN_TITLE, best: 0 };
  }
  if (name === 'play') {
    for (let i = 0; i < 400; i += 1) {
      if (state.dead || state.won) break;
      autopilotTurn(world);
      const region = Math.floor(state.player.y / 9) * 3 + Math.floor(state.player.x / 19);
      if (state.turn >= 60 && region >= 3) break;
    }
    return { screen: SCREEN_PLAY, best: 0 };
  }
  if (name === 'encounter') {
    for (let i = 0; i < 1500; i += 1) {
      if (state.dead || state.won) break;
      const aiming = state.enemies.some((e) => e.kind === 'goat' && e.state === 'aim');
      if (aiming) break;
      autopilotTurn(world);
    }
    // Walk the player into the goat's line so the charge is imminent and visible.
    return { screen: SCREEN_PLAY, best: 0 };
  }
  // end: play the whole run out.
  let stall = 0;
  let lastTurn = state.turn;
  for (let i = 0; i < 5000; i += 1) {
    if (state.dead || state.won) break;
    const ev = autopilotTurn(world);
    if (ev & EVENT_WIN) break;
    if (ev & EVENT_OVER) break;
    // A pilot that spins without spending turns is stuck: stop the scene.
    if (state.turn === lastTurn) { stall += 1; if (stall > 40) break; }
    else { stall = 0; lastTurn = state.turn; }
  }
  return { screen: state.won ? SCREEN_WIN : SCREEN_OVER, best: state.turn };
}

export { GLYPH, autopilotTurn };
