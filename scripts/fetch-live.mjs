/**
 * Live-Ticker: holt den aktuellen Spielstand aller JSG-Spiele des HEUTIGEN
 * Tages von handball4all und schreibt sie nach src/data/live.json.
 *
 * Aufruf: node scripts/fetch-live.mjs   (ohne weitere Abhängigkeiten)
 *
 * Läuft in GitHub Actions alle 10 Minuten (.github/workflows/update-live.yml).
 * Nur Ligen mit Spielen heute werden abgefragt; ändert sich nichts am Stand,
 * wird die Datei nicht neu geschrieben (kein Commit, kein Deploy).
 *
 * Quelle: https://spo.handball4all.de/service/if_g_json.php?cmd=ps&og=216&cl=<liga>&ca=1
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { authHeaders } from './h4a-auth.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const outFile = resolve(root, 'src/data/live.json');
const snapshotFile = resolve(root, 'src/data/leagues.json');

const ORG_ID = '216';
const API = 'https://spo.handball4all.de/service/if_g_json.php';

/** Dieselbe Teamliste wie scripts/fetch-teams.mjs (Key, Anzeigename, Liga-ID). */
const TEAMS = [
  { key: 'wA', name: 'wA-Jugend', leagueId: '164856' },
  { key: 'wB', name: 'wB-Jugend', leagueId: '164861' },
  { key: 'wC', name: 'wC-Jugend', leagueId: '164876' },
  { key: 'mB', name: 'mB-Jugend', leagueId: '164786' },
  { key: 'mC', name: 'mC-Jugend', leagueId: '164806' },
  { key: 'd1', name: 'Damen 1', leagueId: '164756' },
  { key: 'd2', name: 'Damen 2', leagueId: '164761' },
  { key: 'h1', name: 'Herren 1', leagueId: '164116' },
  { key: 'h2', name: 'Herren 2', leagueId: '164131' },
];

/** Heutiges Datum in Deutschland (Europe/Berlin) als YYYY-MM-DD. */
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date());

const num = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

const isoDate = (raw) => {
  const m = /^(\d{2})\.(\d{2})\.(\d{2})$/.exec((raw ?? '').trim());
  return m ? `20${m[3]}-${m[2]}-${m[1]}` : null;
};

/** Findet den Kurznamen der JSG-Mannschaft in den Spielen dieser Liga. */
function jsgSideOf(games, teamName) {
  const sides = new Set();
  for (const g of games) {
    if (g.home) sides.add(g.home);
    if (g.guest) sides.add(g.guest);
  }
  const candidates = [...sides].filter((s) => /ilves|ladb/i.test(s));
  if (!candidates.length) return null;
  if (candidates.length === 1) return candidates[0];
  const wantsSecond = /2\s*$/.test(teamName);
  const withSuffix = candidates.find((c) => / 2$/.test(c));
  const withoutSuffix = candidates.find((c) => !/ 2$/.test(c));
  return (wantsSecond ? withSuffix : withoutSuffix) ?? candidates[0];
}

const gamesOf = (part) => {
  if (!part) return [];
  if (Array.isArray(part)) return part.flatMap((p) => p?.games ?? []);
  return part.games ?? [];
};

/** Spiel aus der Liga-API auf die Live-Ticker-Form bringen. */
function normalizeLiveGame(g, team, leagueName) {
  // handball4all liefert fuer ausstehende Partien Leerstrings (" ") statt Zahlen
  const homeGoals = (g.gHomeGoals ?? '').toString().trim();
  const guestGoals = (g.gGuestGoals ?? '').toString().trim();
  const htHome = (g.gHomeGoals_1 ?? '').toString().trim();
  const htGuest = (g.gGuestGoals_1 ?? '').toString().trim();
  const played = homeGoals !== '' && guestGoals !== '';
  const home = (g.gHomeTeam ?? '').trim();
  const guest = (g.gGuestTeam ?? '').trim();
  return {
    date: isoDate(g.gDate),
    id: String(g.gID ?? ''),
    teamKey: team.key,
    teamLabel: team.name,
    league: leagueName,
    home,
    guest,
    isHome: Boolean(team.side && home === team.side),
    time: (g.gTime ?? '').trim(),
    venue: [g.gGymnasiumName, g.gGymnasiumTown].filter((v) => (v ?? '').trim()).join(', '),
    goalsHome: played ? num(homeGoals) : null,
    goalsGuest: played ? num(guestGoals) : null,
    htHome: played && htHome !== '' ? num(htHome) : null,
    htGuest: played && htGuest !== '' ? num(htGuest) : null,
    live: Boolean(g.live),
    reportId: String(g.sGID ?? '0'),
  };
}

async function fetchLeague(leagueId) {
  const url = `${API}?cmd=ps&og=${ORG_ID}&cl=${leagueId}&ca=1`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (HandballDashboard Live-Ticker)',
      Referer: 'https://www.handball4all.de/',
      Accept: 'application/json',
      ...authHeaders(),
    },
  });
  if (res.status === 401) throw new Error(`HTTP 401 für Liga ${leagueId} – API-Key fehlt/ungültig (HANDBALL4ALL_API_KEY)`);
  if (!res.ok) throw new Error(`HTTP ${res.status} für Liga ${leagueId}`);
  const json = await res.json();
  const payload = Array.isArray(json) ? json[0] : json;
  if (payload?.error?.length) throw new Error(`API-Fehler für Liga ${leagueId}: ${payload.error[0]}`);
  return payload;
}

/** Tabellenzeile der Liga-API (content.score) in die Snapshot-Form bringen. */
function normalizeStanding(r) {
  return {
    rank: num(r.tabScore),
    teamId: String(r.tabTeamID ?? ''),
    team: (r.tabTeamname ?? '').trim(),
    played: num(r.numPlayedGames),
    won: num(r.numWonGames),
    draw: num(r.numEqualGames),
    lost: num(r.numLostGames),
    goalsFor: num(r.numGoalsShot),
    goalsAgainst: num(r.numGoalsGot),
    diff: num(r.numGoalsShot) - num(r.numGoalsGot),
    ptsPlus: num(r.pointsPlus),
    ptsMinus: num(r.pointsMinus),
  };
}

/** Spiel der Liga-API in die Snapshot-Form (leagues.json) bringen. */
function normalizeLeagueGame(g) {
  const played =
    (g.gHomeGoals ?? '').toString().trim() !== '' && (g.gGuestGoals ?? '').toString().trim() !== '';
  return {
    id: String(g.gID ?? ''),
    no: String(g.gNo ?? ''),
    date: isoDate(g.gDate),
    dateShort: (g.gDate ?? '').trim(),
    weekday: (g.gWDay ?? '').trim(),
    time: (g.gTime ?? '').trim(),
    homeId: String(g.gHomeTeamID ?? ''),
    home: (g.gHomeTeam ?? '').trim(),
    guestId: String(g.gGuestTeamID ?? ''),
    guest: (g.gGuestTeam ?? '').trim(),
    goalsHome: played ? num(g.gHomeGoals) : null,
    goalsGuest: played ? num(g.gGuestGoals) : null,
    htHome: played ? num(g.gHomeGoals_1) : null,
    htGuest: played ? num(g.gGuestGoals_1) : null,
    live: Boolean(g.live),
    gym: (g.gGymnasiumName ?? '').trim(),
    gymStreet: (g.gGymnasiumStreet ?? '').trim(),
    gymTown: (g.gGymnasiumTown ?? '').trim(),
    reportId: String(g.sGID ?? ''),
  };
}

/**
 * Tabelle und Spiele einer Liga aus dem API-Payload in den Snapshot
 * (leagues.json) uebernehmen. Der Client laedt diesen Stand nach Spielende
 * und rechnet damit alle Kennzahlen, Tabellen und Formwerte neu.
 * Rueckgabe: true, wenn sich Tabellen-/Spieldaten gegenueber dem Stand im
 * Snapshot geaendert haben.
 */
function updateSnapshotLeague(snap, leagueId, payload) {
  const score = payload?.content?.score ?? [];
  const games = [
    ...gamesOf(payload?.content?.actualGames),
    ...gamesOf(payload?.content?.futureGames),
  ].map(normalizeLeagueGame);
  const league = snap.leagues?.[leagueId];
  if (!league || (!score.length && !games.length)) return false;
  const standings = score.map(normalizeStanding);
  const changed =
    JSON.stringify(league.standings ?? null) !== JSON.stringify(standings) ||
    JSON.stringify(league.games ?? null) !== JSON.stringify(games);
  league.standings = standings;
  league.games = games.sort(
    (a, b) => (a.date ?? '').localeCompare(b.date ?? '') || (a.time ?? '').localeCompare(b.time ?? '')
  );
  const head = payload?.head ?? {};
  league.updated = (head.actualized ?? '').toString().trim() || league.updated;
  return changed;
}

async function main() {
  const snapshot = JSON.parse(readFileSync(snapshotFile, 'utf8'));
  let previous = null;
  try {
    if (existsSync(outFile)) previous = JSON.parse(readFileSync(outFile, 'utf8'));
  } catch {
    previous = null;
  }

  // 1) Spiele heute je Mannschaft aus dem Snapshot ermitteln (ohne API-Call)
  const pending = [];
  for (const team of TEAMS) {
    const league = snapshot.leagues?.[team.leagueId];
    if (!league?.games?.length) continue;
    const side = jsgSideOf(league.games, team.name);
    if (!side) continue;
    const todayGames = league.games.filter(
      (g) => g.date === today && (g.home === side || g.guest === side)
    );
    if (!todayGames.length) continue;
    pending.push({ team, side, league, snapshotGames: todayGames });
  }

  const games = [];
  let leagueChanged = false;

  if (!pending.length) {
    console.log(`Keine JSG-Spiele heute (${today}) – Live-Ticker bleibt leer.`);
  } else {
    for (const entry of pending) {
      const { team, side, league, snapshotGames } = entry;
      const leagueName = league.shortName ?? league.name ?? team.name;
      process.stdout.write(`Liga ${team.leagueId} (${team.name}): ${snapshotGames.length} Spiel(e) heute ... `);
      try {
        const payload = await fetchLeague(team.leagueId);
        // Tabelle + Ergebnisse dieser Liga in den Snapshot uebernehmen:
        // Nach Spielende erhaelt der Client darueber aktuelle Kennzahlen.
        leagueChanged = updateSnapshotLeague(snapshot, team.leagueId, payload) || leagueChanged;
        const fresh = [...gamesOf(payload?.content?.actualGames), ...gamesOf(payload?.content?.futureGames)]
          .map((g) => normalizeLiveGame(g, { ...team, side }, leagueName))
          .filter((g) => g.date === today && (g.home === side || g.guest === side))
          .map(({ date, ...rest }) => rest);
        if (!fresh.length) {
          // Fallback: Snapshot-Einträge (Termin steht fest, Score unbekannt)
          games.push(...snapshotGames.map((g) => ({
            id: g.id,
            teamKey: team.key,
            teamLabel: team.name,
            league: leagueName,
            home: g.home,
            guest: g.guest,
            isHome: g.home === side,
            time: g.time,
            venue: [g.gym, g.gymTown].filter(Boolean).join(', '),
            goalsHome: null,
            goalsGuest: null,
            htHome: null,
            htGuest: null,
            live: false,
            reportId: g.reportId ?? '0',
          })));
          console.log('heute nicht mehr in der API gefunden – Snapshot-Eintrag übernommen.');
        } else {
          games.push(...fresh);
          console.log(
            fresh.map((g) => `${g.home} ${g.goalsHome ?? '-'}:${g.goalsGuest ?? '-'} ${g.guest}${g.live ? ' (LIVE)' : ''}`).join(' | ')
          );
        }
      } catch (err) {
        console.log(`FEHLER: ${err.message}`);
        // Fallback 1: letzter Live-Stand dieser Mannschaft (falls von heute)
        const prevGames = previous?.day === today ? (previous.games ?? []).filter((g) => g.teamKey === team.key) : [];
        // Fallback 2: Snapshot-Termine
        const fallback =
          prevGames.length > 0
            ? prevGames
            : snapshotGames.map((g) => ({
                id: g.id,
                teamKey: team.key,
                teamLabel: team.name,
                league: leagueName,
                home: g.home,
                guest: g.guest,
                isHome: g.home === side,
                time: g.time,
                venue: [g.gym, g.gymTown].filter(Boolean).join(', '),
                goalsHome: null,
                goalsGuest: null,
                htHome: null,
                htGuest: null,
                live: false,
                reportId: g.reportId ?? '0',
              }));
        games.push(...fallback);
      }
    }
  }

  games.sort((a, b) => (a.time ?? '').localeCompare(b.time ?? '') || a.teamKey.localeCompare(b.teamKey));

  // Ereignis-Zeitstempel pflegen: Anpfiff (live-Uebergang) und zuletzt
  // gemeldete Aenderung (Tor/Halbzeit) gegen den vorherigen Stand. Bestehende
  // Stempel bleiben erhalten, damit ein Seitenreload den Anker behaelt.
  const prevGames = previous?.day === today ? (previous.games ?? []) : [];
  const prevById = new Map(prevGames.map((g) => [g.id, g]));
  const nowMs = Date.now();
  const fingerprint = (g) => JSON.stringify([g.goalsHome, g.goalsGuest, g.htHome, g.htGuest, g.live]);
  for (const g of games) {
    const p = prevById.get(g.id);
    g.liveSince = p?.liveSince ?? null;
    g.lastEventAt = p?.lastEventAt ?? null;
    if (!p) continue;
    if (g.live && !p.live) g.liveSince = nowMs;
    if (fingerprint(p) !== fingerprint(g)) g.lastEventAt = nowMs;
  }

  // 2) Nur schreiben, wenn sich der Stand geändert hat (außer fetchedAt)
  const stateKey = JSON.stringify({ day: today, games });
  const prevState = previous ? JSON.stringify({ day: previous.day, games: previous.games ?? [] }) : null;
  const liveChanged = stateKey !== prevState;

  // 3) Aktualisierte Liga-Daten (Tabelle/Ergebnisse) nach leagues.json
  //    schreiben – getrennt vom Live-Stand, damit auch Tabellenbewegungen
  //    anderer Spiele des Tages an den Client gelangen.
  if (leagueChanged) {
    snapshot.fetchedAt = new Date().toISOString();
    writeFileSync(snapshotFile, JSON.stringify(snapshot) + '\n', 'utf8');
    console.log(`Liga-Daten aktualisiert: ${snapshotFile}`);
  }

  if (!liveChanged) {
    console.log('Keine Änderungen am Live-Stand – Datei bleibt unverändert.');
    return;
  }

  writeFileSync(outFile, JSON.stringify({ day: today, fetchedAt: new Date().toISOString(), games }, null, 2) + '\n', 'utf8');
  console.log(`Geschrieben: ${outFile} (${games.length} Spiel(e))`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
