// Reine Kennzahlen-Logik für "Disziplin & Abwehr" – ohne React/Recharts-Imports,
// damit sie in Tests direkt geladen werden kann.
import type { GameDiscipline } from './teamData';

/** Pearson-Korrelationskoeffizient zweier Zahlenreihen (0 bei zu wenigen Punkten). */
export function pearson(xs: number[], ys: number[]): number {
  const n = xs.length;
  if (n < 3) return 0;
  const mx = xs.reduce((a, v) => a + v, 0) / n;
  const my = ys.reduce((a, v) => a + v, 0) / n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i += 1) {
    num += (xs[i] - mx) * (ys[i] - my);
    dx += (xs[i] - mx) ** 2;
    dy += (ys[i] - my) ** 2;
  }
  if (dx === 0 || dy === 0) return 0;
  return num / Math.sqrt(dx * dy);
}

export type DisciplineMetrics = {
  games: number;
  avgTwoMin: number;
  avgGa: number;
  r: number;
  strength: string;
  calmGa: number;
  roughGa: number;
  diffGa: number;
  verdict: string;
};

/**
 * Zusammenhang zwischen eigenen 2-Minuten-Strafen und Gegentoren je Spiel.
 * Median-Split: saubere vs. strapaziöse Spiele nach Strafzahl.
 */
export function disciplineMetrics(gd: GameDiscipline[]): DisciplineMetrics | null {
  if (gd.length < 3) return null;
  const xs = gd.map((g) => g.twoMin);
  const ys = gd.map((g) => g.ga);
  const r = pearson(xs, ys);
  const avgTwoMin = xs.reduce((a, v) => a + v, 0) / xs.length;
  const avgGa = ys.reduce((a, v) => a + v, 0) / ys.length;

  const sorted = [...gd].sort((a, b) => a.twoMin - b.twoMin);
  const half = Math.ceil(sorted.length / 2);
  const calm = sorted.slice(0, half);
  const rough = sorted.slice(half);
  const avg = (list: GameDiscipline[]) => (list.length ? list.reduce((a, g) => a + g.ga, 0) / list.length : 0);
  const calmGa = avg(calm);
  const roughGa = avg(rough);
  const diffGa = roughGa - calmGa;

  const strength =
    r >= 0.5 ? 'deutlicher' : r >= 0.25 ? 'erkennbarer' : r <= -0.25 ? 'kein' : 'schwacher';
  const verdict =
    r >= 0.25
      ? `${(diffGa > 0 ? diffGa : 0).toFixed(1).replace('.', ',')} mehr Gegentore in den strapaziöseren Spielen`
      : 'kein messbarer Nachteil durch Strafen in dieser Stichprobe';

  return { games: gd.length, avgTwoMin, avgGa, r, strength, calmGa, roughGa, diffGa, verdict };
}
