/**
 * Holt Tabelle und alle Saisonspiele aller JSG-Mannschaften von handball4all
 * (öffentliche JSON-Schnittstelle, kein Key nötig) und schreibt sie nach
 * src/data/leagues.json.
 *
 * Aufruf: npm run fetch:data
 *
 * Quelle: https://spo.handball4all.de/service/if_g_json.php?cmd=ps&og=<ogId>&cl=<lId>&ca=1
 *   cmd=ps  -> Liga-Portal (Tabelle + Spiele)
 *   og=216  -> Handballverband Baden-Württemberg
 *   cl      -> Liga-ID
 *   ca=1    -> komplette Saison statt nur der aktuellen Woche
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const outFile = resolve(root, 'src/data/leagues.json');

const ORG_ID = '216';
const API = 'https://spo.handball4all.de/service/if_g_json.php';

/** Mannschaften der JSG Ilvesheim/Ladenburg (IDs von den Vereinsseiten). */
const JSG_TEAMS = [
  { key: 'wA', name: 'wA-Jugend', gender: 'w', ageGroup: 'A', leagueId: '164856', teamId: '1477371' },
  { key: 'wB', name: 'wB-Jugend', gender: 'w', ageGroup: 'B', leagueId: '164861', teamId: '1477411' },
  { key: 'wC', name: 'wC-Jugend', gender: 'w', ageGroup: 'C', leagueId: '164876', teamId: '1477526' },
  { key: 'wD', name: 'wD-Jugend', gender: 'w', ageGroup: 'D', leagueId: '164891', teamId: '1477696' },
  { key: 'mB', name: 'mB-Jugend', gender: 'm', ageGroup: 'B', leagueId: '164786', teamId: '1476766' },
  { key: 'mC', name: 'mC-Jugend', gender: 'm', ageGroup: 'C', leagueId: '164806', teamId: '1476916' },
  { key: 'mD1', name: 'mD-Jugend', gender: 'm', ageGroup: 'D', leagueId: '164831', teamId: '1477176' },
  { key: 'mD2', name: 'mD-Jugend 2', gender: 'm', ageGroup: 'D', leagueId: '164841', teamId: '1477241' },
  { key: 'wE1', name: 'wE-Jugend', gender: 'w', ageGroup: 'E', leagueId: '165701', teamId: '1485326' },
  { key: 'wE2', name: 'wE-Jugend 2', gender: 'w', ageGroup: 'E', leagueId: '165741', teamId: '1485456' },
  { key: 'mE1', name: 'mE-Jugend', gender: 'm', ageGroup: 'E', leagueId: '165586', teamId: '1484491' },
  { key: 'mE2', name: 'mE-Jugend 2', gender: 'm', ageGroup: 'E', leagueId: '165621', teamId: '1484761' },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchLeague(leagueId) {
  const url = `${API}?cmd=ps&og=${ORG_ID}&cl=${leagueId}&ca=1`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (HandballDashboard Datenabgleich)',
      Referer: 'https://www.handball4all.de/',
      Accept: 'application/json',
    },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} für Liga ${leagueId}`);
  const json = await res.json();
  const payload = Array.isArray(json) ? json[0] : json;
  if (payload?.error?.length) throw new Error(`API-Fehler für Liga ${leagueId}: ${payload.error[0]}`);
  return payload;
}

const gamesOf = (part) => {
  if (!part) return [];
  if (Array.isArray(part)) return part.flatMap((p) => p?.games ?? []);
  return part.games ?? [];
};

const num = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

const isoDate = (raw) => {
  // "20.09.26" -> "2026-09-20"
  const m = /^(\d{2})\.(\d{2})\.(\d{2})$/.exec((raw ?? '').trim());
  if (!m) return null;
  return `20${m[3]}-${m[2]}-${m[1]}`;
};

function normalizeGame(g) {
  const played = g.gHomeGoals !== '' && g.gHomeGoals !== null && g.gGuestGoals !== '';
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

async function main() {
  const leagues = {};
  const teams = [];

  for (const team of JSG_TEAMS) {
    process.stdout.write(`Liga ${team.leagueId} (${team.name}) ... `);
    try {
      const payload = await fetchLeague(team.leagueId);
      const content = payload.content ?? {};
      const head = payload.head ?? {};
      const rows = content.score ?? [];
      const gameList = [...gamesOf(content.actualGames), ...gamesOf(content.futureGames)]
        .map(normalizeGame)
        .sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '') || a.time.localeCompare(b.time));

      const standings = rows.map((r) => ({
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
      }));

      leagues[team.leagueId] = {
        id: team.leagueId,
        name: (head.name ?? '').trim() || null,
        shortName: (head.sname ?? '').trim() || null,
        district: (head.headline1 ?? '').trim() || null,
        round: (head.headline2 ?? '').trim() || null,
        updated: (head.actualized ?? '').trim() || null,
        standings,
        games: gameList,
      };

      teams.push({
        ...team,
        leagueName: (head.name ?? '').trim() || null,
        district: (head.headline1 ?? '').trim() || null,
        hasTable: standings.length > 0,
      });

      console.log(`${standings.length} Teams, ${gameList.length} Spiele`);
    } catch (err) {
      console.log(`FEHLER: ${err.message}`);
      leagues[team.leagueId] = {
        id: team.leagueId,
        name: null,
        shortName: null,
        district: null,
        round: null,
        updated: null,
        standings: [],
        games: [],
        error: String(err.message ?? err),
      };
      teams.push({ ...team, leagueName: null, district: null, hasTable: false });
    }
    await sleep(400);
  }

  mkdirSync(dirname(outFile), { recursive: true });
  writeFileSync(
    outFile,
    JSON.stringify({
      source: 'handball4all (spo.handball4all.de), Verband Baden-Württemberg (og=216)',
      fetchedAt: new Date().toISOString(),
      teams,
      leagues,
    }) + '\n',
    'utf8'
  );
  console.log(`\nGeschrieben: ${outFile}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
