// A small seeded random number generator (mulberry32): the same seed gives the
// same mountain, which is what makes runs repeatable and the screenshot scenes
// deterministic. World code must only ever draw randomness from this.

export function createRandom(seed) {
  let a = seed | 0;
  return function random() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A short, human-readable seed from the RNG: four base-36 characters. */
export function seedString(seed) {
  return (seed >>> 0).toString(36).toUpperCase().padStart(7, '0').slice(-4);
}
