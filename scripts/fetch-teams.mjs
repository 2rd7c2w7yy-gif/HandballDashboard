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
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFParse } from 'pdf-parse';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const outFile = resolve(root, 'src/data/leagues.json');

const ORG_ID = '216';
const API = 'https://spo.handball4all.de/service/if_g_json.php';

/** Mannschaften von JSG/SG Ilvesheim-Ladenburg (IDs von den Vereinsseiten). */
const JSG_TEAMS = [
  { key: 'wA', slug: 'wa-jugend', name: 'wA-Jugend', gender: 'w', ageGroup: 'A', leagueId: '164856', teamId: '1477371' },
  { key: 'wB', slug: 'wb-jugend', name: 'wB-Jugend', gender: 'w', ageGroup: 'B', leagueId: '164861', teamId: '1477411' },
  { key: 'wC', slug: 'wc-jugend', name: 'wC-Jugend', gender: 'w', ageGroup: 'C', leagueId: '164876', teamId: '1477526' },
  { key: 'mB', slug: 'mb-jugend', name: 'mB-Jugend', gender: 'm', ageGroup: 'B', leagueId: '164786', teamId: '1476766' },
  { key: 'mC', slug: 'mc-jugend', name: 'mC-Jugend', gender: 'm', ageGroup: 'C', leagueId: '164806', teamId: '1476916' },
  { key: 'd1', slug: 'damen-1', name: 'Damen 1', gender: 'w', ageGroup: 'Erwachsene', leagueId: '164756', teamId: '1476361' },
  { key: 'd2', slug: 'damen-2', name: 'Damen 2', gender: 'w', ageGroup: 'Erwachsene', leagueId: '164761', teamId: '1476401' },
  { key: 'h1', slug: 'herren-1', name: 'Herren 1', gender: 'm', ageGroup: 'Erwachsene', leagueId: '164116', teamId: '1473021' },
  { key: 'h2', slug: 'herren-2', name: 'Herren 2', gender: 'm', ageGroup: 'Erwachsene', leagueId: '164131', teamId: '1476291' },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Mannschaftsseite des Stammvereins (SpVgg Ilvesheim): Trainingszeiten + Trainer:innen. */
async function fetchClubPage(slug) {
  try {
    const res = await fetch(`https://www.handball-ilvesheim.de/mannschaften/${slug}/`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (HandballDashboard Datenabgleich)' },
    });
    if (!res.ok) return null;
    const html = await res.text();
    return { training: parseTrainingTimes(html), coaches: parseCoaches(html) };
  } catch {
    return null;
  }
}

import { fetchReportText, parseRoster, aggregateSquad, pickJsgSide, parseTrainingTimes, parseCoaches, authHeaders } from './report-parser.mjs';

async function fetchLeague(leagueId) {
  const url = `${API}?cmd=ps&og=${ORG_ID}&cl=${leagueId}&ca=1`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (HandballDashboard Datenabgleich)',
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
  // --squad-only: Ligen nicht neu laden (z. B. bei Rate-Limit), nur Spielberichte auswerten
  const squadOnly = process.argv.includes('--squad-only');
  let previous = null;
  try {
    if (existsSync(outFile)) previous = JSON.parse(readFileSync(outFile, 'utf8'));
  } catch {
    previous = null;
  }

  const leagues = {};
  const teams = [];

  for (const team of JSG_TEAMS) {
    process.stdout.write(`Liga ${team.leagueId} (${team.name}) ... `);
    const prevLeague = previous?.leagues?.[team.leagueId];
    try {
      const payload = squadOnly ? null : await fetchLeague(team.leagueId);
      let head, gameList, standings;
      if (payload) {
        const content = payload.content ?? {};
        head = payload.head ?? {};
        const rows = content.score ?? [];
        gameList = [...gamesOf(content.actualGames), ...gamesOf(content.futureGames)]
          .map(normalizeGame)
          .sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '') || a.time.localeCompare(b.time));
        standings = rows.map((r) => ({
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
      } else if (prevLeague) {
        // API nicht erreichbar -> gespeicherten Snapshot behalten
        head = { name: prevLeague.name, sname: prevLeague.shortName, headline1: prevLeague.district, headline2: prevLeague.round, actualized: prevLeague.updated };
        gameList = prevLeague.games;
        standings = prevLeague.standings;
        leagues[team.leagueId] = prevLeague;
      } else {
        throw new Error('Liga-API nicht erreichbar und kein Snapshot vorhanden');
      }

      // Spielberichte der eigenen Spiele laden und zur Kaderstatistik aggregieren
      const today = new Date().toISOString().slice(0, 10);
      const jsgSide = pickJsgSide(gameList, team.name);
      const reportGames = gameList.filter(
        (g) => g.reportId !== '0' && g.date && g.date <= today && jsgSide && (g.home === jsgSide || g.guest === jsgSide)
      );
      const rosterEntries = [];
      const gameDiscipline = [];
      for (const g of reportGames) {
        const text = await fetchReportText(g.reportId);
        if (!text) continue;
        const sideLabel = g.home === jsgSide ? 'Heim' : 'Gast';
        const gameRoster = parseRoster(text, sideLabel);
        rosterEntries.push(...gameRoster);
        const isHome = g.home === jsgSide;
        gameDiscipline.push({
          date: g.date,
          opponent: isHome ? g.guest : g.home,
          gf: (isHome ? g.goalsHome : g.goalsGuest) ?? 0,
          ga: (isHome ? g.goalsGuest : g.goalsHome) ?? 0,
          twoMin: gameRoster.reduce((a, r) => a + r.twoMin, 0),
          yellow: gameRoster.reduce((a, r) => a + r.yellow, 0),
          red: gameRoster.reduce((a, r) => a + r.red, 0),
        });
        await sleep(150);
      }
      gameDiscipline.sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
      let squad = aggregateSquad(rosterEntries);
      // Datenintegrität: Bleibt der Kader leer (z. B. weil Spielberichte
      // gerade nicht abrufbar sind), wird der zuletzt gültige Kader behalten,
      // statt einen leeren Kader in den Snapshot zu schreiben.
      const prevSquad = previous?.teams?.find((t) => t.key === team.key)?.squad ?? [];
      if (squad.length === 0 && prevSquad.length > 0) {
        console.warn(`  Hinweis ${team.key}: Kader blieb leer – Spielerstatistiken vom letzten Stand übernommen.`);
        squad = prevSquad;
      }
      const squadGoals = squad.reduce((a, p) => a + p.goals, 0);

      // Trainingszeiten und Trainer:innen der Mannschaft von der Vereinsseite holen
      const prevTeam = previous?.teams?.find((t) => t.key === team.key);
      const club = await fetchClubPage(team.slug);
      if (!club && (prevTeam?.training?.length || prevTeam?.coaches?.length)) {
        console.warn(`  Hinweis ${team.key}: Vereinsseite nicht erreichbar – Trainingszeiten/Trainer vom letzten Stand übernommen.`);
      }
      const training = club?.training ?? prevTeam?.training ?? [];
      const coaches = club?.coaches ?? prevTeam?.coaches ?? [];

      teams.push({
        ...team,
        leagueName: (head.name ?? '').trim() || null,
        district: (head.headline1 ?? '').trim() || null,
        hasTable: standings.length > 0,
        squad,
        reportCount: reportGames.length,
        squadGoalSum: squadGoals,
        training,
        coaches,
        gameDiscipline,
      });

      console.log(
        `${standings.length} Teams, ${gameList.length} Spiele, ${reportGames.length} Berichte -> ${squad.length} Spielerinnen (Tore gesamt ${squadGoals})`
      );
    } catch (err) {
      console.log(`FEHLER: ${err.message} (behalte ggf. gespeicherten Stand)`);
      const prevLeague = previous?.leagues?.[team.leagueId];
      if (prevLeague) {
        leagues[team.leagueId] = prevLeague;
        teams.push({
          ...team,
          leagueName: prevLeague.name,
          district: prevLeague.district,
          hasTable: prevLeague.standings.length > 0,
          squad: previous?.teams?.find((t) => t.key === team.key)?.squad ?? [],
          reportCount: previous?.teams?.find((t) => t.key === team.key)?.reportCount ?? 0,
          squadGoalSum: previous?.teams?.find((t) => t.key === team.key)?.squadGoalSum ?? 0,
          training: previous?.teams?.find((t) => t.key === team.key)?.training ?? [],
          coaches: previous?.teams?.find((t) => t.key === team.key)?.coaches ?? [],
          gameDiscipline: previous?.teams?.find((t) => t.key === team.key)?.gameDiscipline ?? [],
        });
      } else {
        leagues[team.leagueId] = { id: team.leagueId, name: null, shortName: null, district: null, round: null, updated: null, standings: [], games: [], error: String(err.message ?? err) };
        teams.push({ ...team, leagueName: null, district: null, hasTable: false, squad: [], reportCount: 0, squadGoalSum: 0, training: [], coaches: [], gameDiscipline: [] });
      }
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
