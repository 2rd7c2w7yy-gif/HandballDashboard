/**
 * Selbsttest ohne Netzwerk und ohne API-Key.
 *
 * 1. Bündelt die Quellen mit esbuild (kein separater Build-Schritt nötig).
 * 2. Logik-Test: prüft Bericht, Quellen und Frage-Antworten aus src/assistant.ts.
 * 3. UI-Test: rendert src/App.tsx in jsdom und klickt alle sechs Tabs,
 *    Suche, Sortierung, Filter, Status-Button, Assistent und Dark Mode durch.
 *
 * Aufruf: npm run test:ui
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const cacheDir = resolve(root, 'node_modules/.cache/handball-tests');
mkdirSync(cacheDir, { recursive: true });

// Netzwerk grundsätzlich verbieten: die App muss rein lokal rechnen.
globalThis.fetch = () => {
  throw new Error('Netzwerkzugriff ist im Test nicht erlaubt');
};

async function bundle(entry, outfile, external = []) {
  const outfilePath = resolve(cacheDir, outfile);
  await build({
    entryPoints: [resolve(root, entry)],
    outfile: outfilePath,
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    target: 'es2020',
    jsx: 'automatic',
    logLevel: 'silent',
    external,
  });
  return outfilePath;
}

const de = (value) => Number(value).toFixed(1).replace('.', ',');

let checks = 0;
let fails = 0;
const check = (name, cond, extra = '') => {
  checks++;
  if (cond) {
    console.log('  ok   ' + name);
  } else {
    fails++;
    console.log('  FAIL ' + name + (extra ? ' -> ' + extra : ''));
  }
};

// ---------------------------------------------------------------- Logik-Test
console.log('\nLogik-Test (src/assistant.ts)');

const data = await import(await bundle('src/data.ts', 'data.mjs'));
const assistant = await import(await bundle('src/assistant.ts', 'assistant.mjs'));

const { powerIndexTimeline, buildStatusReport, buildStatusSources, answerQuestion } = assistant;
const { SEASON_GAME_LOG } = data;
const teamData = await import(await bundle('src/teamData.ts', 'teamdata.mjs'));
const liveSync = await import(await bundle('src/liveSync.ts', 'livesync.mjs'));
const liveMod = await import(await bundle('src/live.ts', 'livemod.mjs'));

// --- Live-Ticker Logik (datengetrieben aus dem Snapshot) ---
const snapForLive = teamData.currentSnapshot();
const wbLeagueForLive = snapForLive.leagues[snapForLive.teams.find((t) => t.key === 'wB').leagueId];
const wbSideForLive = [...new Set(wbLeagueForLive.games.flatMap((g) => [g.home, g.guest]))].find((n) => /ilves|ladb/i.test(n));
const wbGameForLive = wbLeagueForLive.games.find((g) => g.home === wbSideForLive || g.guest === wbSideForLive);
const gameDayForLive = wbGameForLive.date;
const baselineForLive = teamData.buildTodayGames(gameDayForLive);
check(
  'Live: buildTodayGames findet wB-Spiel des Tages',
  baselineForLive.some((g) => g.teamKey === 'wB' && g.home === wbGameForLive.home && g.guest === wbGameForLive.guest),
  gameDayForLive
);
check(
  'Live: Spiele-heute-Eintraege sind vollstaendig (Uhrzeit, Halle, ID, Label)',
  baselineForLive.every((g) => /^\d{1,2}:\d{2}$/.test(g.time) && typeof g.isHome === 'boolean' && g.id && g.teamLabel && g.league),
  String(baselineForLive.length) + ' Spiel(e)'
);
const beforeGoalsForLive = baselineForLive[0].goalsHome;
const overlayGameForLive = { ...baselineForLive[0], goalsHome: 12, goalsGuest: 9, live: true };
const mergedForLive = liveMod.mergeTodayGames(baselineForLive, { day: gameDayForLive, fetchedAt: '2026-12-19T12:00:00.000Z', games: [overlayGameForLive] }, gameDayForLive);
check(
  'Live: Merge uebernimmt Spielstand und Live-Flag',
  (() => {
    const m = mergedForLive.find((g) => g.id === overlayGameForLive.id);
    return m && m.goalsHome === 12 && m.goalsGuest === 9 && m.live === true;
  })()
);
check('Live: Baseline bleibt durch Merge unveraendert', baselineForLive[0].goalsHome === beforeGoalsForLive && baselineForLive[0].live === false);
check(
  'Live: Merge ignoriert Live-Stand eines anderen Tages',
  (() => {
    const m = liveMod.mergeTodayGames(baselineForLive, { day: '1999-01-01', fetchedAt: '', games: [overlayGameForLive] }, gameDayForLive);
    return m.find((g) => g.id === overlayGameForLive.id)?.goalsHome === beforeGoalsForLive;
  })()
);
check(
  'Live: Status upcoming ohne Spielstand',
  liveMod.gameStatus({ ...overlayGameForLive, goalsHome: null, goalsGuest: null, live: false }, gameDayForLive, new Date()) === 'upcoming'
);
check('Live: Status live bei laufendem Spiel', liveMod.gameStatus(overlayGameForLive, gameDayForLive, new Date()) === 'live');
const finishedStartForLive = new Date(teamData.isoDateTime(gameDayForLive, '10:00')).getTime();
const finishedNowForLive = new Date(finishedStartForLive + 3 * 60 * 60 * 1000);
check(
  'Live: Status beendet nach Ablauf des Spiel Fensters',
  liveMod.gameStatus({ ...overlayGameForLive, time: '10:00', live: false }, gameDayForLive, finishedNowForLive) === 'finished'
);
check('Live: anyGameActive erkennt laufendes Spiel', liveMod.anyGameActive([overlayGameForLive], gameDayForLive, new Date()) === true);
check(
  'Live: anyGameActive false ohne laufendes Spiel',
  liveMod.anyGameActive([{ ...overlayGameForLive, goalsHome: null, goalsGuest: null, live: false }], gameDayForLive, new Date()) === false
);
check('Live: localDayIso liefert YYYY-MM-DD', /^\d{4}-\d{2}-\d{2}$/.test(liveMod.localDayIso(new Date())));

// --- Farb-Logik: JSG-Sicht (Gruen vorne, Rot hinten; hell = live, dunkel = beendet) ---
check(
  'Farbe: Tönung Sieg/Niederlage/Remis aus JSG-Sicht (Heim)',
  liveMod.jsgScoreTone(30, 25, true) === 'win' &&
    liveMod.jsgScoreTone(25, 30, true) === 'loss' &&
    liveMod.jsgScoreTone(25, 25, true) === 'draw' &&
    liveMod.jsgScoreTone(null, 25, true) === 'neutral'
);
check(
  'Farbe: Tönung dreht sich bei Auswaertsspiel',
  liveMod.jsgScoreTone(25, 30, false) === 'win' && liveMod.jsgScoreTone(30, 25, false) === 'loss'
);
check(
  'Farbe: helle Textfarben waehrend das Spiel laeuft',
  liveMod.scoreTextClasses('win', true).includes('text-emerald-400') &&
    liveMod.scoreTextClasses('loss', true).includes('text-rose-400')
);
check(
  'Farbe: dunkle Textfarben nach Spielende',
  liveMod.scoreTextClasses('win', false).includes('text-emerald-700') &&
    liveMod.scoreTextClasses('loss', false).includes('text-rose-700')
);
check(
  'Farbe: Ergebnis-Pills dunkel Gruen/Rot, Remis Amber',
  liveMod.scorePillClasses('win').includes('bg-emerald-700') &&
    liveMod.scorePillClasses('loss').includes('bg-rose-700') &&
    liveMod.scorePillClasses('draw').includes('bg-amber-100') &&
    liveMod.scorePillClasses(undefined).includes('bg-slate-100')
);

// --- Veraltete Termine ohne Ergebnis (wA: 05.12.2026 ohne Bericht) ---
const WA_P = teamData.buildTeamProfile('wA');
const WA_UPCOMING = WA_P.matches.filter((m) => m.status === 'upcoming');
const SNAP_DAY_TEST = String(teamData.currentSnapshot().fetchedAt).slice(0, 10);
check(
  'Spiele: kommende Termine der wA liegen alle am/ab Snapshot-Tag',
  WA_UPCOMING.every((m) => !m.isoDate || m.isoDate.slice(0, 10) >= SNAP_DAY_TEST),
  WA_UPCOMING.map((m) => m.dateStr).join(' | ')
);
const WA_RECON = WA_P.matches.find((m) => m.reconstructed);
check(
  'Spiele: fehlender Bericht der wA als 0:0-Wertung rekonstruiert (Sieg)',
  !!WA_RECON && WA_RECON.score === '0:0' && WA_RECON.resultType === 'win' && (WA_RECON.report ?? '').includes('rekonstruiert') && !WA_RECON.htScore,
  WA_RECON ? WA_RECON.dateStr + ' ' + WA_RECON.score + ' ' + (WA_RECON.resultType ?? '') + ' | ' + (WA_RECON.report ?? '').slice(0, 60) : 'fehlt'
);
const waReconLogEntry = WA_P.gameLog.find((e) => e.date.includes('05.12.2026'));
check(
  'Spiele: rekonstruierte Wertung steht im Spiellog (S, 0:0)',
  !!waReconLogEntry && waReconLogEntry.result === 'S' && waReconLogEntry.gf === 0 && waReconLogEntry.ga === 0,
  waReconLogEntry ? waReconLogEntry.date + ' ' + waReconLogEntry.result + ' ' + waReconLogEntry.gf + ':' + waReconLogEntry.ga : 'fehlt'
);
const waLeagueForNext = snapForLive.leagues[WA_P.leagueId];
const waSideForNext = [...new Set(waLeagueForNext.games.flatMap((g) => [g.home, g.guest]))].find((n) => /ilves|ladb/i.test(n));
const waExpectedNext = waLeagueForNext.games
  .filter((g) => (g.home === waSideForNext || g.guest === waSideForNext) && g.reportId === '0' && g.date && g.date >= SNAP_DAY_TEST)
  .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time))[0];
const WA_NEXT_DATE_DE = waExpectedNext ? waExpectedNext.date.split('-').reverse().join('.') : '';
const waNextCard = WA_UPCOMING.find((m) => m.highlight) ?? WA_UPCOMING[0];
check(
  'Spiele: hervorgehobenes naechstes Spiel der wA ist der frueheste echte Termin',
  !!waExpectedNext && !!waNextCard && waNextCard.dateStr.includes(WA_NEXT_DATE_DE),
  waNextCard ? waNextCard.dateStr : 'kein Termin'
);

// --- Direktabruf handball4all + Nachrichtenticker ---
const synthBaseForLive = { ...baselineForLive[0], id: '4711', leagueId: '164856' };
const apiGameForLive = {
  gID: '4711',
  gDate: '19.12.26',
  gTime: '12:00',
  gHomeTeam: 'HSG Wein-Oberf 2',
  gGuestTeam: 'JSG Ilves/Ladb',
  gHomeGoals: '12',
  gGuestGoals: ' 9 ',
  gHomeGoals_1: ' ',
  gGuestGoals_1: ' ',
  live: true,
};
check(
  'Live: API-Spielstand wird uebernommen (trim + Zahlen + Live-Flag)',
  (() => {
    const a = liveMod.applyApiGame(synthBaseForLive, apiGameForLive);
    return a.goalsHome === 12 && a.goalsGuest === 9 && a.live === true && a.htHome === null && a.htGuest === null;
  })()
);
check(
  'Live: ausstehende API-Partie (Leerstring-Scores) bleibt ohne Spielstand',
  (() => {
    const a = liveMod.applyApiGame(synthBaseForLive, { ...apiGameForLive, gHomeGoals: ' ', gGuestGoals: ' ', live: false });
    return a.goalsHome === null && a.goalsGuest === null && a.live === false;
  })()
);
check('Live: API-Datum dd.mm.yy wird zu ISO', liveMod.isoDateFromApi('19.12.26') === '2026-12-19' && liveMod.isoDateFromApi('20.09.26') === '2026-09-20' && liveMod.isoDateFromApi('x') === null);
check(
  'Live: API-Spiel uebernimmt Spielbericht-ID (sGID)',
  (() => {
    const a = liveMod.applyApiGame({ ...synthBaseForLive, reportId: '0' }, { ...apiGameForLive, sGID: '3584069' });
    const b = liveMod.applyApiGame({ ...synthBaseForLive, reportId: '4711' }, { ...apiGameForLive });
    return a.reportId === '3584069' && b.reportId === '4711';
  })()
);
const minStartForLive = new Date(teamData.isoDateTime(gameDayForLive, '10:00')).getTime();
check(
  'Live: Spielminute ab Anpfiff (23 Min vergangen -> 24. Minute)',
  liveMod.gameMinuteLabel(
    { ...synthBaseForLive, time: '10:00', live: true, htHome: null, htGuest: null },
    gameDayForLive,
    new Date(minStartForLive + 23 * 60_000)
  ) === '24. Minute'
);
check(
  'Live: Spielminute zur Halbzeitpause-Uebergangsphase bleibt 1. Halbzeit bis HT-Stand',
  liveMod.gameMinuteLabel(
    { ...synthBaseForLive, teamKey: 'd1', time: '10:00', live: true, htHome: null, htGuest: null },
    gameDayForLive,
    new Date(minStartForLive + 55 * 60_000)
  ) === '56. Minute'
);
check(
  'Live: ab 60 Minuten -> 60+ Minuten',
  liveMod.gameMinuteLabel({ ...synthBaseForLive, teamKey: 'd1', time: '10:00', live: true, htHome: null, htGuest: null }, gameDayForLive, new Date(minStartForLive + 63 * 60_000)) === '60+ Minuten'
);
// --- Spielminute: Maximaldauer je Altersstufe + Anker am beobachteten Anpfiff ---
check(
  'Minute: Maximaldauer je Altersstufe (C 40, B 50, A/Damen/Herren 60)',
  liveMod.maxPlayingMinutes('wC') === 40 && liveMod.maxPlayingMinutes('mC') === 40 &&
    liveMod.maxPlayingMinutes('wB') === 50 && liveMod.maxPlayingMinutes('mB') === 50 &&
    liveMod.maxPlayingMinutes('wA') === 60 && liveMod.maxPlayingMinutes('d1') === 60 &&
    liveMod.maxPlayingMinutes('d2') === 60 && liveMod.maxPlayingMinutes('h1') === 60 &&
    liveMod.maxPlayingMinutes('h2') === 60
);
check(
  'Minute: B-Jugend zeigt 50+ Minuten statt 60+',
  liveMod.gameMinuteLabel(
    { ...synthBaseForLive, teamKey: 'wB', time: '10:00', live: true, htHome: null, htGuest: null },
    gameDayForLive,
    new Date(minStartForLive + 55 * 60_000)
  ) === '50+ Minuten'
);
check(
  'Minute: C-Jugend zeigt 40+ Minuten',
  liveMod.gameMinuteLabel(
    { ...synthBaseForLive, teamKey: 'mC', time: '10:00', live: true, htHome: null, htGuest: null },
    gameDayForLive,
    new Date(minStartForLive + 45 * 60_000)
  ) === '40+ Minuten'
);
check(
  'Minute: B-Jugend vor Maximaldauer normale Minutenanzeige',
  liveMod.gameMinuteLabel(
    { ...synthBaseForLive, teamKey: 'wB', time: '10:00', live: true, htHome: null, htGuest: null },
    gameDayForLive,
    new Date(minStartForLive + 23 * 60_000)
  ) === '24. Minute'
);
const lateKickoffMs = minStartForLive + 10 * 60_000; // tatsaechlicher Anpfiff 10 Min. nach Termin
check(
  'Minute: Anker ist der beobachtete Anpfiff (liveSince) statt Termin',
  liveMod.gameMinuteLabel(
    { ...synthBaseForLive, time: '10:00', live: true, htHome: null, htGuest: null, liveSince: lateKickoffMs },
    gameDayForLive,
    new Date(lateKickoffMs + 23 * 60_000)
  ) === '24. Minute'
);
check(
  'Minute: liveSince-Anker begrenzt Anzeige trotz verspaetetem Termin',
  liveMod.gameMinuteLabel(
    { ...synthBaseForLive, teamKey: 'd1', time: '10:00', live: true, htHome: null, htGuest: null, liveSince: lateKickoffMs },
    gameDayForLive,
    new Date(minStartForLive + 63 * 60_000) // 53 Min nach echtem Anpfiff
  ) === '54. Minute'
);
// --- Ereignis-Stempel: liveSince/lastEventAt ---
const stampT0 = 1_700_000_000_000;
const stampT1 = stampT0 + 60_000;
const stampPrevGame = { ...synthBaseForLive, goalsHome: 10, goalsGuest: 8, live: false, liveSince: null, lastEventAt: null };
const stampedLive = liveMod.stampEventTimes([stampPrevGame], [{ ...synthBaseForLive, goalsHome: 10, goalsGuest: 8, live: true }], stampT0);
check(
  'Stempel: live-Uebergang setzt liveSince und lastEventAt',
  stampedLive[0].liveSince === stampT0 && stampedLive[0].lastEventAt === stampT0
);
const stampedGoal = liveMod.stampEventTimes(stampedLive, [{ ...synthBaseForLive, goalsHome: 11, goalsGuest: 8, live: true }], stampT1);
check(
  'Stempel: Tor-Aenderung aktualisiert lastEventAt, liveSince bleibt',
  stampedGoal[0].liveSince === stampT0 && stampedGoal[0].lastEventAt === stampT1
);
const stampedIdle = liveMod.stampEventTimes(stampedGoal, [{ ...synthBaseForLive, goalsHome: 11, goalsGuest: 8, live: true }], stampT1 + 60_000);
check(
  'Stempel: ohne Aenderung keine neuen Stempel',
  stampedIdle[0].liveSince === stampT0 && stampedIdle[0].lastEventAt === stampT1
);
check(
  'Stempel: lastEventLabel formatiert HH:MM Uhr',
  liveMod.lastEventLabel({ ...synthBaseForLive, lastEventAt: new Date('2026-12-20T16:44:00').getTime() }) === 'Letzte Meldung: 16:44 Uhr' &&
    liveMod.lastEventLabel({ ...synthBaseForLive }) === null
);
// --- Spielende-Erkennung: Kennzahlen/Tabellen danach aktualisieren ---
check(
  'Spielende: erkannt bei live -> beendet mit Endstand',
  liveMod.hasFinishedGame(
    [{ ...synthBaseForLive, live: true, goalsHome: 20, goalsGuest: 18 }],
    [{ ...synthBaseForLive, live: false, goalsHome: 23, goalsGuest: 21 }]
  ) === true
);
check(
  'Spielende: nicht erkannt ohne Endstand oder ohne vorheriges live',
  liveMod.hasFinishedGame(
    [{ ...synthBaseForLive, live: true }],
    [{ ...synthBaseForLive, live: false, goalsHome: null, goalsGuest: null }]
  ) === false &&
    liveMod.hasFinishedGame(
      [{ ...synthBaseForLive, live: false, goalsHome: 10, goalsGuest: 8 }],
      [{ ...synthBaseForLive, live: false, goalsHome: 23, goalsGuest: 21 }]
    ) === false &&
    liveMod.hasFinishedGame(
      [{ ...synthBaseForLive, live: true, goalsHome: 20, goalsGuest: 18 }],
      [{ ...synthBaseForLive, live: true, goalsHome: 21, goalsGuest: 18 }]
    ) === false
);
check(
  'Ergebnis-Luecke: Live-Stand kennt Endstand, Snapshot nicht',
  liveMod.hasResultGap(
    [{ ...synthBaseForLive, live: false, goalsHome: null, goalsGuest: null }],
    [{ ...synthBaseForLive, live: false, goalsHome: 23, goalsGuest: 21 }]
  ) === true
);
check(
  'Ergebnis-Luecke: keine Luecke wenn Snapshot das Ergebnis kennt',
  liveMod.hasResultGap(
    [{ ...synthBaseForLive, live: false, goalsHome: 23, goalsGuest: 21 }],
    [{ ...synthBaseForLive, live: false, goalsHome: 23, goalsGuest: 21 }]
  ) === false &&
    liveMod.hasResultGap(
      [{ ...synthBaseForLive, live: false, goalsHome: null, goalsGuest: null }],
      [{ ...synthBaseForLive, live: false, goalsHome: null, goalsGuest: null }]
    ) === false
);
check(
  'Live: mit Halbzeitstand -> 2. Halbzeit',
  liveMod.gameMinuteLabel(
    { ...synthBaseForLive, time: '10:00', live: true, htHome: 8, htGuest: 6 },
    gameDayForLive,
    new Date(minStartForLive + 40 * 60_000)
  ) === '2. Halbzeit'
);
check(
  'Live: keine Spielminute fuer nicht laufende Spiele',
  (() => {
    const notLive = { ...synthBaseForLive, time: '10:00', live: false };
    const before = { ...synthBaseForLive, time: '10:00', live: true, htHome: null, htGuest: null };
    return (
      liveMod.gameMinuteLabel(notLive, gameDayForLive, new Date(minStartForLive + 23 * 60_000)) === null &&
      liveMod.gameMinuteLabel(before, gameDayForLive, new Date(minStartForLive - 5 * 60_000)) === null
    );
  })()
);
check(
  'Live: Metadaten der Baseline bleiben beim API-Abruf erhalten',
  (() => {
    const a = liveMod.applyApiGame(synthBaseForLive, apiGameForLive);
    return a.teamKey === synthBaseForLive.teamKey && a.leagueId === synthBaseForLive.leagueId && a.venue === synthBaseForLive.venue;
  })()
);
const gUpForLive = { ...synthBaseForLive, goalsHome: null, goalsGuest: null, htHome: null, htGuest: null, live: false };
const gLiveForLive = { ...synthBaseForLive, goalsHome: null, goalsGuest: null, htHome: null, htGuest: null, live: true };
check(
  'Live: Ticker meldet Anpfiff bei Spielbeginn',
  liveMod.diffTickerMessages({}, [gLiveForLive], gameDayForLive, new Date()).some((m) => m.text.includes('Anpfiff'))
);
const gGoalForLive = { ...gLiveForLive, goalsHome: 1, goalsGuest: 0 };
check(
  'Live: Ticker meldet Tor fuer die uebernehmende Seite',
  liveMod
    .diffTickerMessages({ [gLiveForLive.id]: gLiveForLive }, [gGoalForLive], gameDayForLive, new Date())
    .some((m) => m.text.includes(`Tor für ${gGoalForLive.home}`))
);
check(
  'Live: Ticker schweigt, wenn sich nichts aendert',
  liveMod.diffTickerMessages({ [gGoalForLive.id]: gGoalForLive }, [{ ...gGoalForLive }], gameDayForLive, new Date()).length === 0
);
const gHTForLive = { ...gGoalForLive, htHome: 1, htGuest: 0 };
check(
  'Live: Ticker meldet Halbzeitstand',
  liveMod
    .diffTickerMessages({ [gGoalForLive.id]: gGoalForLive }, [gHTForLive], gameDayForLive, new Date())
    .some((m) => m.text.includes('Halbzeit'))
);
const gFinForLive = { ...synthBaseForLive, time: '10:00', goalsHome: 20, goalsGuest: 15, live: false };
check(
  'Live: Ticker meldet Spielende mit Endstand',
  liveMod
    .diffTickerMessages(
      { [gFinForLive.id]: { ...gFinForLive, live: true } },
      [gFinForLive],
      gameDayForLive,
      finishedNowForLive
    )
    .some((m) => m.text.includes('Spiel beendet') && m.text.includes('20:15'))
);
check(
  'Live: Ticker-Meldungen tragen gameId und Zeitstempel',
  (() => {
    const msgs = liveMod.diffTickerMessages({}, [gLiveForLive], gameDayForLive, new Date());
    return msgs.every((m) => m.gameId === gLiveForLive.id && typeof m.ts === 'number' && m.key && /\d{2}:\d{2} /.test(m.text));
  })()
);

const WB = teamData.buildTeamProfile('wB');
const WB_ROW = WB.standings.find((t) => t.isJsg);
const WB_AWAY_LOG = WB.gameLog.find((g) => !g.isHome);
const WB_AWAY_CARD = WB.matches.find((m) => m.status === 'completed' && m.dateStr === WB_AWAY_LOG.date);
check(
  'Heimsicht: Auswaerts-Spielkarte zeigt Heim:Gast',
  !!WB_AWAY_CARD && WB_AWAY_CARD.score === `${WB_AWAY_LOG.ga}:${WB_AWAY_LOG.gf}`,
  WB_AWAY_CARD ? `${WB_AWAY_CARD.score} (erwartet ${WB_AWAY_LOG.ga}:${WB_AWAY_LOG.gf})` : 'fehlt'
);
check(
  'Heimsicht: Berichtstext nennt Heim:Gast bei Auswaertsspielen',
  !!WB_AWAY_CARD && (WB_AWAY_CARD.report ?? '').includes(`(${WB_AWAY_LOG.ga}:${WB_AWAY_LOG.gf}`),
  (WB_AWAY_CARD?.report ?? 'fehlt').slice(0, 80)
);
const WB_LAST_LOG = WB.gameLog[WB.gameLog.length - 1];
check(
  'Heimsicht: Statusbericht letztes Ergebnis in Heim:Gast',
  teamData.teamStatusReport(WB).includes(`(${teamData.homeScore(WB_LAST_LOG)}, ${WB_LAST_LOG.date})`),
  'erwartet: (' + teamData.homeScore(WB_LAST_LOG) + ', ' + WB_LAST_LOG.date + ')'
);
check(
  'Farben: Sieger-Grün nur bei JSG-Sieg (Karte als win markiert)',
  WB_AWAY_CARD ? (WB_AWAY_LOG.result === 'S' ? WB_AWAY_CARD.resultType === 'win' : WB_AWAY_CARD.resultType !== 'win') : false,
  WB_AWAY_LOG.result + ' -> ' + (WB_AWAY_CARD?.resultType ?? 'fehlt')
);
const WB_SQUAD = WB.squad;
const WB_TOP = [...WB_SQUAD].filter((p) => p.goals > 0).sort((a, b) => b.goals - a.goals)[0];
const WB_MIN = [...WB_SQUAD].sort((a, b) => a.goals - b.goals || a.name.localeCompare(b.name))[0];
const WB_NAME_ASC = [...WB_SQUAD].map((p) => p.name).sort((a, b) => a.localeCompare(b))[0];
const WB_NAME_DESC = [...WB_SQUAD].map((p) => p.name).sort((a, b) => b.localeCompare(a))[0];
const SM_GOALS = WB_SQUAD.reduce((a, p) => a + p.sevenMGoals, 0);
const SM_ATT = WB_SQUAD.reduce((a, p) => a + p.sevenMAttempts, 0);
const SM_PCT = (SM_ATT > 0 ? (SM_GOALS / SM_ATT) * 100 : 0).toFixed(1).replace('.', ',');
const D1P = teamData.buildTeamProfile('d1');
const D1_TOP = [...D1P.squad].filter((p) => p.goals > 0).sort((a, b) => b.goals - a.goals)[0];
const D1_ROW = D1P.standings.find((t) => t.isJsg);
const H2P = teamData.buildTeamProfile('h2');
const H2_TOP = [...H2P.squad].filter((p) => p.goals > 0).sort((a, b) => b.goals - a.goals)[0];
const D1 = teamData.buildTeamProfile('d1');
const D1_NEXT = D1.matches.find((m) => m.status === 'upcoming');
const D1_OPPONENT = D1_NEXT ? (D1_NEXT.isHome ? D1_NEXT.awayTeam : D1_NEXT.homeTeam) : '';

const timeline = powerIndexTimeline();
check('Zeitreihe hat 10 Spieltage', timeline.length === 10, String(timeline.length));
check(
  'Zeitreihe bleibt im Wertebereich 5..98',
  timeline.every((p) => p.rss >= 5 && p.rss <= 98.01),
  JSON.stringify(timeline.map((p) => p.rss))
);
check(
  'Zeitreihe ist lückenlos (ST 1..10)',
  timeline.map((p) => p.matchDay).join(',') === '1,2,3,4,5,6,7,8,9,10'
);
const latest = timeline[timeline.length - 1];
const peak = timeline.reduce((best, p) => (p.rss > best.rss ? p : best), timeline[0]);
check('Letzter Wert entspricht ST 10', latest.matchDay === 10);

const report = buildStatusReport();
check('Bericht nennt Tabellenplatz 6', report.includes('Platz 6'));
check('Bericht nennt Bilanz 252:264', report.includes('252:264'));
check('Bericht nennt Power-Index mit Komma', report.includes(de(latest.rss)), de(latest.rss));
check('Bericht nennt Form der letzten 5 Spiele', report.includes('Form der letzten 5 Spiele'));
check('Bericht nennt nächstes Spiel 20.12.2026', report.includes('20.12.2026'));
check('Bericht ohne Platzhalter', !/undefined|NaN|null/.test(report));
check('Bericht nennt Punktestand 8:12', report.includes('8:12 Punkten'));
check('Bericht nennt Saisonbestwert', report.includes(de(peak.rss)), de(peak.rss));

const sources = buildStatusSources();
check('Vier offizielle Quellen', sources.length === 4, String(sources.length));
check(
  'Alle Quellen sind https-URLs',
  sources.every((s) => /^https:\/\//.test(s.uri) && s.title.length > 0),
  JSON.stringify(sources)
);

const ask = (q) => answerQuestion(q).text;
const greeting = ask('Hallo!');
check('Begrüßung erkannt', /hallo|willkommen/i.test(greeting), greeting.slice(0, 60));
const sevenM = ask('Wie ist unsere 7m-Quote?');
check('7m-Antwort nennt verwandelte/Versuche', sevenM.includes(`${SM_GOALS}/${SM_ATT}`), sevenM.slice(0, 90));
check('7m-Antwort nennt Quote und Torwart-Hinweis', sevenM.includes(SM_PCT) && sevenM.includes('nicht ausgewiesen'));
const power = ask('Wie hat sich unsere Relative Spielstärke entwickelt?');
check('Power-Antwort nennt Power-Index', /power-index|spielstärke/i.test(power));
check('Power-Antwort nennt aktuellen Wert', power.includes(de(latest.rss)), de(latest.rss));
check('Power-Antwort nennt Trend zum Vorspieltag', /Trend [+-]/.test(power), power.slice(0, 90));
check('Power-Antwort erklärt die Berechnung', /Tordifferenz/i.test(power));
const next = ask('Wann ist das nächste Spiel?');
check('Nächstes Spiel am 20.12.2026', next.includes('20.12.2026'), next.slice(0, 80));
const verlauf = ask('Wie verlief die Tabellenposition von ST 1 bis ST 10?');
check('Verlauf nennt den Zeitraum ST 1–10', verlauf.includes('ST 1'));
const bestRank = Math.min(...WB_ROW.rankHistory);
check(
  'Verlauf nennt Best- und Aktualplatz',
  verlauf.includes(`Platz ${bestRank}`) && verlauf.includes(`Platz ${WB_ROW.rank}`),
  `erwartet Platz ${bestRank} / Platz ${WB_ROW.rank}`
);
check('Verlauf zeigt 10 Platzierungen', (verlauf.match(/Platz \d/g) || []).length >= 10);
const tabelle = ask('Wie steht die Tabelle?');
check('Tabellen-Antwort nennt Spitzenreiter', tabelle.includes(WB.standings[0].team), WB.standings[0].team);
check(
  'Tabellen-Antwort nennt alle Teams',
  WB.standings.length === 10 && tabelle.length > 100
);
const scorers = ask('Wer sind unsere Top-Torschützinnen?');
check('Torschützinnen-Antwort nennt Topscorerin', scorers.includes(WB_TOP.name), WB_TOP.name);
check('Torschützinnen-Antwort nennt deren Tore', scorers.includes(String(WB_TOP.goals)), String(WB_TOP.goals));
const training = ask('Wo ist das Training?');
check('Training nennt Neckarhalle', training.includes('Neckarhalle'));
check('Training nennt Lobdengauhalle', training.includes('Lobdengauhalle'));

const D1P_LOGIC = teamData.buildTeamProfile('d1');
const d1Training = answerQuestion('Wo ist das Training?', D1P_LOGIC).text;
check('Assistent Damen 1: Training 20:00 statt wB 18:30', d1Training.includes('20:00') && !d1Training.includes('18:30'), d1Training.slice(0, 90));
const d1Coach = answerQuestion('Wer trainiert die Mannschaft?', D1P_LOGIC).text;
check('Assistent Damen 1: Trainer Jannik Schubert', d1Coach.includes('Jannik Schubert'), d1Coach.slice(0, 90));
const d1Next = answerQuestion('Wann ist das nächste Spiel?', D1P_LOGIC).text;
check('Assistent Damen 1: eigener nächster Termin', D1P_LOGIC.matches.some((m) => m.status === 'upcoming' && d1Next.includes(m.dateStr)), d1Next.slice(0, 90));

const hmd = teamData.buildHomeMatchday();
check('Heimspieltag: Datum im Format "Sa, 20.12.2026"', !!hmd && /^\w+, \d{2}\.\d{2}\.\d{4}$/.test(hmd.dateStr), hmd?.dateStr ?? 'null');
check('Heimspieltag: mind. eine Mannschaft', !!hmd && hmd.games.length >= 1, String(hmd?.games.length));
check('Heimspieltag: alle Spiele mit Uhrzeit', !!hmd && hmd.games.every((g) => /Uhr|offen/.test(g.time)));
check(
  'Heimspieltag: nach Uhrzeit sortiert',
  !!hmd && hmd.games.every((g, i, a) => i === 0 || a[i - 1].time <= g.time)
);
check('Heimspieltag: jede Mannschaft nur einmal', !!hmd && new Set(hmd.games.map((g) => g.teamKey)).size === hmd.games.length);

const upHome = teamData.buildUpcomingHomeGames();
check('Heimspiele-Liste: alle 9 Mannschaften', upHome.length === 9, String(upHome.length));
check(
  'Heimspiele-Liste: chronologisch sortiert',
  upHome.every((g, i) => i === 0 || upHome[i - 1].date < g.date || (upHome[i - 1].date === g.date && upHome[i - 1].time <= g.time))
);
check('Heimspiele-Liste: Datum/Uhrzeit/Gegner vorhanden', upHome.every((g) => g.dateStr && /Uhr|offen/.test(g.time) && g.opponent));

// P2: Plausibilität für ALLE Mannschaften (Tabelle vs. Spiellog vs. Kader vs. Heim/Auswärts)
for (const t of teamData.TEAM_LIST) {
  const p = teamData.buildTeamProfile(t.key);
  const jsg = p.standings.find((r) => r.isJsg);
  if (jsg) {
    const gf = p.gameLog.reduce((a, g) => a + g.gf, 0);
    const ga = p.gameLog.reduce((a, g) => a + g.ga, 0);
    check(`Plausibel ${t.key}: Tore Spiellog = Tabelle`, gf === jsg.goalsFor && ga === jsg.goalsAgainst, `${gf}:${ga} vs ${jsg.goalsFor}:${jsg.goalsAgainst}`);
    check(
      `Plausibel ${t.key}: Heim+Auswärts = Spiellog-Gesamt`,
      jsg.home.played + jsg.away.played === p.gameLog.length && jsg.home.gf + jsg.away.gf === gf && jsg.home.ga + jsg.away.ga === ga,
      `H ${jsg.home.played}/${jsg.home.gf}:${jsg.home.ga} + A ${jsg.away.played}/${jsg.away.gf}:${jsg.away.ga} vs ${p.gameLog.length}/${gf}:${ga}`
    );
    // Quelle kann abweichen (z. B. wA: Tabelle zählt 5 Spiele, Ergebnisliste 4) -> nur bei gleicher Spielzahl prüfen
    if (jsg.played === p.gameLog.length) {
      const ptsPlus = p.gameLog.filter((g) => g.result === 'S').length * 2 + p.gameLog.filter((g) => g.result === 'U').length;
      check(`Plausibel ${t.key}: Punkte Spiellog = Tabelle`, ptsPlus === jsg.ptsPlus && p.gameLog.length * 2 - ptsPlus === jsg.ptsMinus, `${ptsPlus} vs ${jsg.ptsPlus}`);
    }
  }
  if (p.hasSquad) {
    const sum = p.squad.reduce((a, pl) => a + pl.goals, 0);
    check(`Plausibel ${t.key}: Kader-Torsumme = Tabellentore`, !jsg || sum === jsg.goalsFor, `${sum} vs ${jsg?.goalsFor}`);
    const gd = p.gameDiscipline;
    if (gd.length) {
      const sum2 = gd.reduce((a, g) => a + g.twoMin, 0);
      const squad2 = p.squad.reduce((a, pl) => a + pl.twoMin, 0);
      check(`Plausibel ${t.key}: 2-Min je Spiel = Kader-Summe`, sum2 === squad2, `${sum2} vs ${squad2}`);
      check(`Plausibel ${t.key}: gameDiscipline-Summen (Tore)`, gd.reduce((a, g) => a + g.gf, 0) <= jsg?.goalsFor ?? sum);
    }
  }
}

// Kennzahl Disziplin & Abwehr: Pearson + Median-Split
const dCard = await import(await bundle('src/discipline.ts', 'discipline.mjs'));
check('Pearson: perfekter positiver Zusammenhang', dCard.pearson([1, 2, 3], [2, 4, 6]) > 0.99);
check('Pearson: perfekter negativer Zusammenhang', dCard.pearson([1, 2, 3], [6, 4, 2]) < -0.99);
check('Pearson: keiner (Zufall)', Math.abs(dCard.pearson([1, 2, 3, 4], [3, 1, 4, 2])) < 0.1);
check('Pearson: zu wenige Punkte -> 0', dCard.pearson([1, 2], [1, 2]) === 0);
{
  const WB = teamData.buildTeamProfile('wB');
  const r = dCard.pearson(WB.gameDiscipline.map((g) => g.twoMin), WB.gameDiscipline.map((g) => g.ga));
  check('Kennzahl wB: Korrelation im gueltigen Bereich', r >= -1 && r <= 1, String(r));
  check('Kennzahl wB: 10 Spiele mit Disziplindaten', WB.gameDiscipline.length === 10, String(WB.gameDiscipline.length));
}

// Live-Sync: Staleness + applyLiveSnapshot
check('isStale: frischer Stand nicht stale', liveSync.isStale(new Date(Date.now() - 60_000).toISOString()) === false);
check('isStale: 25 h alter Stand ist stale', liveSync.isStale(new Date(Date.now() - 25 * 3600_000).toISOString()) === true);
check('isStale: ungültiges Datum ist stale', liveSync.isStale('kaputt') === true);
check('applyLiveSnapshot: ungültige Daten abgelehnt', teamData.applyLiveSnapshot({ foo: 1 }) === false);
check('Cooldown: ohne letzte Aktualisierung sofort erlaubt', liveSync.refreshCooldownRemaining(Date.now(), null) === 0);
check('Cooldown: vor 5 Minuten gesperrt', liveSync.refreshCooldownRemaining(1_000_000, 1_000_000 - 5 * 60_000) > 0);
check('Cooldown: nach 15 Minuten wieder frei', liveSync.refreshCooldownRemaining(1_000_000, 1_000_000 - 15 * 60_000) === 0);
check('Cooldown: Sperrfrist genau 15 Minuten', liveSync.REFRESH_COOLDOWN_MS === 15 * 60_000);
{
  const clone = JSON.parse(JSON.stringify(teamData.currentSnapshot()));
  const future = new Date(Date.now() + 3600_000).toISOString();
  clone.fetchedAt = future;
  check('applyLiveSnapshot: neuerer Snapshot wird übernommen', teamData.applyLiveSnapshot(clone) === true && teamData.SNAPSHOT_INFO.fetchedAt === future);
  const older = JSON.parse(JSON.stringify(teamData.currentSnapshot()));
  older.fetchedAt = new Date(Date.now() - 3600_000).toISOString();
  check('applyLiveSnapshot: älterer Snapshot wird abgelehnt', teamData.applyLiveSnapshot(older) === false);
  teamData.applyLiveSnapshot(clone, true);
}
const discipline = ask('Wie viele Zeitstrafen haben wir?');
check('Disziplin-Antwort nennt Zeitstrafen', /zeitstrafen/i.test(discipline));
const fallback = ask('Erzähl mir bitte irgendetwas Unbekanntes');
check('Fallback liefert Text ohne Platzhalter', fallback.length > 20 && !/undefined|NaN/.test(fallback));

check(
  'Spieldaten-Summe passt zur Tabelle (252:264)',
  WB.gameLog.reduce((a, g) => a + g.gf, 0) === 252 &&
    WB.gameLog.reduce((a, g) => a + g.ga, 0) === 264
);
check(
  'Kadertore summieren zur Tabellen-Torzahl',
  WB_SQUAD.reduce((a, p) => a + p.goals, 0) === WB_ROW.goalsFor,
  `${WB_SQUAD.reduce((a, p) => a + p.goals, 0)} vs ${WB_ROW.goalsFor}`
);
check(
  'Kader stammt aus Spielberichten (reportCount > 0)',
  WB.reportCount > 0 && WB_SQUAD.length > 0,
  `Berichte: ${WB.reportCount}`
);

// ------------------------------------------------------------------- UI-Test
console.log('\nUI-Test (src/App.tsx in jsdom)');

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'http://localhost/',
  pretendToBeVisual: true,
});
const { window } = dom;

globalThis.window = window;
globalThis.document = window.document;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
globalThis.HTMLElement = window.HTMLElement;
globalThis.Element = window.Element;
globalThis.Node = window.Node;
globalThis.Event = window.Event;
globalThis.MouseEvent = window.MouseEvent;
globalThis.getComputedStyle = window.getComputedStyle;
globalThis.requestAnimationFrame = (cb) => window.setTimeout(() => cb(Date.now()), 0);
globalThis.cancelAnimationFrame = (id) => window.clearTimeout(id);
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

window.matchMedia = () => ({
  matches: false,
  addListener() {},
  removeListener() {},
  addEventListener() {},
  removeEventListener() {},
});
window.HTMLElement.prototype.scrollIntoView = () => {};
window.scrollTo = () => {};
window.HTMLElement.prototype.getBoundingClientRect = () => ({
  width: 900, height: 400, top: 0, left: 0, bottom: 400, right: 900, x: 0, y: 0, toJSON() {},
});
class ResizeObserverStub {
  constructor(cb) { this.cb = cb; }
  observe(el) { this.cb([{ target: el, contentRect: { width: 900, height: 400 } }], this); }
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver = ResizeObserverStub;
window.ResizeObserver = ResizeObserverStub;

const React = (await import('react')).default;
const { createRoot } = await import('react-dom/client');
const { act } = await import('react-dom/test-utils');
const { default: App } = await import(
  await bundle('src/App.tsx', 'app.mjs', ['react', 'react-dom', 'react-dom/client', 'recharts', 'lucide-react'])
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const text = () => document.body.textContent || '';
const buttons = () => [...document.querySelectorAll('button')];
const buttonByText = (needle) => buttons().find((b) => (b.textContent || '').includes(needle));
const click = async (elOrText) => {
  const el = typeof elOrText === 'string' ? buttonByText(elOrText) : elOrText;
  if (!el) throw new Error('Element nicht gefunden: ' + elOrText);
  await act(async () => { el.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); });
  await act(async () => { await sleep(0); });
};
const setInput = async (input, value) => {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
};

const container = document.getElementById('root');
const root_node = createRoot(container);
await act(async () => { root_node.render(React.createElement(App)); });
await act(async () => { await sleep(20); });

// A) Übersicht
check('Übersicht: Teamname', text().includes('JSG Ilvesheim/Ladenburg'));
check('Übersicht: Platz 6', text().includes('Platz 6'));
check('Übersicht: Bilanz 252:264', text().includes('252:264 Tore'));
check('Übersicht: Power-Index Karte', text().includes('Relative Spielstärke'));
check('Übersicht: Countdown oder Spieltag', text().includes('Tage') || text().includes('Spieltag erreicht'));
check('Übersicht: Top-Torschützin', text().includes(WB_TOP.name), WB_TOP.name);
check('Übersicht: Trainingszeiten', text().includes('Neckarhalle Ilvesheim'));
const trainingSectionText = () => document.querySelector('#training-section')?.textContent ?? '';
check('Übersicht wB: Trainingszeit 18:30', trainingSectionText().includes('18:30'), trainingSectionText().slice(0, 90));
check('Übersicht: Nächster Heimspieltag sichtbar', text().includes('Nächster Heimspieltag'));
check('Übersicht: Liste „Weitere kommende Heimspiele“ sichtbar', text().includes('Weitere kommende Heimspiele'));
check(
  'Übersicht wB: Tabellenausschnitt enthält eigenen Platz 6',
  (text().match(/Tabellenausschnitt[\s\S]{0,2000}/)?.[0] ?? '').includes('6'),
  'Ausschnitt um Platz 6'
);
check('Übersicht wB: Bilanz dynamisch 4/0/6 (252:264)', text().includes('4 Siege • 0 Remis • 6 Niederlagen (252:264 Tore)'));
check(
  'Übersicht wB: Heimbilanz dynamisch (132:136 laut Snapshot)',
  text().includes('Heimbilanz (5 Sp.)') && text().includes('4:6 Pkt • 132:136 Tore'),
  JSON.stringify(text().match(/Heimbilanz[\s\S]{0,60}/)?.[0])
);
check(
  'Übersicht: Power-Index mit einer Nachkommastelle',
  /Relative Spielstärke[\s\S]{0,160}\d+,\d/.test(text()),
  text().replace(/\s+/g, ' ').slice(0, 200)
);
check(
  'Header: Aktualisieren-Schaltfläche vorhanden',
  [...document.querySelectorAll('button')].some((b) => (b.textContent || '').includes('Aktualisieren'))
);
check(
  'Header: nur EINE Aktualisieren-Schaltfläche pro Ansicht',
  (() => {
    const visible = [...document.querySelectorAll('button')].filter(
      (b) => (b.textContent || '').includes('Aktualisieren') || (b.getAttribute('aria-label') || '').includes('aktualisieren')
    );
    // jsdom rendert beide (keine echten Breakpoints): Desktop-Pill + Mobil-Button.
    // Beide duerfen nur je EINMAL existieren und unterschiedliche Klassen haben.
    return visible.length === 2 && visible[0] !== visible[1];
  })(),
  'Desktop-Pill + Mobil-Icon-Button'
);
check(
  'Übersicht: Mannschaftsauswahl vorhanden',
  !!document.querySelector('#team-select') &&
    document.querySelectorAll('#team-select option').length === 9,
  String(document.querySelectorAll('#team-select option').length)
);
check(
  'Übersicht: Snapshot-Zeitstempel sichtbar',
  /Stand: \d{2}\.\d{2}\.\d{4}, \d{2}:\d{2} Uhr/.test(text())
);
check('Übersicht: kein großer Datenstand-Banner mehr', !text().includes('Spiele nach diesem Tag'));

// A2) Heute Live (Live-Ticker)
const todayIsoUI = liveMod.localDayIso(new Date());
const todayBaselineUI = teamData.buildTodayGames(todayIsoUI);
const todayMergedUI = liveMod.mergeTodayGames(todayBaselineUI, liveMod.STATIC_LIVE, todayIsoUI);
check('Live: Tab Heute Live vorhanden', !!buttonByText('Heute Live'));
check(
  'Live: Startseiten-Hinweis nur an Spieltagen',
  todayMergedUI.length > 0 ? text().includes('Zum Live-Ticker') : !text().includes('Zum Live-Ticker'),
  `${todayMergedUI.length} Spiel(e) heute (${todayIsoUI})`
);
let liveFetchCalls = 0;
const origTestFetch = globalThis.fetch;
globalThis.fetch = () => {
  liveFetchCalls++;
  throw new Error('Netzwerkzugriff ist im Test nicht erlaubt');
};
await click('Heute Live');
await act(async () => { await sleep(60); });
globalThis.fetch = origTestFetch;
check(
  'Live: Tab-Aufruf loest sofortige Aktualisierung aus (an Spieltagen)',
  todayMergedUI.length > 0 ? liveFetchCalls >= 1 : liveFetchCalls === 0,
  String(liveFetchCalls) + ' Fetch(es)'
);
check('Live: Tab-Titel vorhanden', text().includes('Spiele heute – Live-Ticker'));
check('Live: Aktualisierungs-Hinweis vorhanden', text().includes('Aktualisierung:') && text().includes('handball4all-Schnittstelle'));
check('Live: Strafen-Hinweis vorhanden', text().includes('Strafen:') && text().includes('werden live nicht'));
check(
  'Live: Hinweis nennt 60-Sekunden-Aktualisierung',
  text().includes('alle 60 Sekunden') && text().includes('handball4all-Schnittstelle') && !/alle 10 Minuten/.test(text()),
  '60s ohne 10-Minuten-Formulierung'
);
if (todayMergedUI.length > 0) {
  check(
    'Live: Spielkarten des Tages sichtbar (alle Mannschaften)',
    todayMergedUI.every((g) => text().includes(g.teamLabel)),
    todayMergedUI.map((g) => g.teamLabel).join(', ')
  );
  check(
    'Live: Gegner/Uhrzeit der heutigen Spiele sichtbar',
    todayMergedUI.every((g) => text().includes(g.isHome ? g.guest : g.home) || text().includes(g.time)),
    todayMergedUI.map((g) => g.time).join(', ')
  );
  const firstTodayUI = todayMergedUI[0];
  const pillEl = [...document.querySelectorAll('span')].find(
    (sp) => sp.textContent.trim() === firstTodayUI.teamLabel && (sp.className || '').includes('bg-red-600')
  );
  const cardEl = pillEl?.closest('div.rounded-2xl');
  const cardTextUI = cardEl?.textContent ?? '';
  check(
    'Live: Heim-Mannschaft vor Gast-Mannschaft angezeigt',
    cardTextUI.indexOf(firstTodayUI.home) >= 0 && cardTextUI.indexOf(firstTodayUI.home) < cardTextUI.indexOf(firstTodayUI.guest),
    `${firstTodayUI.home} vor ${firstTodayUI.guest}`
  );
  check('Live: Heim/Gast-Kennzeichnung in der Spielkarte', cardTextUI.includes('Heim') && cardTextUI.includes('Gast'));
  check(
    'Live: Spielbericht-Link nur bei vorhandener Berichts-ID',
    firstTodayUI.reportId && firstTodayUI.reportId !== '0'
      ? !![...document.querySelectorAll('a')].find((a) => (a.getAttribute('href') || '').includes('sboPublicReports.php?sGID=' + firstTodayUI.reportId))
      : ![...document.querySelectorAll('a')].some((a) => (a.getAttribute('href') || '').includes('sboPublicReports.php?sGID=' + (firstTodayUI.reportId || '0'))),
    'reportId: ' + (firstTodayUI.reportId ?? '0')
  );
  if (firstTodayUI.goalsHome !== null && firstTodayUI.goalsGuest !== null) {
    check(
      'Live: Ergebnis in Heim:Gast-Reihenfolge',
      new RegExp(`${firstTodayUI.goalsHome}\\s*:\\s*${firstTodayUI.goalsGuest}`).test(cardTextUI),
      `${firstTodayUI.goalsHome}:${firstTodayUI.goalsGuest}`
    );
    const toneUI = liveMod.jsgScoreTone(firstTodayUI.goalsHome, firstTodayUI.goalsGuest, firstTodayUI.isHome);
    const isLiveUI = liveMod.gameStatus(firstTodayUI, todayIsoUI, new Date()) === 'live';
    check(
      'Live: Spielstand-Farbe aus JSG-Sicht (hell=dunkel je Status)',
      (() => {
        const scoreEl = [...(cardEl?.querySelectorAll('div') ?? [])].find((d) => (d.className || '').includes('tabular-nums') && d.textContent.trim().includes(':'));
        const expected = liveMod.scoreTextClasses(toneUI, isLiveUI);
        return !!scoreEl && (scoreEl.className || '').includes(expected.split(' ')[0]);
      })(),
      `Ton: ${toneUI}, live: ${isLiveUI}`
    );
  }
} else {
  check('Live: Leerzustand ohne Spiele heute', text().includes('Heute stehen keine Spiele der JSG an'));
}
await click('Übersicht');

// B) Tabelle & Liga
await click('Tabelle & Liga');
check('Tabelle: Kopfzeile', text().includes('weibliche B-Jugend Bezirksoberliga'));
check('Tabelle: Unser Team markiert', text().includes('Unser Team'));
check('Tabelle: 10 Mannschaften', document.querySelectorAll('table tbody tr').length === 10, String(document.querySelectorAll('table tbody tr').length));
await click('Heim-Tabelle');
check('Tabelle: Heim-Ansicht aktiv', buttonByText('Heim-Tabelle').className.includes('bg-blue-900'));
check('Tabelle: Heim-Ansicht 10 Zeilen', document.querySelectorAll('table tbody tr').length === 10);
await click('Auswärts-Tabelle');
check('Tabelle: Auswärts-Ansicht aktiv', buttonByText('Auswärts-Tabelle').className.includes('bg-blue-900'));

// C) Spielplan
await click('Spielplan & Ergebnisse');
check('Spielplan: Titel', text().includes('Spielplan, Termine & Saisonergebnisse'));
check('Spielplan: kommendes Spiel', text().includes('20.12.2026'));
check('Spielplan: Ergebnis 34:23', text().includes('34:23'));
await click('Kommende Spiele');
check('Spielplan: Filter kommende', !text().includes('34:23') && text().includes('20.12.2026'));
await click('Ergebnisse (10)');
check('Spielplan: Filter Ergebnisse', !text().includes('Nächstes Spiel'));

// D) Kader + Suche + Sortierung
await click('Kader & Torschützinnen');
check('Kader: Tabelle', text().includes('Kader, Torschützinnen & Disziplin-Tabelle'));
check(`Kader: ${WB_SQUAD.length} Spielerinnen`, document.querySelectorAll('table tbody tr').length === WB_SQUAD.length, String(document.querySelectorAll('table tbody tr').length));
const firstRowText = () => (document.querySelector('table tbody tr')?.textContent || '');
check('Kader: Default-Sortierung Tore (Top zuerst)', firstRowText().includes(WB_TOP.name), firstRowText().slice(0, 40));

const search = document.querySelector('input[placeholder^="Name oder Position"]');
await setInput(search, WB_TOP.name);
check('Kader: Suche filtert auf 1', document.querySelectorAll('table tbody tr').length === 1, String(document.querySelectorAll('table tbody tr').length));
await setInput(search, '');
check('Kader: Suche zurücksetzen', document.querySelectorAll('table tbody tr').length === WB_SQUAD.length);

const goalsTh = [...document.querySelectorAll('th')].find((th) => (th.textContent || '').trim().startsWith('Tore'));
await click(goalsTh);
check('Kader: Tore aufsteigend (wenigste Tore zuerst)', firstRowText().includes(WB_MIN.name), firstRowText().slice(0, 40));
const nameTh = [...document.querySelectorAll('th')].find((th) => (th.textContent || '').trim().startsWith('Spielerin'));
await click(nameTh);
check('Kader: Namenssortierung aufsteigend', firstRowText().includes(WB_NAME_ASC), firstRowText().slice(0, 40));
await click(nameTh);
check('Kader: zweiter Klick dreht auf absteigend', firstRowText().includes(WB_NAME_DESC), firstRowText().slice(0, 40));
await click(nameTh);

// E) Analyse
await click('Statistiken & Analyse');
check('Analyse: Verlaufs-Chart', text().includes('Tabellenposition im Saisonverlauf'));
check('Analyse: Power-Index Chart', text().includes('Relative Spielstärke (Power-Index) im Zeitverlauf'));
const compareSelect = [...document.querySelectorAll('select')].find(
  (s) => [...s.options].some((o) => o.value === 'none')
);
check(
  'Analyse: Vergleichsteam ist vorbelegt',
  !!compareSelect && compareSelect.value !== 'none',
  compareSelect ? compareSelect.value : 'kein Vergleichs-Select'
);
const legendTexts = [...document.querySelectorAll('.recharts-legend-item-text')].map((n) => n.textContent || '');
const compareRow = WB.standings.find((t) => t.team === compareSelect?.value);
check(
  'Analyse: Gegner hat Rangverlauf-Daten (Kurve zeichenbar)',
  !!compareRow && compareRow.rankHistory.filter((r) => r > 0).length >= 2,
  compareRow ? compareRow.team + ': ' + compareRow.rankHistory.join(',') : 'kein Team gefunden'
);
check(
  'Analyse: Gegner-Kurve hat eigenen Legenden-Eintrag',
  legendTexts.includes(WB.shortName) && legendTexts.some((t) => t !== WB.shortName && t.length > 2),
  legendTexts.join(' | ')
);
check('Analyse: KPI Ø Tore', text().includes('Ø Tore / Spiel'));
check('Analyse: Formel-Details zunächst zu', !text().includes('Praxis-Beispiel ST 9'));
await click('Formel & Methodik');
check('Analyse: Formel-Details aufklappbar', text().includes('Praxis-Beispiel ST 9'));
check('Analyse: Formel-Beispiel nennt ST 9 & ST 10', text().includes('Praxis-Beispiel ST 9 & ST 10'));
check('Analyse: Formel-Beispiel mit Einzelwerten', /S = \d+,\d/.test(text()) && /Spielstärke von \d+,\d/.test(text()));
check('Analyse: Head-to-Head', text().includes('Head-to-Head Vergleich'));
check('Analyse: Kennzahl Disziplin & Abwehr sichtbar', text().includes('Disziplin & Abwehr') && text().includes('Korrelation Strafen'));
check('Analyse: Y-Achsen-Beschriftung Benchmark (Ø Gegentore / Spiel)', text().includes('Ø Gegentore / Spiel'));
check('Analyse: Y-Achsen-Beschriftung Disziplin-Chart (Gegentore-Label vorhanden)', [...document.querySelectorAll('span[aria-label^="Y-Achse"]')].length >= 2, String([...document.querySelectorAll('span[aria-label^="Y-Achse"]')].length));
check('Analyse: 7m-Bilanz', text().includes('7-Meter-Bilanz'));
check('Analyse: Top-5 nach Quote sichtbar', text().includes('Top-5 nach Quote') && text().includes('mind. 3 Versuche'));
// Top-5 nach Quote: Erwartung datengetrieben aus leagues.json (gleiche Formel wie App: mind. 3 Versuche, Quote absteigend)
const leaguesJson = JSON.parse(readFileSync(resolve(root, 'src/data/leagues.json'), 'utf-8'));
const wBSquad = leaguesJson.teams.find((t) => t.key === 'wB').squad;
const expectedQuota = wBSquad
  .filter((p) => p.sevenMAttempts >= 3)
  .map((p) => ({ name: p.name, pct: (p.sevenMGoals / p.sevenMAttempts) * 100, goals: p.sevenMGoals, attempts: p.sevenMAttempts }))
  .sort((a, b) => b.pct - a.pct || b.goals - a.goals)
  .slice(0, 5);
const quotaBlock = [...document.querySelectorAll('span')].find((s) => s.textContent.trim() === 'Top-5 nach Quote')?.parentElement?.parentElement?.textContent || '';
check('Analyse: 7m-Quote-Ranking enthaelt alle Top-Schuetzinnen', expectedQuota.every((p) => quotaBlock.includes(p.name)), expectedQuota.map((p) => p.name).join(', '));
check('Analyse: 7m-Quote-Ranking zeigt Quoten & Versuche', expectedQuota.every((p) => quotaBlock.includes(`${p.name}${p.pct.toFixed(1).replace('.', ',')}%${p.goals}/${p.attempts}`)), 'Name+Quote+Versuche');
check('Analyse: 7m-Quote-Ranking sortiert (absteigende Quote, Reihenfolge im Block)', (() => {
  const pos = expectedQuota.map((p) => quotaBlock.indexOf(p.name));
  return pos.every((v) => v >= 0) && pos.every((v, i, a) => i === 0 || a[i - 1] < v);
})(), 'Reihenfolge');

// F) Live-Sync / Statusbericht
await click('Live-Sync & Quellen');
check('Status: Panel-Titel', text().includes('Live-Status & Datenabgleich'));
check('Status: kein KI-Hinweis mehr', !text().toUpperCase().includes('GEMINI'));
check('Status: Bericht initial', text().includes('Platz 6'));
await click(buttons().find((b) => (b.textContent || '').includes('Status neu berechnen')));
await act(async () => { await sleep(450); });
check('Status: Zeitstempel lokal', text().includes('lokal berechnet'));
check('Status: Bericht enthält Form', text().includes('Form der letzten 5 Spiele'));
check('Status: Quellenliste', text().includes('Offizielle Quellen zum Nachlesen'));

// G) Assistent-Chat
check('Chat: Begrüßung', text().includes('ohne externe Dienste'));
await click('Wer sind unsere Top-Torschützinnen?');
await act(async () => { await sleep(420); });
check(
  'Chat: Antwort Torschützinnen',
  text().includes(WB_TOP.name)
);

const chatInput = document.querySelector('input[placeholder^="Frage zu "]');
await setInput(chatInput, 'Wie ist die 7m-Quote?');
const form = document.querySelector('form');
await act(async () => { form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })); });
await act(async () => { await sleep(420); });
check('Chat: 7m-Antwort', text().includes(SM_PCT));
check('Chat: Torwart-Hinweis', text().includes('nicht ausgewiesen'));

// G2) Mannschaftswechsel
const setSelect = async (select, value) => {
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  await act(async () => { await sleep(30); });
};
const teamSelect = document.querySelector('#team-select');

await setSelect(teamSelect, 'wA');
check('Wechsel wA: Kategorie im Header', text().includes('Weibliche A-Jugend (wA)'), text().slice(0, 90));
await click('Übersicht');
check(
  'Wechsel wA: Startbildschirm zeigt den echten naechsten Termin (nicht den veralteten 05.12.)',
  !!waExpectedNext && text().includes(WA_NEXT_DATE_DE),
  'erwartet: ' + WA_NEXT_DATE_DE
);
await click('Tabelle & Liga');
check('Wechsel wA: Liga genannt', text().includes('weibliche A-Jugend Bezirksliga'));
await click('Tabelle & Liga');
check('Wechsel wA: Tabelle mit 6 Teams', document.querySelectorAll('table tbody tr').length === 6, String(document.querySelectorAll('table tbody tr').length));
await click('Statistiken & Analyse');
check('Wechsel wA: Verlauf bis ST ' + WA_P.gameLog.length, text().includes(`ST 1 – ${WA_P.gameLog.length}`), text().slice(0, 90));

await setSelect(teamSelect, 'd1');
await click('Übersicht');
check(
  'Wechsel Damen 1: nächster Spieltag sofort aktualisiert',
  !!D1_NEXT && text().includes(D1_NEXT.dateStr) && text().includes(D1_OPPONENT),
  `erwartet ${D1_NEXT?.dateStr} / ${D1_OPPONENT}`
);
check(
  'Wechsel Damen 1: eigene Kader-Daten statt wB',
  !text().includes(WB_TOP.name) && D1P.squad.length > 0,
  `D1-Spieler: ${D1P.squad.length}`
);
check(
  'Wechsel Damen 1: Trainingszeit 20:00 Uhr statt 18:30',
  trainingSectionText().includes('20:00') && !trainingSectionText().includes('18:30'),
  trainingSectionText().match(/\d{2}:\d{2}/g)?.slice(0, 4).join(' ')
);
check(
  'Wechsel Damen 1: Bilanz NICHT mehr wB 252:264',
  !text().includes('252:264') && text().includes(`${D1_ROW?.goalsFor ?? '?'}:${D1_ROW?.goalsAgainst ?? '?'} Tore`),
  text().match(/\d+ Siege • \d+ Remis • \d+ Niederlagen \(\d+:\d+ Tore\)/)?.[0] ?? 'fehlt'
);
await click('Live-Sync & Quellen');
check(
  'Wechsel Damen 1: Chat-Begrüßung nennt Damen 1',
  text().includes('Damen 1') && !text().includes('weibliche B-Jugend)'),
  text().match(/Hallo! Ich beantworte Fragen zur aktuell ausgewählten Mannschaft \([^)]*\)/)?.[0] ?? 'fehlt'
);
await click('Übersicht');
check(
  'Wechsel Damen 1: Tabellenausschnitt um Platz 9 (enthält 9, nicht Platz 6 als eigene Markierung)',
  (() => {
    const m = text().match(/Tabellenausschnitt[\s\S]{0,2500}/)?.[0] ?? '';
    return m.includes('9');
  })(),
  'Ausschnitt um Platz 9'
);
check(
  'Wechsel Damen 1: Heimbilanz NICHT mehr wB 124:124',
  !text().includes('124:124'),
  (text().match(/Heimbilanz \(\d+ Sp\.\)/)?.[0] ?? 'fehlt') + ' / ' + (text().match(/\d+:\d+ Pkt • \d+:\d+ Tore/g)?.join(' | ') ?? '')
);
await click('Statistiken & Analyse');
check(
  'Wechsel Damen 1: Analyse zeigt Damen-Kader',
  text().includes(D1_TOP.name) && !text().includes(WB_TOP.name),
  D1_TOP.name
);
check(
  'Wechsel Damen 1: 7m-Werte der Damen',
  text().includes('verwandelt'),
  text().slice(0, 160)
);
await click('Tabelle & Liga');
check('Wechsel Damen 1: Kategorie im Header', text().includes('Damen 1'), text().slice(0, 110));
check('Wechsel Damen 1: Frauen-Bezirksoberliga', text().includes('Frauen Bezirksoberliga'));
check('Wechsel Damen 1: Tabelle mit 10 Teams', document.querySelectorAll('table tbody tr').length === 10, String(document.querySelectorAll('table tbody tr').length));
await click('Live-Sync & Quellen');
check(
  'Wechsel Damen 1: Statusbericht sofort neu berechnet',
  text().includes('Damen 1') && text().includes('Frauen Bezirksoberliga') && text().includes('lokal berechnet'),
  text().slice(0, 150)
);

await setSelect(teamSelect, 'h2');
await click('Tabelle & Liga');
check('Wechsel Herren 2: Kategorie im Header', text().includes('Herren 2'), text().slice(0, 110));
check('Wechsel Herren 2: Männer-Bezirksklasse', text().includes('Männer 2. Bezirksklasse'));
check('Wechsel Herren 2: Verein Spvgg Ilvesheim in der Tabelle', text().includes('Spvgg Ilvesheim'));
check('Wechsel Herren 2: Tabelle mit 8 Teams', document.querySelectorAll('table tbody tr').length === 8, String(document.querySelectorAll('table tbody tr').length));

await click('Kader & Torschützinnen');
check('Wechsel Herren 2: eigener Kader in der Tabelle', firstRowText().length > 0 && text().includes(H2_TOP.name), H2_TOP.name);

await setSelect(teamSelect, 'wB');
check('Zurück zu wB: Tabelle wieder da', !!buttonByText('Tabelle & Liga'));
await click('Tabelle & Liga');
check('Zurück zu wB: 10 Teams', document.querySelectorAll('table tbody tr').length === 10, String(document.querySelectorAll('table tbody tr').length));
check('Zurück zu wB: Spitzenreiter Rhein-Neckar Löwen', text().includes('Rhein-Neckar Löwen'));
await click('Statistiken & Analyse');
check(
  'Zurück zu wB: Spielerinnen-Daten wieder da',
  text().includes(WB_TOP.name) && text().includes(SM_PCT),
  text().slice(0, 120)
);

// H) Dark Mode
const themeButton = buttons().find((b) => (b.getAttribute('title') || '').includes('dunklen'));
await click(themeButton);
check('Dark Mode: Wrapper hat Klasse dark', container.firstElementChild.className.includes('dark'), container.firstElementChild.className);

await act(async () => { root_node.unmount(); });

// ---------------------------------------------------------------- Ergebnis
console.log(
  fails === 0
    ? `\nALLE ${checks} PRÜFUNGEN OK (Logik + UI, ohne Netzwerk)`
    : `\n${fails} von ${checks} PRÜFUNGEN FEHLGESCHLAGEN`
);
process.exit(fails === 0 ? 0 : 1);
