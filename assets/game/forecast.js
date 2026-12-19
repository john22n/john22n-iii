import { SOLDIER, TC_HP, dist } from "./rules.js";

// Shared softmax weights fitted to five-second snapshots of spectator seeds 1–50.
export function winChances(colonies) {
  const troops = colonies.flatMap(c => c.soldiers);
  const weights = colonies.map(c => {
    if (!c.alive) return 0;
    const fort = c.gateHp / 300 + .5 * c.hp / TC_HP;
    const army = c.soldiers.reduce((sum, s) => sum + s.hp, 0) / 100;
    const recruits = Math.min(5, c.food / SOLDIER.food, c.gold / SOLDIER.gold);
    const attackers = troops.filter(s => s.targetId === c.id && dist(s, c) < 160).length;
    return Math.exp(.53 * fort + .11 * c.villagers.length + .18 * army + .05 * recruits
      + (c.ally ? .12 : 0) - .23 * attackers);
  });

  // Allocate rounding points by largest remainder so the cards total 100%.
  const total = weights.reduce((sum, w) => sum + w, 0);
  const shares = weights.map(w => 100 * w / total);
  const percentages = shares.map(Math.floor);
  const left = 100 - percentages.reduce((sum, p) => sum + p, 0);
  const remainder = i => shares[i] - percentages[i];
  const order = shares.map((_, i) => i).sort((a, b) => remainder(b) - remainder(a));
  for (const i of order.slice(0, left)) percentages[i]++;
  return percentages;
}
