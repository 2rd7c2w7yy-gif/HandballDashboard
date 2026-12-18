// Live-Synchronisation des Snapshot-Stands – komplett ohne eigenen API-Key im Client.
//
// Der API-Key (Basic Auth für spo.handball4all.de) wird ausschließlich server-seitig
// verwendet: lokal via HANDBALL4ALL_API_KEY und in GitHub Actions als Secret im
// täglichen Workflow (.github/workflows/update-data.yml), der leagues.json committed.
// Die App holt sich den neuesten Snapshot von raw.githubusercontent.com (CORS: *).

/** Neuester Snapshot auf main (Cache-Busting via Zeitstempel). */
export const REMOTE_SNAPSHOT_URL =
  'https://raw.githubusercontent.com/2rd7c2w7yy-gif/HandballDashboard/main/src/data/leagues.json';

/** Ab diesem Alter gilt der Snapshot als veraltet (24 h). */
export const STALE_AFTER_MS = 24 * 60 * 60 * 1000;

const LS_KEY = 'hbd-live-snapshot';
const LS_LAST_REFRESH = 'hbd-last-refresh';

/** Sperrfrist für die manuelle Aktualisierung (Ressourcenschonung). */
export const REFRESH_COOLDOWN_MS = 15 * 60 * 1000;

/** Zeitstempel der letzten ausgeführten Aktualisierung speichern. */
export function saveLastRefresh(ts: number = Date.now()): void {
  try {
    localStorage.setItem(LS_LAST_REFRESH, String(ts));
  } catch {
    /* ignorieren */
  }
}

/** Zeitstempel der letzten Aktualisierung (null, falls nie ausgeführt). */
export function loadLastRefresh(): number | null {
  try {
    const raw = localStorage.getItem(LS_LAST_REFRESH);
    const ts = raw ? Number(raw) : NaN;
    return Number.isFinite(ts) ? ts : null;
  } catch {
    return null;
  }
}

/**
 * Verbleibende Sperrfrist in Millisekunden (0 = Aktualisierung erlaubt).
 * `last` überschreibt den localStorage-Wert (für Tests).
 */
export function refreshCooldownRemaining(now: number = Date.now(), last: number | null = loadLastRefresh()): number {
  if (last === null) return 0;
  return Math.max(0, last + REFRESH_COOLDOWN_MS - now);
}

/** true, wenn der Snapshot älter als 24 h ist. */
export function isStale(fetchedAt: string, now: number = Date.now()): boolean {
  const ts = new Date(fetchedAt).getTime();
  if (Number.isNaN(ts)) return true;
  return now - ts > STALE_AFTER_MS;
}

export type RemoteSnapshot = { fetchedAt: string; data: unknown };

/** Holt den neuesten Snapshot von GitHub (raw), null bei Fehler. */
export async function fetchRemoteSnapshot(): Promise<RemoteSnapshot | null> {
  try {
    const res = await fetch(`${REMOTE_SNAPSHOT_URL}?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.fetchedAt) return null;
    return { fetchedAt: data.fetchedAt, data };
  } catch {
    return null;
  }
}

/** Merkt sich den zuletzt gesehenen Live-Snapshot im localStorage. */
export function saveLocalSnapshot(remote: RemoteSnapshot): void {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(remote));
  } catch {
    /* Storage voll/privat – ignorieren */
  }
}

/** Liefert den gecachten Live-Snapshot aus dem localStorage, falls vorhanden. */
export function loadLocalSnapshot(): RemoteSnapshot | null {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.fetchedAt && parsed?.data) return parsed as RemoteSnapshot;
    return null;
  } catch {
    return null;
  }
}
