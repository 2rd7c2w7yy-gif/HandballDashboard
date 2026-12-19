/**
 * Live-Ticker: Spiele des heutigen Tages über alle JSG-Mannschaften.
 *
 * Der Terminkalender kommt aus dem lokalen Snapshot (leagues.json). Die
 * aktuellen Spielstände liefert src/data/live.json, das alle 10 Minuten
 * vom Live-Workflow (update-live.yml) von handball4all aktualisiert und
 * committet wird. Die App lädt diese Datei während der Spiele jede Minute
 * direkt von raw.githubusercontent.com (kein API-Key im Client nötig).
 */
import rawLive from './data/live.json';
import type { TodayGame } from './teamData';
import { isoDateTime } from './teamData';

/** Neuester Live-Stand auf main (Cache-Busting via Zeitstempel). */
export const REMOTE_LIVE_URL =
  'https://raw.githubusercontent.com/2rd7c2w7yy-gif/HandballDashboard/main/src/data/live.json';

export type LiveFile = {
  /** Tag der Spiele (YYYY-MM-DD) – verhindert die Anzeige veralteter Stände. */
  day: string;
  fetchedAt: string;
  games: TodayGame[];
};

/** Beim Build eingebetteter Stand (Fallback ohne Netzwerk). */
export const STATIC_LIVE = rawLive as unknown as LiveFile;

/** Holt den neuesten Live-Stand von GitHub (raw), null bei Fehler. */
export async function fetchRemoteLive(): Promise<LiveFile | null> {
  try {
    const res = await fetch(`${REMOTE_LIVE_URL}?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || typeof data.day !== 'string' || !Array.isArray(data.games)) return null;
    return data as LiveFile;
  } catch {
    return null;
  }
}

/**
 * Legt den Live-Stand über den Terminkalender des heutigen Tages:
 * Spielstände und Live-Flags aus live.json gewinnen, Termine, Hallen und
 * Reihenfolge kommen aus dem Snapshot. Ein Live-Stand von einem anderen
 * Tag wird ignoriert.
 */
export function mergeTodayGames(baseline: TodayGame[], liveFile: LiveFile | null, dayIso: string): TodayGame[] {
  if (!liveFile || liveFile.day !== dayIso) return baseline;
  const byId = new Map<string, TodayGame>();
  for (const g of baseline) byId.set(g.id, g);
  for (const lg of liveFile.games) {
    if (!lg || typeof lg.id !== 'string') continue;
    byId.set(lg.id, { ...(byId.get(lg.id) ?? {}), ...lg });
  }
  return [...byId.values()].sort((a, b) => a.time.localeCompare(b.time) || a.teamKey.localeCompare(b.teamKey));
}

export type GameStatus = 'upcoming' | 'live' | 'finished';

/**
 * Status eines heutigen Spiels:
 * - live: API meldet das Spiel als laufend oder der Spielstand steht fest,
 *         während das Spiel noch im Zeitfenster (Anpfiff + 2,5 h) läuft
 * - finished: Spielstand steht fest und das Zeitfenster ist abgelaufen
 * - upcoming: noch kein Spielstand bekannt
 */
export function gameStatus(g: TodayGame, dayIso: string, now: Date): GameStatus {
  if (g.live) return 'live';
  if (g.goalsHome === null || g.goalsGuest === null) return 'upcoming';
  const iso = isoDateTime(dayIso, g.time);
  const start = iso ? new Date(iso).getTime() : Number.NaN;
  if (!Number.isFinite(start)) return 'finished';
  return now.getTime() <= start + 150 * 60_000 ? 'live' : 'finished';
}

/** true, solange irgendein Spiel des Tages im Zeitfenster läuft. */
export function anyGameActive(games: TodayGame[], dayIso: string, now: Date): boolean {
  return games.some((g) => gameStatus(g, dayIso, now) !== 'upcoming');
}

/** Heutiges Datum (YYYY-MM-DD) in der lokalen Zeitzone des Browsers. */
export function localDayIso(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
