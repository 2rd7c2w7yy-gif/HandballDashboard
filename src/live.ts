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
 * Status eines heutigen Spiels – maßgeblich ist das Live-Flag von handball4all:
 * - live: die API meldet das Spiel als laufend (Anpfiff bis Abpfiff inkl. Halbzeitpause)
 * - finished: Spielstand steht fest, das Spiel ist beendet (Live-Flag weg)
 * - upcoming: noch kein Spielstand bekannt
 *
 * Kein zeitfenster-basierter "Live"-Fallback mehr: nach dem Ende eines Spiels
 * zeigt die Karte sofort "Beendet" statt bis zu 2,5 Stunden "Live".
 */
export function gameStatus(g: TodayGame, dayIso: string, now: Date): GameStatus {
  void dayIso;
  void now;
  if (g.live) return 'live';
  if (g.goalsHome === null || g.goalsGuest === null) return 'upcoming';
  return 'finished';
}

/** true, solange irgendein Spiel des Tages gerade läuft. */
export function anyGameActive(games: TodayGame[], dayIso: string, now: Date): boolean {
  return games.some((g) => gameStatus(g, dayIso, now) === 'live');
}

/**
 * true, solange die 60-Sekunden-Aktualisierung laufen soll:
 * mindestens ein Spiel läuft ODER beginnt in den nächsten 10 Minuten.
 * Sind alle Spiele beendet (oder starten erst später), wird nicht mehr gepollt.
 */
export function shouldPollLive(games: TodayGame[], dayIso: string, now: Date): boolean {
  return games.some((g) => {
    const status = gameStatus(g, dayIso, now);
    if (status === 'live') return true;
    if (status !== 'upcoming') return false;
    const iso = isoDateTime(dayIso, g.time);
    const start = iso ? new Date(iso).getTime() : Number.NaN;
    return Number.isFinite(start) && start - now.getTime() <= 10 * 60_000;
  });
}

/** Heutiges Datum (YYYY-MM-DD) in der lokalen Zeitzone des Browsers. */
export function localDayIso(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * Ergebnis-Tönung aus JSG-Sicht: liegt die eigene Mannschaft vorne (win) oder
 * hinten (loss)? Für laufende UND beendete Spiele nutzbar.
 */
export type ScoreTone = 'win' | 'draw' | 'loss' | 'neutral';

export function jsgScoreTone(
  goalsHome: number | null | undefined,
  goalsGuest: number | null | undefined,
  isHome: boolean
): ScoreTone {
  if (goalsHome === null || goalsHome === undefined || goalsGuest === null || goalsGuest === undefined) {
    return 'neutral';
  }
  const own = isHome ? goalsHome : goalsGuest;
  const opp = isHome ? goalsGuest : goalsHome;
  if (own > opp) return 'win';
  if (own < opp) return 'loss';
  return 'draw';
}

/**
 * Textfarbe für Spielstände aus JSG-Sicht:
 * - Vorliegend/hinten: Grün/Rot – helles Grün/Rot, solange das Spiel läuft,
 *   dunkles Grün/Rot, sobald es beendet ist.
 * - Unentschieden: Amber; ohne Spielstand neutral.
 */
export function scoreTextClasses(tone: ScoreTone, live: boolean): string {
  switch (tone) {
    case 'win':
      return live
        ? 'text-emerald-400' // helles Grün
        : 'text-emerald-700 dark:text-emerald-300'; // dunkles Grün
    case 'loss':
      return live
        ? 'text-rose-400' // helles Rot
        : 'text-rose-700 dark:text-rose-300'; // dunkles Rot
    case 'draw':
      return live
        ? 'text-amber-400'
        : 'text-amber-700 dark:text-amber-300';
    default:
      return 'text-slate-900 dark:text-white';
  }
}

/**
 * Pill-/Badge-Klassen für beendete Spiele (Spielplan, Übersicht):
 * Sieg dunkles Grün, Niederlage dunkles Rot, Remis Amber, sonst neutral.
 */
export function scorePillClasses(resultType: 'win' | 'loss' | 'draw' | null | undefined): string {
  switch (resultType) {
    case 'win':
      return 'bg-emerald-700 text-white dark:bg-emerald-800 dark:text-emerald-50 border border-emerald-800/60';
    case 'draw':
      return 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border border-amber-300/60';
    case 'loss':
      return 'bg-rose-700 text-white dark:bg-rose-800 dark:text-rose-50 border border-rose-800/60';
    default:
      return 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400';
  }
}

// ------------------------------------------------- Direktabruf handball4all

const H4A_API = 'https://spo.handball4all.de/service/if_g_json.php';
const ORG_ID = '216';

type ApiGame = Record<string, unknown>;

const gamesOf = (part: unknown): ApiGame[] => {
  if (!part) return [];
  if (Array.isArray(part)) return part.flatMap((p) => (p as { games?: ApiGame[] })?.games ?? []);
  return ((part as { games?: ApiGame[] }).games ?? []);
};

const str = (value: unknown) => (value ?? '').toString().trim();

/** API-Datum "dd.mm.yy" in ISO "20yy-mm-dd" umwandeln. */
export function isoDateFromApi(raw: unknown): string | null {
  const m = /(\d{2})\.(\d{2})\.(\d{2})$/.exec(str(raw));
  return m ? `20${m[3]}-${m[2]}-${m[1]}` : null;
}

/**
 * Spielstand eines handball4all-API-Spiels auf einen Terminkalender-Eintrag
 * ("Baseline") anwenden. Metadaten (Mannschaft, Halle, Liga) bleiben vom
 * Snapshot, Spielstand und Live-Flag kommen frisch von der API.
 * Ausstehende Partien liefern Leerstrings (" ") statt Zahlen.
 */
export function applyApiGame(baseline: TodayGame, g: ApiGame): TodayGame {
  const homeGoals = str(g.gHomeGoals);
  const guestGoals = str(g.gGuestGoals);
  const htHome = str(g.gHomeGoals_1);
  const htGuest = str(g.gGuestGoals_1);
  const played = homeGoals !== '' && guestGoals !== '';
  return {
    ...baseline,
    time: str(g.gTime) || baseline.time,
    goalsHome: played ? Number(homeGoals) : null,
    goalsGuest: played ? Number(guestGoals) : null,
    htHome: played && htHome !== '' ? Number(htHome) : null,
    htGuest: played && htGuest !== '' ? Number(htGuest) : null,
    live: Boolean(g.live),
    reportId: str(g.sGID) || baseline.reportId || '0',
  };
}

/**
 * Holt die Spielstände des heutigen Tags DIREKT von der öffentlichen
 * handball4all-Schnittstelle (sendet CORS `access-control-allow-origin: *`,
 * kein API-Key nötig). Nur Ligen mit Spielen heute werden abgefragt.
 * Rückgabe null, wenn der Direktabruf fehlschlägt (Aufrufer fällt auf den
 * GitHub-Snapshot zurück).
 */
export async function refreshTodayGames(baseline: TodayGame[], dayIso: string): Promise<TodayGame[] | null> {
  if (!baseline.length) return baseline;
  const leagueIds = [...new Set(baseline.map((g) => g.leagueId).filter(Boolean))];
  if (!leagueIds.length) return null;
  try {
    const responses = await Promise.all(
      leagueIds.map(async (cl) => {
        const res = await fetch(`${H4A_API}?cmd=ps&og=${ORG_ID}&cl=${cl}&ca=1&t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
    );
    const byId = new Map(baseline.map((g) => [g.id, g]));
    for (const json of responses) {
      const payload = Array.isArray(json) ? json[0] : json;
      const apiGames = [
        ...gamesOf((payload as { content?: { actualGames?: unknown } })?.content?.actualGames),
        ...gamesOf((payload as { content?: { futureGames?: unknown } })?.content?.futureGames),
      ];
      for (const g of apiGames) {
        if (isoDateFromApi(g.gDate) !== dayIso) continue;
        const base = byId.get(str(g.gID));
        if (!base) continue;
        byId.set(base.id, applyApiGame(base, g));
      }
    }
    return [...byId.values()].sort((a, b) => a.time.localeCompare(b.time) || a.teamKey.localeCompare(b.teamKey));
  } catch {
    return null;
  }
}

// ------------------------------------------------- Spielminute

/**
 * Spielminute für die Live-Anzeige (nur solange die API das Spiel als
 * "live" meldet):
 * - 1. Halbzeit (noch kein Halbzeitstand): "N. Minute" ab Anpfiff
 * - 2. Halbzeit (Halbzeitstand steht): "2. Halbzeit" (Beginn der zweiten
 *   Hälfte hängt von der Länge der Pause ab und wird nicht spekulativ berechnet)
 * - ab 60 Minuten: "60+ Minuten"
 */
export function gameMinuteLabel(g: TodayGame, dayIso: string, now: Date): string | null {
  if (!g.live) return null;
  const iso = isoDateTime(dayIso, g.time);
  const start = iso ? new Date(iso).getTime() : Number.NaN;
  if (!Number.isFinite(start)) return null;
  const elapsed = Math.floor((now.getTime() - start) / 60_000);
  if (elapsed < 0) return null;
  if (g.htHome !== null || g.htGuest !== null) return '2. Halbzeit';
  if (elapsed >= 60) return '60+ Minuten';
  return `${elapsed + 1}. Minute`;
}

// ------------------------------------------------- Nachrichtenticker

export type TickerMessage = {
  key: string;
  gameId: string;
  text: string;
  ts: number;
};

const hhmm = (now: Date) => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(now.getHours())}:${pad(now.getMinutes())}`;
};

/**
 * Nachrichten für den Laufband-Ticker: vergleicht den neuen Spielstand mit
 * dem vorherigen Stand und leitet daraus Meldungen ab (Anpfiff, Tor,
 * Halbzeit, Spielende). Ohne Änderung entsteht keine Meldung.
 */
export function diffTickerMessages(
  prev: Record<string, TodayGame> | null,
  next: TodayGame[],
  dayIso: string,
  now: Date
): TickerMessage[] {
  const time = hhmm(now);
  const ts = now.getTime();
  const messages: Array<{ gameId: string; text: string }> = [];

  for (const g of next) {
    const p = prev?.[g.id];
    const status = gameStatus(g, dayIso, now);

    if (!p) {
      // Erste Sichtung: nur melden, wenn das Spiel schon läuft oder vorbei ist
      if (status === 'live') {
        messages.push({ gameId: g.id, text: `${time} Anpfiff! ${g.home} – ${g.guest} läuft` });
      } else if (status === 'finished') {
        messages.push({ gameId: g.id, text: `${time} Beendet: ${g.home} ${g.goalsHome}:${g.goalsGuest} ${g.guest}` });
      }
      continue;
    }

    const prevStatus = gameStatus(p, dayIso, now);

    if (prevStatus !== 'live' && status === 'live') {
      messages.push({ gameId: g.id, text: `${time} Anpfiff! ${g.home} – ${g.guest} ist unterwegs` });
    }

    const dHome = (g.goalsHome ?? 0) - (p.goalsHome ?? 0);
    const dGuest = (g.goalsGuest ?? 0) - (p.goalsGuest ?? 0);
    if (dHome > 0 && dGuest > 0) {
      messages.push({ gameId: g.id, text: `${time} Doppelschlag! ${g.home} und ${g.guest} treffen – ${g.goalsHome}:${g.goalsGuest}` });
    } else if (dHome > 0) {
      messages.push({ gameId: g.id, text: `${time} Tor für ${g.home}! Neuer Stand ${g.goalsHome}:${g.goalsGuest}` });
    } else if (dGuest > 0) {
      messages.push({ gameId: g.id, text: `${time} Tor für ${g.guest}! Neuer Stand ${g.goalsHome}:${g.goalsGuest}` });
    }

    if ((p.htHome === null || p.htGuest === null) && g.htHome !== null && g.htGuest !== null) {
      messages.push({ gameId: g.id, text: `${time} Halbzeit: ${g.home} ${g.htHome}:${g.htGuest} ${g.guest}` });
    }

    if (prevStatus !== 'finished' && status === 'finished') {
      messages.push({ gameId: g.id, text: `${time} Spiel beendet – Endstand ${g.goalsHome}:${g.goalsGuest} (${g.home} – ${g.guest})` });
    }
  }

  return messages.map((m, i) => ({ ...m, key: `${m.gameId}-${ts}-${i}`, ts }));
}
