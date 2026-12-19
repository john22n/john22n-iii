import { createMatch } from './assets/game/engine.js';

export function seededMatch(seed) {
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  return createMatch({ player: null, random });
}

if (import.meta.main) {
  const first = Number(process.argv[2] ?? 1);
  const count = Number(process.argv[3] ?? 1);
  if (!Number.isInteger(first) || first < 0 || !Number.isInteger(count) || count < 1 || first + count > 2 ** 32) {
    console.error('Usage: npm run simulate -- [first unsigned 32-bit seed] [positive match count]');
    process.exit(1);
  }
  for (let seed = first; seed < first + count; seed++) {
    const { game, update } = seededMatch(seed);
    for (let tick = 0; tick < 1200 * 20 && !game.over; tick++) update(0.05);
    const result = game.over ? game.recap?.winner ?? 'stalemate' : 'timeout';
    console.log(JSON.stringify({ seed, result, seconds: Number(game.t.toFixed(2)) }));
  }
}
