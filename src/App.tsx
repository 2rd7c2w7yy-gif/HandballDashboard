import React, { useState, useEffect, useMemo } from 'react';
import {
  Trophy,
  Calendar,
  Users,
  MapPin,
  RefreshCw,
  Search,
  ExternalLink,
  Clock,
  TrendingUp,
  Shield,
  Flame,
  ChevronRight,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  Send,
  Sun,
  Moon,
  Award,
  Activity,
  Navigation,
  Info,
  FileText,
  BarChart3,
  Target,
  Crosshair,
  Swords,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Percent,
  Medal,
  Zap,
  ChevronDown,
  ChevronUp,
  Calculator,
  Gauge,
  LineChart as LineChartIcon
} from 'lucide-react';
import {
  ResponsiveContainer,
  ComposedChart,
  LineChart,
  BarChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  Radar,
  ScatterChart,
  Scatter,
  ZAxis,
  ReferenceLine,
  ReferenceArea,
  Cell
} from 'recharts';

import { PUBLIC_SOURCES } from './data';
import {
  TEAM_OPTIONS,
  DEFAULT_TEAM_KEY,
  buildTeamProfile,
  buildHomeMatchday,
  buildUpcomingHomeGames,
  teamStatusReport,
  formatFetchedAt,
  SNAPSHOT_INFO,
  applyLiveSnapshot,
  buildTodayGames,
  homeScore,
  homeHalfScore,
  type TodayGame,
} from './teamData';
import { fetchRemoteSnapshot, isStale, loadLocalSnapshot, saveLocalSnapshot, saveLastRefresh, refreshCooldownRemaining } from './liveSync';
import {
  STATIC_LIVE,
  fetchRemoteLive,
  refreshTodayGames,
  mergeTodayGames,
  diffTickerMessages,
  gameMinuteLabel,
  gameStatus,
  shouldPollLive,
  anyGameActive,
  jsgScoreTone,
  scoreTextClasses,
  scorePillClasses,
  stampEventTimes,
  lastEventLabel,
  hasFinishedGame,
  hasResultGap,
  localDayIso,
  type LiveFile,
  type TickerMessage,
} from './live';
import { buildStatusSources, answerQuestion } from './assistant';
import DisciplineDefenseCard from './DisciplineDefenseCard';


// --- SMALL UI HELPERS ---

// Formatiert Zahlen im deutschen Zahlenformat mit genau einer Nachkommastelle
// (z. B. 51 -> "51,0"), damit Power-Index & Einzelwerte überall gleich aussehen.
const fmt1 = (value) => Number(value).toFixed(1).replace('.', ',');

// Zeitstempel der letzten Berechnung (Statusbericht, Mannschaftswechsel)
const nowLabel = () =>
  new Date().toLocaleString('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }) + ' Uhr (lokal berechnet)';

function FormBadges({ formArray }) {
  return (
    <div className="inline-flex items-center gap-1">
      {formArray.map((res, idx) => {
        const badgeStyle =
          res === 'S'
            ? 'bg-emerald-500 text-white'
            : res === 'U'
            ? 'bg-amber-500 text-white'
            : 'bg-rose-500/90 text-white';
        return (
          <span
            key={idx}
            title={res === 'S' ? 'Sieg' : res === 'U' ? 'Unentschieden' : 'Niederlage'}
            className={`w-5 h-5 rounded-md text-[10px] font-extrabold inline-flex items-center justify-center shadow-xs ${badgeStyle}`}
          >
            {res}
          </span>
        );
      })}
    </div>
  );
}

// --- MAIN APPLICATION COMPONENT ---

export default function App() {
  const [darkMode, setDarkMode] = useState(false);
  const [activeTab, setActiveTab] = useState('overview');
  // Aktive JSG-Mannschaft (Daten aus dem handball4all-Snapshot, siehe src/teamData.ts)
  const [teamKey, setTeamKey] = useState(DEFAULT_TEAM_KEY);
  const [dataVersion, setDataVersion] = useState(0);
  const team = useMemo(() => buildTeamProfile(teamKey), [teamKey, dataVersion]);
  const homeMatchday = useMemo(() => buildHomeMatchday(), []);
  const upcomingHomeGames = useMemo(() => buildUpcomingHomeGames(), []);

  // Live-Ticker: Spiele des heutigen Tages (alle JSG-Mannschaften)
  const [liveFile, setLiveFile] = useState<LiveFile>(STATIC_LIVE);
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const todayIso = useMemo(() => localDayIso(new Date(nowTick)), [nowTick]);
  const baselineToday = useMemo(
    () => buildTodayGames(todayIso),
    // dataVersion: nach einem Snapshot-Refresh neu rechnen
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [todayIso, dataVersion]
  );
  const todayGames = useMemo<TodayGame[]>(
    () => mergeTodayGames(baselineToday, liveFile, todayIso),
    [baselineToday, liveFile, todayIso]
  );
  const hasGamesToday = baselineToday.length > 0;
  const liveNow = useMemo(
    () => hasGamesToday && anyGameActive(todayGames, todayIso, new Date(nowTick)),
    [todayGames, todayIso, nowTick, hasGamesToday]
  );

  // Waehrend der Spiele: Spielstaende JEDE MINUTE abrufen (nur an Spieltagen).
  // 1. Direkt von der offiziellen handball4all-Schnittstelle (CORS *, kein Key noetig),
  // 2. Fallback: regelmaessig aktualisierter GitHub-Snapshot (Live-Workflow).
  const pollLiveRef = React.useRef<() => Promise<void>>(async () => {});
  // 60-Sekunden-Polling nur, solange ein Spiel laeuft oder in ≤ 10 Minuten beginnt;
  // sind alle Spiele beendet, wird das Update beendet (kein weiterer Datenabruf).
  const pollWindowOpen = useMemo(
    () => shouldPollLive(todayGames, todayIso, new Date(nowTick)),
    [todayGames, todayIso, nowTick]
  );
  // Nach Spielende: alle Kennzahlen, Tabellen & Co. aktualisieren. Die frischen
  // Liga-Daten (Tabelle + Ergebnisse) schreibt der Live-Workflow (alle 10 Min)
  // nach leagues.json auf GitHub; hier wird der neue Stand wiederholt geholt,
  // bis er verfuegbar ist, und mit dataVersion neu durchgerechnet.
  const finishRefreshRef = React.useRef(0);
  const refreshAfterFinish = React.useCallback(async () => {
    const nowMs = Date.now();
    if (finishRefreshRef.current && nowMs - finishRefreshRef.current < 20 * 60_000) return;
    finishRefreshRef.current = nowMs;
    for (let attempt = 0; attempt < 8; attempt++) {
      if (attempt > 0) await new Promise((res) => setTimeout(res, 3 * 60_000));
      const remote = await fetchRemoteSnapshot();
      if (remote && applyLiveSnapshot(remote.data)) {
        saveLocalSnapshot(remote);
        setDataVersion((v) => v + 1);
        setLastSyncTime(`${formatFetchedAt(remote.fetchedAt)} (Live-Update)`);
        setSyncNote(`Ergebnis übernommen – Kennzahlen und Tabellen aktualisiert (Stand ${formatFetchedAt(remote.fetchedAt)}).`);
        return;
      }
    }
    setSyncNote('Ergebnis konnte noch nicht übernommen werden – der tägliche Datenabgleich zieht die Kennzahlen nach.');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!pollWindowOpen) return;
    let cancelled = false;
    const poll = async () => {
      const prevGames = Object.values(prevGamesRef.current);
      const direct = await refreshTodayGames(baselineToday, todayIso);
      if (cancelled) return;
      if (direct) {
        // Beobachtete Ereignis-Zeitstempel pflegen: Anpfiff (live-Uebergang)
        // und letzte gemeldete Aenderung (Tor/Halbzeit) gegen den bisherigen
        // Stand - die Spielminute orientiert sich daran statt nur am Termin.
        const stamped = stampEventTimes(prevGames, direct, Date.now());
        // Spielende erkannt -> Kennzahlen, Tabelle & Co. aktualisieren
        if (hasFinishedGame(prevGames, direct)) void refreshAfterFinish();
        setLiveFile({ day: todayIso, fetchedAt: new Date().toISOString(), games: stamped });
        return;
      }
      const fallback = await fetchRemoteLive();
      if (cancelled) return;
      if (fallback) {
        if (hasFinishedGame(prevGames, fallback.games)) void refreshAfterFinish();
        setLiveFile(fallback);
      }
    };
    pollLiveRef.current = poll;
    poll();
    const timer = setInterval(poll, 60_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
      pollLiveRef.current = async () => {};
    };
  }, [pollWindowOpen, todayIso, baselineToday]);

  // Beim Laden pruefen: endete heute ein Spiel, waehrend die Seite zu war,
  // dessen Ergebnis der Snapshot noch nicht kennt? Dann Kennzahlen/Tabellen
  // aktualisieren (gleiche Kette wie nach beobachtetem Spielende).
  useEffect(() => {
    if (hasResultGap(baselineToday, todayGames)) void refreshAfterFinish();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Live-Tab geoeffnet oder Browser-Tab wiedersichtbar: SOFORT aktualisieren
  useEffect(() => {
    if (activeTab !== 'live' || !hasGamesToday) return;
    pollLiveRef.current();
    const onVisible = () => {
      if (document.visibilityState === 'visible') pollLiveRef.current();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [activeTab, hasGamesToday]);

  // Nachrichtenticker: Aenderungen des Spielstands in Laufband-Meldungen uebersetzen
  const prevGamesRef = React.useRef<Record<string, TodayGame>>({});
  const [tickerMessages, setTickerMessages] = useState<Record<string, TickerMessage[]>>({});
  useEffect(() => {
    const next: Record<string, TodayGame> = {};
    for (const g of todayGames) next[g.id] = g;
    const fresh = diffTickerMessages(prevGamesRef.current, todayGames, todayIso, new Date());
    prevGamesRef.current = next;
    if (!fresh.length) return;
    setTickerMessages((prev) => {
      const copy = { ...prev };
      for (const m of fresh) {
        const list = copy[m.gameId] ?? [];
        if (list.some((x) => x.text === m.text)) continue;
        copy[m.gameId] = [...list, m].slice(-8);
      }
      return copy;
    });
  }, [todayGames, todayIso]);
  const standings = team.standings;
  const matches = team.matches;
  const gameLog = team.gameLog;
  const [playerSearch, setPlayerSearch] = useState('');
  const [matchFilter, setMatchFilter] = useState('all'); // 'all' | 'upcoming' | 'completed'
  const [chartMetric, setChartMetric] = useState('diff'); // 'diff' | 'goalsFor' | 'goalsAgainst'

  // Analytics States
  const [statsScope, setStatsScope] = useState('all'); // 'all' | 'home' | 'away'
  const [tableViewMode, setTableViewMode] = useState('all'); // 'all' | 'home' | 'away'
  const [playerSort, setPlayerSort] = useState({ key: 'goals', dir: 'desc' });

  // NEW Time-Series Chart States (Rank Timeline & Relative Playing Strength Power-Index)
  const [compareOpponent, setCompareOpponent] = useState('Saase3 Leutershausen Handball');
  const [powerWeightMode, setPowerWeightMode] = useState('50-50'); // '50-50' | '60-40'
  const [showSingleMatchScore, setShowSingleMatchScore] = useState(true);
  const [showOpponentStrengthBars, setShowOpponentStrengthBars] = useState(true);
  const [showFormulaDetails, setShowFormulaDetails] = useState(false);

  // Countdown state to next match (20.12.2026 16:00)
  const [countdown, setCountdown] = useState({ days: 0, hours: 0, minutes: 0, seconds: 0, isPast: false });

  // Live Sync & AI Assistant states
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncNote, setSyncNote] = useState<string | null>(null);
  const [lastSyncTime, setLastSyncTime] = useState(() => `${formatFetchedAt(SNAPSHOT_INFO.fetchedAt)} (Datenstand, lokal berechnet)`);
  const [liveReport, setLiveReport] = useState({
    text: teamStatusReport(team),
    sources: buildStatusSources(),
  });

  // Custom AI Question Chat State
  const [questionInput, setQuestionInput] = useState('');
  const [isAsking, setIsAsking] = useState(false);
  const [chatHistory, setChatHistory] = useState([
    {
      role: 'assistant',
      text: `Hallo! Ich beantworte Fragen zur aktuell ausgewählten Mannschaft (${team.info.category}) direkt aus den hinterlegten Saisondaten – ohne externe Dienste. Frag mich nach Tabelle, Torschützen, Form, Siebenmetern, Trainingszeiten, Trainerteam oder dem nächsten Spiel.`,
      sources: []
    }
  ]);

  // Automatische Aktualisierung einmal am Tag: beim Seitenaufruf wird geprüft,
  // ob der Snapshot älter als 24 h ist – dann wird der neueste Stand von GitHub geladen.
  useEffect(() => {
    const applyRemote = (remote: { fetchedAt: string; data: unknown } | null, save: boolean) => {
      if (!remote) return false;
      if (applyLiveSnapshot(remote.data)) {
        if (save) saveLocalSnapshot(remote);
        setDataVersion((v) => v + 1);
        setLastSyncTime(`${formatFetchedAt(remote.fetchedAt)} (Live-Update)`);
        return true;
      }
      return false;
    };

    // 1) gecachten Live-Snapshot aus dem localStorage übernehmen (falls neuer)
    applyRemote(loadLocalSnapshot(), false);

    // 2) bei veraltetem Snapshot (> 24 h) automatisch den neuesten Stand holen
    if (isStale(SNAPSHOT_INFO.fetchedAt)) {
      setIsSyncing(true);
      saveLastRefresh();
      fetchRemoteSnapshot()
        .then((remote) => {
          const applied = applyRemote(remote, true);
          setSyncNote(
            applied
              ? `Aktualisiert auf Stand ${formatFetchedAt(remote!.fetchedAt)}.`
              : remote
                ? 'Neuer Stand nicht neuer als der lokale – nichts geändert.'
                : 'Live-Aktualisierung fehlgeschlagen – lokaler Snapshot wird verwendet.'
          );
        })
        .finally(() => setIsSyncing(false));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Header-Schaltfläche „Aktualisieren“: holt immer den neuesten Snapshot von GitHub
  const handleRefresh = async () => {
    if (isSyncing) return;
    const remaining = refreshCooldownRemaining();
    if (remaining > 0) {
      setSyncNote(`Ressourcenschonung: nächste Aktualisierung frühestens in ${Math.ceil(remaining / 60000)} Min möglich.`);
      return;
    }
    setIsSyncing(true);
    setSyncNote(null);
    saveLastRefresh();
    const remote = await fetchRemoteSnapshot();
    if (remote && applyLiveSnapshot(remote.data)) {
      saveLocalSnapshot(remote);
      setDataVersion((v) => v + 1);
      setLastSyncTime(`${formatFetchedAt(remote.fetchedAt)} (Live-Update)`);
      setSyncNote(`Aktualisiert auf Stand ${formatFetchedAt(remote.fetchedAt)}.`);
    } else {
      setSyncNote(remote ? 'Bereits aktuell – keine neueren Daten auf GitHub.' : 'Aktualisierung fehlgeschlagen (offline?) – lokaler Snapshot bleibt aktiv.');
    }
    setIsSyncing(false);
  };

  // Chat-Begrüßung bei Mannschaftswechsel auf die neue Kategorie aktualisieren
  useEffect(() => {
    setChatHistory([
      {
        role: 'assistant',
        text: `Hallo! Ich beantworte Fragen zur aktuell ausgewählten Mannschaft (${team.info.category}) direkt aus den hinterlegten Saisondaten – ohne externe Dienste. Frag mich nach Tabelle, Torschützen, Form, Siebenmetern, Trainingszeiten, Trainerteam oder dem nächsten Spiel.`,
        sources: []
      }
    ]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teamKey]);

  // Countdown Timer Effect – rechnet bei jedem Mannschaftswechsel neu
  useEffect(() => {
    const nextMatch = matches.find(m => m.highlight && m.isoDate);
    if (!nextMatch || !nextMatch.isoDate) {
      setCountdown({ days: 0, hours: 0, minutes: 0, seconds: 0, isPast: false });
      return;
    }

    const targetDate = new Date(nextMatch.isoDate).getTime();

    const updateTimer = () => {
      const now = new Date().getTime();
      const distance = targetDate - now;

      if (distance <= 0) {
        setCountdown({ days: 0, hours: 0, minutes: 0, seconds: 0, isPast: true });
        return;
      }

      setCountdown({
        days: Math.floor(distance / (1000 * 60 * 60 * 24)),
        hours: Math.floor((distance % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60)),
        minutes: Math.floor((distance % (1000 * 60 * 60)) / (1000 * 60)),
        seconds: Math.floor((distance % (1000 * 60)) / 1000),
        isPast: false
      });
    };

    updateTimer();
    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [matches, teamKey]);

  // --- DERIVED ANALYTICS & METRICS ---

  const EMPTY_ROW = useMemo(() => ({
    rank: 0,
    team: team.info.name,
    played: 0, wins: 0, draws: 0, losses: 0,
    goalsFor: 0, goalsAgainst: 0, diff: 0, ptsPlus: 0, ptsMinus: 0,
    home: { played: 0, wins: 0, draws: 0, losses: 0, gf: 0, ga: 0, ptsPlus: 0, ptsMinus: 0 },
    away: { played: 0, wins: 0, draws: 0, losses: 0, gf: 0, ga: 0, ptsPlus: 0, ptsMinus: 0 },
    form: [], rankHistory: [], isJsg: true,
  }), [team]);

  const jsgRow = useMemo(() => standings.find(t => t.isJsg) || EMPTY_ROW, [standings, EMPTY_ROW]);
  // Tabellenausschnitt: Fenster um den eigenen Platz (immer 6 Zeilen, wenn möglich)
  const standingsExcerpt = useMemo(() => {
    const size = Math.min(6, standings.length);
    const own = jsgRow.rank || 1;
    const start = Math.min(Math.max(own - 3, 0), Math.max(standings.length - size, 0));
    return standings.slice(start, start + size);
  }, [standings, jsgRow.rank]);
  const opponentRow = useMemo(() => standings.find(t => t.rank === 4) || standings[3] || EMPTY_ROW, [standings, EMPTY_ROW]);

  // Nächstes Spiel der aktiven Mannschaft inkl. Tabellenzeile des Gegners
  const nextMatch = useMemo(() => matches.find(m => m.status === 'upcoming') ?? null, [matches]);
  const nextOpponentRow = useMemo(() => {
    if (!nextMatch) return null;
    const opponentName = nextMatch.isHome ? nextMatch.awayTeam : nextMatch.homeTeam;
    return standings.find(r => r.team === opponentName) ?? null;
  }, [nextMatch, standings]);
  const nextMatchDayNo = gameLog.length + 1;

  // Liga-Größe & Rang-Kennzahlen für die Diagramme
  const leagueSize = Math.max(standings.length, 2);
  const rankTicks = useMemo(() => Array.from({ length: leagueSize }, (_, i) => i + 1), [leagueSize]);
  const zoneEdges = useMemo(() => {
    const third = leagueSize / 3;
    return [1, 1 + third, 1 + 2 * third, leagueSize];
  }, [leagueSize]);
  const jsgRankSeries = jsgRow.rankHistory.filter(r => r > 0);
  const bestRank = jsgRankSeries.length ? Math.min(...jsgRankSeries) : 0;
  const bestRankDay = jsgRow.rankHistory.indexOf(bestRank) + 1;
  const worstRank = jsgRankSeries.length ? Math.max(...jsgRankSeries) : 0;

  // Letztes Aufeinandertreffen mit dem nächsten Gegner (für den Head-to-Head-Kasten)
  const previousMeeting = useMemo(() => {
    if (!nextOpponentRow) return null;
    const games = gameLog.filter(g => g.opponent === nextOpponentRow.team);
    return games.length ? games[games.length - 1] : null;
  }, [gameLog, nextOpponentRow]);

  // --- NEW DERIVED DATA 1: TABELLENPOSITION IM SAISONVERLAUF (ST 1 - 10) ---
  const rankTimelineData = useMemo(() => {
    let cumPtsPlus = 0;
    let cumPtsMinus = 0;
    let cumGf = 0;
    let cumGa = 0;

    const compTeamObj = compareOpponent !== 'none'
      ? standings.find(t => t.team === compareOpponent)
      : null;

    return gameLog.map((g, idx) => {
      const ptsWon = g.result === 'S' ? 2 : g.result === 'U' ? 1 : 0;
      const ptsLost = g.result === 'N' ? 2 : g.result === 'U' ? 1 : 0;
      cumPtsPlus += ptsWon;
      cumPtsMinus += ptsLost;
      cumGf += g.gf;
      cumGa += g.ga;

      const prevRank = idx > 0 ? gameLog[idx - 1].jsgRankAfter : null;
      // Positive rankDelta means moved UP in table (e.g. from 7 to 6 => +1)
      const rankDelta = prevRank !== null ? prevRank - g.jsgRankAfter : 0;

      return {
        matchDay: g.matchDay,
        shortLabel: g.shortLabel,
        date: g.date,
        jsgRank: g.jsgRankAfter,
        prevRank,
        rankDelta,
        compRank: compTeamObj ? compTeamObj.rankHistory[idx] : null,
        compName: compTeamObj ? compTeamObj.team : null,
        opponent: g.opponent,
        opponentRank: g.opponentRankAtMatch,
        isHome: g.isHome,
        scoreStr: g.isHome ? `${g.gf}:${g.ga}` : `${g.ga}:${g.gf}`,
        jsgScorePerspective: `${g.gf}:${g.ga}`,
        result: g.result,
        cumPointsStr: `${cumPtsPlus}:${cumPtsMinus}`,
        cumGoalsStr: `${cumGf}:${cumGa}`,
        cumDiff: cumGf - cumGa,
      };
    });
  }, [standings, compareOpponent, gameLog]);

  // --- NEW DERIVED DATA 2: RELATIVE SPIELSTÄRKE (POWER-INDEX) IM ZEITVERLAUF (ST 1 - 10) ---
  // Combines the LAST TWO match results (S_{t-1}, S_t) and the relative table positions of those two opponents.
  const relativeStrengthTimelineData = useMemo(() => {
    const clamp = (val, min, max) => Math.max(min, Math.min(max, val));

    // Step 1: Compute single-game opponent-adjusted performance score S_t for each matchday
    const singleScores = gameLog.map(g => {
      const goalDiff = g.gf - g.ga;
      const outcomeBonus = g.result === 'S' ? 8 : g.result === 'U' ? 0 : -8;
      // Opponent rank factor in 10-team league: #1 gives +20.25, #5/#6 ~0, #10 gives -20.25
      const opponentFactor = (5.5 - g.opponentRankAtMatch) * 4.5;
      const rawScore = 50 + (goalDiff * 2.0 + outcomeBonus) + opponentFactor;
      const singleScore = Number(clamp(rawScore, 5, 98).toFixed(1));
      // Opponent strength index on 0..100 scale (#1 = 100, #10 = 0 -> normalized 10..100)
      const opponentStrengthIdx = Math.round(((10 - g.opponentRankAtMatch) / 9) * 90 + 10);

      return {
        ...g,
        goalDiff,
        outcomeBonus,
        opponentFactor: Number(opponentFactor.toFixed(1)),
        singleScore,
        opponentStrengthIdx,
      };
    });

    // Step 2: Combine last 2 games (t-1 and t) into Relative Spielstärke RSS_t
    return singleScores.map((curr, idx) => {
      const prev = idx > 0 ? singleScores[idx - 1] : null;
      let rss;
      if (!prev) {
        rss = curr.singleScore;
      } else if (powerWeightMode === '60-40') {
        rss = Number((curr.singleScore * 0.6 + prev.singleScore * 0.4).toFixed(1));
      } else {
        rss = Number(((curr.singleScore + prev.singleScore) / 2).toFixed(1));
      }

      const prevRss = idx > 0
        ? (idx === 1
            ? singleScores[0].singleScore
            : powerWeightMode === '60-40'
            ? Number((singleScores[idx - 1].singleScore * 0.6 + singleScores[idx - 2].singleScore * 0.4).toFixed(1))
            : Number(((singleScores[idx - 1].singleScore + singleScores[idx - 2].singleScore) / 2).toFixed(1)))
        : rss;

      const rssDelta = Number((rss - prevRss).toFixed(1));

      let ratingLabel = 'Solides Liga-Mittelfeld';
      let ratingColor = 'text-blue-400';
      if (rss >= 68) {
        ratingLabel = 'Top-Form / Spitzenniveau';
        ratingColor = 'text-emerald-400';
      } else if (rss >= 52) {
        ratingLabel = 'Über Ligaschnitt';
        ratingColor = 'text-emerald-300';
      } else if (rss < 42) {
        ratingLabel = 'Formdelle / Unter Druck';
        ratingColor = 'text-amber-400';
      }

      return {
        matchDay: curr.matchDay,
        shortLabel: curr.shortLabel,
        date: curr.date,
        rss,
        rssDelta,
        singleScore: curr.singleScore,
        opponentStrengthIdx: curr.opponentStrengthIdx,
        leagueMean: 50,
        ratingLabel,
        ratingColor,
        // Current Game t details
        currGame: {
          shortLabel: curr.shortLabel,
          opponent: curr.opponent,
          opponentRank: curr.opponentRankAtMatch,
          isHome: curr.isHome,
          result: curr.result,
          score: homeScore(curr),
          goalDiff: curr.goalDiff,
          opponentFactor: curr.opponentFactor,
          singleScore: curr.singleScore,
        },
        // Previous Game t-1 details
        prevGame: prev
          ? {
              shortLabel: prev.shortLabel,
              opponent: prev.opponent,
              opponentRank: prev.opponentRankAtMatch,
              isHome: prev.isHome,
              result: prev.result,
              score: homeScore(prev),
              goalDiff: prev.goalDiff,
              opponentFactor: prev.opponentFactor,
              singleScore: prev.singleScore,
            }
          : null,
      };
    });
  }, [powerWeightMode, gameLog]);

  // Letzte beiden Spieltage für das dynamische Rechenbeispiel im Methodik-Kasten
  const exCurr = relativeStrengthTimelineData[relativeStrengthTimelineData.length - 1];
  const exPrev = relativeStrengthTimelineData[relativeStrengthTimelineData.length - 2];

  const latestPowerPoint = relativeStrengthTimelineData[relativeStrengthTimelineData.length - 1];
  const peakPowerPoint = useMemo(() => {
    return relativeStrengthTimelineData.reduce(
      (best, p) => (p.rss > best.rss ? p : best),
      relativeStrengthTimelineData[0]
    );
  }, [relativeStrengthTimelineData]);

  const offensiveRank = useMemo(() => {
    const sorted = [...standings].sort((a, b) => b.goalsFor / b.played - a.goalsFor / a.played);
    return sorted.findIndex(t => t.isJsg) + 1;
  }, [standings]);

  const defensiveRank = useMemo(() => {
    const sorted = [...standings].sort((a, b) => a.goalsAgainst / a.played - b.goalsAgainst / b.played);
    return sorted.findIndex(t => t.isJsg) + 1;
  }, [standings]);

  // Filtered Game Log for Stats Scope (Gesamt / Heim / Auswärts)
  const scopedGames = useMemo(() => {
    if (statsScope === 'home') return gameLog.filter(g => g.isHome);
    if (statsScope === 'away') return gameLog.filter(g => !g.isHome);
    return gameLog;
  }, [statsScope, gameLog]);

  const scopedMetrics = useMemo(() => {
    const count = scopedGames.length || 1;
    const wins = scopedGames.filter(g => g.result === 'S').length;
    const draws = scopedGames.filter(g => g.result === 'U').length;
    const losses = scopedGames.filter(g => g.result === 'N').length;
    const gf = scopedGames.reduce((acc, g) => acc + g.gf, 0);
    const ga = scopedGames.reduce((acc, g) => acc + g.ga, 0);
    const ptsPlus = wins * 2 + draws;
    const ptsMinus = losses * 2 + draws;
    const maxGoalsGame = scopedGames.reduce((best, g) => (g.gf > best.gf ? g : best), scopedGames[0]);
    const bestWinGame = scopedGames.reduce((best, g) => (g.gf - g.ga > best.gf - best.ga ? g : best), scopedGames[0]);
    const closeGames = scopedGames.filter(g => Math.abs(g.gf - g.ga) <= 3);
    const veryCloseGames = scopedGames.filter(g => Math.abs(g.gf - g.ga) <= 2);

    // Halftime totals
    const ht1Gf = scopedGames.reduce((acc, g) => acc + g.htGf, 0);
    const ht1Ga = scopedGames.reduce((acc, g) => acc + g.htGa, 0);
    const ht2Gf = gf - ht1Gf;
    const ht2Ga = ga - ht1Ga;

    return {
      played: scopedGames.length,
      wins,
      draws,
      losses,
      gf,
      ga,
      diff: gf - ga,
      ptsPlus,
      ptsMinus,
      avgGf: (gf / count).toFixed(1),
      avgGa: (ga / count).toFixed(1),
      winPct: Math.round((wins / count) * 100),
      ptsPerGame: (ptsPlus / count).toFixed(2),
      maxGoalsGame,
      bestWinGame,
      closeGamesCount: closeGames.length,
      veryCloseGamesCount: veryCloseGames.length,
      ht1Gf,
      ht1Ga,
      ht2Gf,
      ht2Ga,
      avgHt1Gf: (ht1Gf / count).toFixed(1),
      avgHt1Ga: (ht1Ga / count).toFixed(1),
      avgHt2Gf: (ht2Gf / count).toFixed(1),
      avgHt2Ga: (ht2Ga / count).toFixed(1),
    };
  }, [scopedGames]);

  // Game-by-Game Chart Data
  const gameTrendChartData = useMemo(() => {
    return scopedGames.map(g => ({
      ...g,
      diff: g.gf - g.ga,
      ht2Gf: g.gf - g.htGf,
      ht2Ga: g.ga - g.htGa,
      label: `${g.shortLabel} (${g.isHome ? 'H' : 'A'})`,
    }));
  }, [scopedGames]);

  // Halftime Comparison Data for Recharts
  const halftimeChartData = useMemo(() => {
    return [
      {
        half: '1. Halbzeit (01.–25. Min)',
        Tore: scopedMetrics.ht1Gf,
        Gegentore: scopedMetrics.ht1Ga,
        Diff: scopedMetrics.ht1Gf - scopedMetrics.ht1Ga,
        avgFor: Number(scopedMetrics.avgHt1Gf),
        avgAgainst: Number(scopedMetrics.avgHt1Ga),
      },
      {
        half: '2. Halbzeit (26.–50. Min)',
        Tore: scopedMetrics.ht2Gf,
        Gegentore: scopedMetrics.ht2Ga,
        Diff: scopedMetrics.ht2Gf - scopedMetrics.ht2Ga,
        avgFor: Number(scopedMetrics.avgHt2Gf),
        avgAgainst: Number(scopedMetrics.avgHt2Ga),
      },
    ];
  }, [scopedMetrics]);

  // Sorted & Filtered Players for Stats Table (Kaderdaten je Mannschaft aus den Spielberichten)
  const squad = team.squad;
  const sortedPlayers = useMemo(() => {
    let list = squad.map(p => ({
      ...p,
      avgGoals: p.games > 0 ? p.goals / p.games : 0,
      sevenMPct: p.sevenMAttempts > 0 ? (p.sevenMGoals / p.sevenMAttempts) * 100 : 0,
    }));

    if (playerSearch.trim()) {
      const q = playerSearch.toLowerCase();
      list = list.filter(
        p => p.name.toLowerCase().includes(q) || p.position.toLowerCase().includes(q)
      );
    }

    list.sort((a, b) => {
      const valA = a[playerSort.key];
      const valB = b[playerSort.key];
      if (typeof valA === 'string') {
        return playerSort.dir === 'asc'
          ? valA.localeCompare(valB)
          : valB.localeCompare(valA);
      }
      return playerSort.dir === 'asc' ? valA - valB : valB - valA;
    });

    return list;
  }, [playerSearch, playerSort, squad]);

  const topScorers = useMemo(() => {
    return [...squad]
      .filter(p => p.goals > 0)
      .sort((a, b) => b.goals - a.goals);
  }, [squad]);

  // Discipline Totals
  const disciplineTotals = useMemo(() => {
    const yellow = squad.reduce((s, p) => s + p.yellowCards, 0);
    const twoMin = squad.reduce((s, p) => s + p.twoMin, 0);
    const red = squad.reduce((s, p) => s + p.redCards, 0);
    const played = Math.max(jsgRow.played, 1);
    return {
      yellow,
      twoMin,
      red,
      twoMinPerGame: (twoMin / played).toFixed(1).replace('.', ','),
      yellowPerGame: (yellow / played).toFixed(1).replace('.', ','),
    };
  }, [squad, jsgRow.played]);

  // 7m-Teamwerte aus den Spielberichten
  const sevenMStats = useMemo(() => {
    const goals = squad.reduce((s, p) => s + p.sevenMGoals, 0);
    const attempts = squad.reduce((s, p) => s + p.sevenMAttempts, 0);
    const pct = attempts > 0 ? (goals / attempts) * 100 : 0;
    const topShooter = [...squad].filter(p => p.sevenMAttempts > 0).sort((a, b) => b.sevenMGoals - a.sevenMGoals)[0];
    // Top-5 nach Quote (mindestens 3 Versuche, damit Einzelwuerfe die Liste nicht verzerren)
    const topByQuota = squad
      .filter(p => p.sevenMAttempts >= 3)
      .map(p => ({ ...p, pct: (p.sevenMGoals / p.sevenMAttempts) * 100 }))
      .sort((a, b) => b.pct - a.pct || b.sevenMGoals - a.sevenMGoals)
      .slice(0, 5);
    return { goals, attempts, pct, topShooter, topByQuota };
  }, [squad]);

  // Dynamic Standings Table based on Total / Home / Away Switch
  const dynamicStandings = useMemo(() => {
    const mapped = standings.map(row => {
      if (tableViewMode === 'home') {
        const h = row.home;
        return {
          ...row,
          vPlayed: h.played,
          vWins: h.wins,
          vDraws: h.draws,
          vLosses: h.losses,
          vGf: h.gf,
          vGa: h.ga,
          vDiff: h.gf - h.ga,
          vPtsPlus: h.ptsPlus,
          vPtsMinus: h.ptsMinus,
        };
      }
      if (tableViewMode === 'away') {
        const a = row.away;
        return {
          ...row,
          vPlayed: a.played,
          vWins: a.wins,
          vDraws: a.draws,
          vLosses: a.losses,
          vGf: a.gf,
          vGa: a.ga,
          vDiff: a.gf - a.ga,
          vPtsPlus: a.ptsPlus,
          vPtsMinus: a.ptsMinus,
        };
      }
      return {
        ...row,
        vPlayed: row.played,
        vWins: row.wins,
        vDraws: row.draws,
        vLosses: row.losses,
        vGf: row.goalsFor,
        vGa: row.goalsAgainst,
        vDiff: row.diff,
        vPtsPlus: row.ptsPlus,
        vPtsMinus: row.ptsMinus,
      };
    });

    mapped.sort((a, b) => {
      if (b.vPtsPlus !== a.vPtsPlus) return b.vPtsPlus - a.vPtsPlus;
      if (a.vPtsMinus !== b.vPtsMinus) return a.vPtsMinus - b.vPtsMinus;
      return b.vDiff - a.vDiff;
    });

    return mapped.map((item, idx) => ({ ...item, displayRank: idx + 1 }));
  }, [standings, tableViewMode]);

  // Head-to-Head Radar & Comparison Data: JSG Ilvesheim/Ladenburg vs. Saase3 Leutershausen
  const headToHeadData = useMemo(() => {
    const jsgAvgGf = jsgRow.goalsFor / jsgRow.played; // 25.2
    const oppAvgGf = opponentRow.goalsFor / opponentRow.played; // 26.0
    const jsgAvgGa = jsgRow.goalsAgainst / jsgRow.played; // 26.4
    const oppAvgGa = opponentRow.goalsAgainst / opponentRow.played; // 22.0
    const jsgWinPct = (jsgRow.wins / jsgRow.played) * 100; // 40%
    const oppWinPct = Math.round((opponentRow.wins / opponentRow.played) * 100); // 78%

    const jsgFormPts = jsgRow.form.reduce((s, r) => s + (r === 'S' ? 2 : r === 'U' ? 1 : 0), 0); // 4/10
    const oppFormPts = opponentRow.form.reduce((s, r) => s + (r === 'S' ? 2 : r === 'U' ? 1 : 0), 0); // 8/10

    return {
      metrics: [
        {
          label: 'Tabellenplatz',
          jsgVal: `Platz ${jsgRow.rank}`,
          oppVal: `Platz ${opponentRow.rank}`,
          jsgScore: (11 - jsgRow.rank) * 10,
          oppScore: (11 - opponentRow.rank) * 10,
        },
        {
          label: 'Ø Tore / Spiel (Offensive)',
          jsgVal: `${jsgAvgGf.toFixed(1).replace('.', ',')}`,
          oppVal: `${oppAvgGf.toFixed(1).replace('.', ',')}`,
          jsgScore: Math.min(Math.round((jsgAvgGf / 32) * 100), 100),
          oppScore: Math.min(Math.round((oppAvgGf / 32) * 100), 100),
        },
        {
          label: 'Abwehrstärke (Ø Gegentore)',
          jsgVal: `${jsgAvgGa.toFixed(1).replace('.', ',')}`,
          oppVal: `${oppAvgGa.toFixed(1).replace('.', ',')}`,
          jsgScore: Math.max(Math.round(100 - ((jsgAvgGa - 15) / 20) * 100), 20),
          oppScore: Math.max(Math.round(100 - ((oppAvgGa - 15) / 20) * 100), 20),
        },
        {
          label: 'Siegquote',
          jsgVal: `${jsgWinPct}%`,
          oppVal: `${oppWinPct}%`,
          jsgScore: jsgWinPct,
          oppScore: oppWinPct,
        },
        {
          label: 'Form (Letzte 5 Spiele)',
          jsgVal: `${jsgFormPts}:6 Pkt`,
          oppVal: `${oppFormPts}:2 Pkt`,
          jsgScore: jsgFormPts * 10,
          oppScore: oppFormPts * 10,
        },
      ],
      radar: [
        { subject: 'Offensive', JSG: Math.round((jsgAvgGf / 31) * 100), Leutershausen: Math.round((oppAvgGf / 31) * 100) },
        { subject: 'Defensive', JSG: Math.round(100 - ((jsgAvgGa - 16) / 18) * 100), Leutershausen: Math.round(100 - ((oppAvgGa - 16) / 18) * 100) },
        { subject: 'Siegquote', JSG: jsgWinPct, Leutershausen: oppWinPct },
        { subject: 'Auswärts/Heim', JSG: 45, Leutershausen: 80 },
        { subject: 'Aktuelle Form', JSG: jsgFormPts * 10, Leutershausen: oppFormPts * 10 },
      ],
    };
  }, [jsgRow, opponentRow]);

  // League Offense vs Defense Benchmark Data (All 10 teams)
  const leagueBenchmarkData = useMemo(() => {
    return standings.map(t => ({
      team: t.team,
      shortName: t.team
        .replace('HSG TSG Weinheim-TV Oberflockenbach', 'Weinheim/O.')
        .replace('Saase3 Leutershausen Handball', 'Leutershausen')
        .replace('JSG Ilvesheim/Ladenburg', 'JSG Ilvesheim/Lad.')
        .replace('JSG St. Leon/Reilingen', 'St. Leon/Reil.'),
      avgFor: Number((t.goalsFor / t.played).toFixed(1)),
      avgAgainst: Number((t.goalsAgainst / t.played).toFixed(1)),
      ptsPlus: t.ptsPlus,
      rank: t.rank,
      isJsg: t.isJsg,
      isNextOpp: t.rank === 4,
    }));
  }, [standings]);

  const leagueAvgGoals = useMemo(() => {
    const totalGoals = standings.reduce((s, t) => s + t.goalsFor, 0);
    const totalGames = standings.reduce((s, t) => s + t.played, 0);
    return Number((totalGoals / totalGames).toFixed(1));
  }, [standings]);

  const filteredMatches = useMemo(() => {
    if (matchFilter === 'upcoming') return matches.filter(m => m.status === 'upcoming');
    if (matchFilter === 'completed') return matches.filter(m => m.status === 'completed');
    return matches;
  }, [matches, matchFilter]);

  const handleSortPlayers = (key) => {
    // Textspalten (Name/Position) starten aufsteigend (A-Z), Zahlenspalten absteigend (bester Wert zuerst).
    const firstDir = key === 'name' || key === 'position' ? 'asc' : 'desc';
    setPlayerSort(prev => ({
      key,
      dir: prev.key === key ? (prev.dir === 'desc' ? 'asc' : 'desc') : firstDir
    }));
  };

  // Berechnet den Statusbericht lokal aus dem Datenmodell (kein Netzwerk, kein API-Key).
  // Nach der Auswahl einer Mannschaft wird alles sofort neu berechnet:
  // Statusbericht, Zeitstempel, Vergleichsgegner, Chat und alle Filter.
  useEffect(() => {
    setLiveReport({ text: teamStatusReport(team), sources: buildStatusSources() });
    setLastSyncTime(nowLabel());
    // Vergleichsteam vorbelegen: ein Team aus dem Mittelfeld, nie die eigene Mannschaft
    const comparisonCandidates = team.standings.filter(t => !t.isJsg);
    setCompareOpponent(
      comparisonCandidates[Math.min(3, Math.max(comparisonCandidates.length - 1, 0))]?.team ??
        comparisonCandidates[0]?.team ??
        'none'
    );
    setMatchFilter('all');
    setStatsScope('all');
    setTableViewMode('all');
    setChartMetric('diff');
    setPlayerSearch('');
    setShowFormulaDetails(false);
    setChatHistory([
      {
        role: 'assistant',
        text: `Hallo! Ich beantworte Fragen zur ${team.shortName} (${team.info.category}) direkt aus den hinterlegten Ligadaten – ohne externe Dienste. Frag mich nach Tabelle, Form, nächstem Spiel oder den letzten Ergebnissen.`,
        sources: [],
      },
    ]);
    // Bei Mannschaftswechsel zurück an den Seitenanfang
    try {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      /* in Testumgebungen ohne Scroll-Unterstützung ignorieren */
    }
  }, [team]);

  const handleLiveSync = () => {
    if (isSyncing) return;
    setIsSyncing(true);

    window.setTimeout(() => {
      const nowStr = nowLabel();

      setLastSyncTime(nowStr);
      setLiveReport({ text: teamStatusReport(team), sources: buildStatusSources() });
      setIsSyncing(false);
    }, 350);
  };

  // Beantwortet Fragen rein lokal aus dem Datenmodell.
  const handleAskAssistant = (customPrompt?: string) => {
    const queryText = (customPrompt || questionInput).trim();
    if (!queryText || isAsking) return;

    if (!customPrompt) setQuestionInput('');
    setIsAsking(true);
    setChatHistory(prev => [...prev, { role: 'user', text: queryText, sources: [] }]);

    window.setTimeout(() => {
      const { text, sources } = answerQuestion(queryText, team);
      setChatHistory(prev => [...prev, { role: 'assistant', text, sources }]);
      setIsAsking(false);
    }, 250);
  };

  // Simple Markdown bold/bullet renderer for clean UI
  const renderFormattedText = (rawText) => {
    if (!rawText) return null;
    return rawText.split('\n').map((line, i) => {
      const trimmed = line.trim();
      if (!trimmed) return <div key={i} className="h-2" />;

      const parts = line.split(/(\*\*.*?\*\*)/g).map((part, idx) => {
        if (part.startsWith('**') && part.endsWith('**')) {
          return <strong key={idx} className="font-semibold text-red-500 dark:text-red-400">{part.slice(2, -2)}</strong>;
        }
        return part;
      });

      if (trimmed.startsWith('•') || trimmed.startsWith('-') || trimmed.startsWith('* ')) {
        return (
          <div key={i} className="flex items-start gap-2 pl-1 my-1">
            <span className="text-red-500 font-bold mt-0.5">•</span>
            <span className="flex-1">{parts.map(p => (typeof p === 'string' ? p.replace(/^[•\-*]\s*/, '') : p))}</span>
          </div>
        );
      }

      return <p key={i} className="my-1 leading-relaxed">{parts}</p>;
    });
  };

  const navItems = [
    { id: 'overview', label: 'Übersicht', icon: Activity },
    { id: 'live', label: 'Heute Live', icon: Zap },
    ...(team.hasTable
      ? [
          { id: 'analytics', label: 'Statistiken & Analyse', icon: BarChart3 },
          { id: 'standings', label: 'Tabelle & Liga', icon: Trophy },
        ]
      : []),
    { id: 'schedule', label: 'Spielplan & Ergebnisse', icon: Calendar },
    { id: 'squad', label: 'Kader & Torschützinnen', icon: Users },
    { id: 'livesync', label: 'Live-Sync & Quellen', icon: Sparkles },
  ];

  // Bei Mannschaften ohne Tabelle (z. B. E-Jugend) darf kein ausgeblendeter Tab aktiv bleiben.
  useEffect(() => {
    if (!team.hasTable && (activeTab === 'standings' || activeTab === 'analytics')) {
      setActiveTab('schedule');
    }
  }, [team, activeTab]);

  // Max values for horizontal SVG/Tailwind League Bar Chart
  const chartData = useMemo(() => {
    const copy = [...standings];
    if (chartMetric === 'diff') {
      copy.sort((a, b) => b.diff - a.diff);
    } else if (chartMetric === 'goalsFor') {
      copy.sort((a, b) => b.goalsFor - a.goalsFor);
    } else {
      copy.sort((a, b) => a.goalsAgainst - b.goalsAgainst);
    }
    return copy;
  }, [standings, chartMetric]);

  const maxAbsDiff = Math.max(...standings.map(s => Math.abs(s.diff)), 110);
  const maxGoals = Math.max(...standings.map(s => Math.max(s.goalsFor, s.goalsAgainst)), 350);

  // Custom Tooltip 1: Tabellenposition im Saisonverlauf (ST 1 - 10)
  const CustomRankTimelineTooltip = ({ active, payload }: { active?: boolean; payload?: any[] }) => {
    if (!active || !payload || !payload.length) return null;
    const d = payload[0].payload;
    return (
      <div className="bg-slate-900/95 text-white p-3.5 rounded-xl border border-slate-700 shadow-2xl text-xs space-y-2 min-w-[235px]">
        <div className="flex items-center justify-between gap-3 border-b border-slate-700 pb-1.5">
          <span className="font-extrabold text-red-400">{d.shortLabel} • {d.date}</span>
          {d.prevRank === null ? (
            <span className="px-1.5 py-0.5 rounded bg-blue-600/80 text-[10px] font-bold">Saisonstart</span>
          ) : d.rankDelta > 0 ? (
            <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-[10px] font-extrabold">▲ +{d.rankDelta} Pl.</span>
          ) : d.rankDelta < 0 ? (
            <span className="px-1.5 py-0.5 rounded bg-rose-600 text-[10px] font-extrabold">▼ {d.rankDelta} Pl.</span>
          ) : (
            <span className="px-1.5 py-0.5 rounded bg-slate-700 text-slate-200 text-[10px] font-bold">● ±0</span>
          )}
        </div>

        <div className="flex items-center justify-between">
          <div>
            <span className="text-slate-400 block text-[11px]">JSG Tabellenplatz</span>
            <span className="text-lg font-black text-white">Platz {d.jsgRank}</span>
          </div>
          <div className="text-right">
            <span className="text-slate-400 block text-[11px]">Kumulierte Bilanz</span>
            <span className="font-bold text-blue-300">{d.cumPointsStr} Pkt</span>
            <span className="text-slate-400 ml-1">({d.cumDiff > 0 ? `+${d.cumDiff}` : d.cumDiff})</span>
          </div>
        </div>

        {d.compRank && (
          <div className="flex items-center justify-between py-1 px-2 rounded-lg bg-blue-950/70 border border-blue-800/50 text-[11px]">
            <span className="text-blue-300 truncate max-w-[155px]">{d.compName}:</span>
            <strong className="text-blue-200">Platz {d.compRank}</strong>
          </div>
        )}

        <div className="pt-1 border-t border-slate-800 text-[11px] space-y-0.5">
          <div className="text-slate-400">Spielergebnis an {d.shortLabel} ({d.isHome ? 'Heim' : 'Auswärts'}):</div>
          <div className="flex items-center justify-between font-semibold">
            <span className="truncate pr-2">gg. #{d.opponentRank} {d.opponent}</span>
            <span className={d.result === 'S' ? 'text-emerald-400 font-extrabold' : d.result === 'U' ? 'text-amber-400 font-extrabold' : 'text-rose-400 font-extrabold'}>
              {d.scoreStr} ({d.result})
            </span>
          </div>
        </div>
      </div>
    );
  };

  // Custom Tooltip 2: Relative Spielstärke (Power-Index) im Zeitverlauf
  const CustomRelativeStrengthTooltip = ({ active, payload }: { active?: boolean; payload?: any[] }) => {
    if (!active || !payload || !payload.length) return null;
    const d = payload[0].payload;
    return (
      <div className="bg-slate-900/95 text-white p-3.5 rounded-xl border border-slate-700 shadow-2xl text-xs space-y-2.5 min-w-[270px] max-w-[320px]">
        <div className="flex items-center justify-between gap-2 border-b border-slate-700 pb-1.5">
          <span className="font-extrabold text-red-400">{d.shortLabel} • {d.date}</span>
          <span className={`font-bold text-[11px] ${d.ratingColor}`}>{d.ratingLabel}</span>
        </div>

        <div className="flex items-baseline justify-between bg-slate-800/90 px-3 py-2 rounded-lg border border-slate-700">
          <div>
            <span className="text-[10px] uppercase tracking-wider text-slate-400 block">Relative Spielstärke</span>
            <span className="text-xl font-black text-white">{fmt1(d.rss)}</span>
            <span className="text-xs text-slate-400"> / 100</span>
          </div>
          <div className="text-right">
            <span className="text-[10px] uppercase tracking-wider text-slate-400 block">Trend</span>
            <span className={`font-extrabold ${d.rssDelta > 0 ? 'text-emerald-400' : d.rssDelta < 0 ? 'text-rose-400' : 'text-slate-300'}`}>
              {d.rssDelta > 0 ? `+${fmt1(d.rssDelta)}` : fmt1(d.rssDelta)}
            </span>
          </div>
        </div>

        {/* Breakdown of the 2 contributing games */}
        <div className="space-y-1.5 text-[11px]">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Einfließende letzte 2 Spiele ({powerWeightMode === '60-40' ? 'Gewichtung 60% / 40%' : 'Gewichtung 50% / 50%'}):
          </div>

          {/* Current game t */}
          <div className="p-2 rounded-lg bg-slate-800/70 border border-slate-700/70 space-y-0.5">
            <div className="flex items-center justify-between font-bold">
              <span className="text-red-300">Aktuell ({d.currGame.shortLabel}):</span>
              <span>Einzelwert S = {fmt1(d.currGame.singleScore)}</span>
            </div>
            <div className="flex items-center justify-between text-slate-200">
              <span className="truncate pr-2">gg. <strong>#{d.currGame.opponentRank}</strong> {d.currGame.opponent}</span>
              <span className={d.currGame.result === 'S' ? 'text-emerald-400 font-bold' : d.currGame.result === 'U' ? 'text-amber-400 font-bold' : 'text-rose-400 font-bold'}>
                {d.currGame.score} ({d.currGame.result})
              </span>
            </div>
            <div className="text-[10px] text-slate-400">
              Gegner-Faktor (#{d.currGame.opponentRank}): {d.currGame.opponentFactor > 0 ? `+${d.currGame.opponentFactor}` : d.currGame.opponentFactor} Pkt
            </div>
          </div>

          {/* Previous game t-1 */}
          {d.prevGame ? (
            <div className="p-2 rounded-lg bg-slate-800/40 border border-slate-800 space-y-0.5">
              <div className="flex items-center justify-between font-semibold text-slate-300">
                <span>Vorspiel ({d.prevGame.shortLabel}):</span>
                <span>Einzelwert S = {fmt1(d.prevGame.singleScore)}</span>
              </div>
              <div className="flex items-center justify-between text-slate-300">
                <span className="truncate pr-2">gg. <strong>#{d.prevGame.opponentRank}</strong> {d.prevGame.opponent}</span>
                <span className={d.prevGame.result === 'S' ? 'text-emerald-400 font-bold' : d.prevGame.result === 'U' ? 'text-amber-400 font-bold' : 'text-rose-400 font-bold'}>
                  {d.prevGame.score} ({d.prevGame.result})
                </span>
              </div>
            </div>
          ) : (
            <div className="text-[10px] text-slate-400 italic px-1">
              1. Spieltag: Entspricht dem gegnergewichteten Auftaktwert (S₁).
            </div>
          )}
        </div>
      </div>
    );
  };

  // Custom Tooltip for Match Trend Chart
  const CustomGameTooltip = ({ active, payload }: { active?: boolean; payload?: any[] }) => {
    if (!active || !payload || !payload.length) return null;
    const g = payload[0].payload;
    return (
      <div className="bg-slate-900/95 text-white p-3.5 rounded-xl border border-slate-700 shadow-xl text-xs space-y-1.5">
        <div className="flex items-center justify-between gap-4 border-b border-slate-700 pb-1">
          <span className="font-bold text-red-400">{g.shortLabel} • {g.date}</span>
          <span className={`px-1.5 py-0.5 rounded font-bold text-[10px] ${g.result === 'S' ? 'bg-emerald-600' : 'bg-rose-600'}`}>
            {g.result === 'S' ? 'SIEG' : 'NIEDERLAGE'}
          </span>
        </div>
        <div className="font-semibold text-sm">
          {g.isHome ? `JSG vs. ${g.opponent}` : `${g.opponent} vs. JSG`}
        </div>
        <div className="grid grid-cols-2 gap-2 pt-1">
          <div>JSG-Tore: <strong className="text-emerald-400">{g.gf}</strong></div>
          <div>Gegentore: <strong className="text-rose-400">{g.ga}</strong></div>
          <div>Halbzeit 1: <strong>{g.htGf}:{g.htGa}</strong></div>
          <div>Halbzeit 2: <strong>{g.ht2Gf}:{g.ht2Ga}</strong></div>
        </div>
        <div className="text-[11px] text-slate-400 pt-0.5">
          Differenz: <strong className={g.diff >= 0 ? 'text-emerald-400' : 'text-rose-400'}>{g.diff > 0 ? `+${g.diff}` : g.diff}</strong> • {g.venue}
        </div>
      </div>
    );
  };

  // Custom Tooltip for League Scatter Plot
  const CustomScatterTooltip = ({ active, payload }: { active?: boolean; payload?: any[] }) => {
    if (!active || !payload || !payload.length) return null;
    const t = payload[0].payload;
    return (
      <div className="bg-slate-900/95 text-white p-3 rounded-xl border border-slate-700 shadow-xl text-xs space-y-1">
        <div className="font-bold text-sm text-red-400">#{t.rank} {t.team}</div>
        <div>Ø Offensive: <strong className="text-emerald-400">{t.avgFor} Tore / Spiel</strong></div>
        <div>Ø Defensive: <strong className="text-blue-300">{t.avgAgainst} Gegentore / Spiel</strong></div>
        <div>Punkte: <strong>{t.ptsPlus} Pluspunkte</strong></div>
      </div>
    );
  };

  const renderSortIcon = (colKey) => {
    if (playerSort.key !== colKey) return <ArrowUpDown className="w-3 h-3 opacity-40 inline ml-1" />;
    return playerSort.dir === 'asc'
      ? <ArrowUp className="w-3 h-3 text-red-500 inline ml-1" />
      : <ArrowDown className="w-3 h-3 text-red-500 inline ml-1" />;
  };

  return (
    <div className={darkMode ? 'dark' : ''}>
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors duration-200 font-sans">

        {/* TOP HEADER WITH CLUB COLORS (NAVY BLUE & RED ACCENTS) */}
        <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md shadow-sm">
          <div className="h-1.5 w-full bg-gradient-to-r from-blue-900 via-red-600 to-blue-800" />
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">

              {/* Brand & Team Identity */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3.5">
                  <div className="relative flex-shrink-0 w-12 h-12 rounded-xl bg-gradient-to-br from-blue-900 to-slate-900 border-2 border-red-600 flex items-center justify-center shadow-md">
                    <span className="text-white font-black text-base tracking-tighter">JSG</span>
                    <span className="absolute -bottom-1.5 -right-1.5 bg-red-600 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-md shadow">
                      {team.key.toUpperCase()}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h1 className="text-lg sm:text-xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                        {team.info.name}
                      </h1>

                      {/* Mannschafts-Auswahl im Look des Kategorie-Chips */}
                      <div className="relative inline-flex items-center">
                        <label htmlFor="team-select" className="sr-only">
                          Mannschaft auswählen
                        </label>
                        <select
                          id="team-select"
                          value={teamKey}
                          onChange={(e) => setTeamKey(e.target.value)}
                          title={team.info.league}
                          className="appearance-none text-xs font-semibold rounded-full bg-red-100 text-red-800 dark:bg-red-950/80 dark:text-red-300 border border-red-200 dark:border-red-800/60 pl-2.5 pr-6 py-0.5 cursor-pointer focus:outline-none focus:ring-2 focus:ring-red-500"
                        >
                          {TEAM_OPTIONS.map(o => (
                            <option key={o.key} value={o.key} className="text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900">
                              {o.label}
                            </option>
                          ))}
                        </select>
                        <ChevronDown className="w-3 h-3 absolute right-2 pointer-events-none text-red-700 dark:text-red-300" />
                      </div>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {team.info.league}
                    </p>
                    {syncNote && (
                      <p className="text-[11px] text-emerald-600 dark:text-emerald-400 mt-0.5">{syncNote}</p>
                    )}
                  </div>
                </div>

                {/* Mobile: Aktualisieren + Theme Toggle + dezent Datenstand */}
                <div className="lg:hidden flex flex-col items-end gap-1">
                  <div className="flex items-center gap-2">
                    <button
                      onClick={handleRefresh}
                      disabled={isSyncing}
                      className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-60 text-white text-xs font-bold transition"
                      aria-label="Daten aktualisieren"
                    >
                      <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
                    </button>
                    <button
                      onClick={() => setDarkMode(!darkMode)}
                      className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition"
                      aria-label="Design wechseln"
                    >
                      {darkMode ? <Sun className="w-5 h-5 text-amber-400" /> : <Moon className="w-5 h-5" />}
                    </button>
                  </div>
                  <span
                    className="text-[10px] text-slate-400 dark:text-slate-500 whitespace-nowrap"
                    title="handball4all-Snapshot – über „Aktualisieren“ wird der neueste Stand geladen; zusätzlich läuft täglich ein automatischer Abgleich."
                  >
                    Stand: {formatFetchedAt(SNAPSHOT_INFO.fetchedAt)}
                  </span>
                </div>
              </div>

              {/* Theme-Umschalter (Desktop) + Aktualisieren */}
              <div className="flex items-center justify-end gap-2">
                <div className="hidden lg:flex flex-col items-end gap-1">
                  <button
                    onClick={handleRefresh}
                    disabled={isSyncing}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-60 text-white text-xs font-bold transition cursor-pointer shadow-sm"
                    title="Neuesten Datenstand von GitHub laden – frühestens alle 15 Minuten (zusätzlich täglich automatisch)"
                  >
                    <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
                    <span>{isSyncing ? 'Aktualisiere…' : 'Aktualisieren'}</span>
                  </button>
                  <span
                    className="text-[10px] text-slate-400 dark:text-slate-500 whitespace-nowrap"
                    title="handball4all-Snapshot – über „Aktualisieren“ wird der neueste Stand geladen; zusätzlich läuft täglich ein automatischer Abgleich."
                  >
                    Stand: {formatFetchedAt(SNAPSHOT_INFO.fetchedAt)}
                  </span>
                </div>
                <button
                  onClick={() => setDarkMode(!darkMode)}
                  className="hidden lg:inline-flex p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 transition cursor-pointer"
                  title={darkMode ? 'Zum hellen Design wechseln' : 'Zum dunklen Design wechseln'}
                >
                  {darkMode ? <Sun className="w-5 h-5 text-amber-400" /> : <Moon className="w-5 h-5" />}
                </button>
              </div>

            </div>

            {/* Navigation Tabs */}
            <nav className="mt-4 flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
              {navItems.map(item => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => setActiveTab(item.id)}
                    className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap transition cursor-pointer ${
                      active
                        ? 'bg-blue-900 text-white dark:bg-blue-700 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <Icon className={`w-4 h-4 ${active ? 'text-red-400' : ''}`} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        </header>

        {/* MAIN CONTENT CONTAINER */}
        <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">

          {/* ========================================== */}
          {/* TAB 1: ÜBERSICHT (OVERVIEW)                */}
          {/* ========================================== */}
          {activeTab === 'overview' && (
            <div className="space-y-6">

              {/* Prominenter Live-Hinweis: heute spielen JSG-Mannschaften */}
              {todayGames.length > 0 && (
                <button
                  onClick={() => setActiveTab('live')}
                  className="w-full text-left rounded-2xl p-4 sm:p-5 bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 text-white shadow-lg transition cursor-pointer"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4">
                    <div className="flex items-center gap-3 flex-1 min-w-0">
                      <span className="relative flex h-3.5 w-3.5 flex-shrink-0">
                        {liveNow && (
                          <span className="absolute inline-flex h-full w-full rounded-full bg-white opacity-60 animate-ping" />
                        )}
                        <span className={`relative inline-flex h-3.5 w-3.5 rounded-full ${liveNow ? 'bg-white' : 'bg-red-200'}`} />
                      </span>
                      <div className="min-w-0">
                        <div className="text-base sm:text-lg font-extrabold leading-tight">
                          {liveNow ? 'Jetzt live dabei!' : 'Heute ist Spieltag der JSG'}
                        </div>
                        <div className="text-xs sm:text-sm text-red-100 truncate">
                          {todayGames
                            .map((g) => `${g.teamLabel} ${g.time ? '· ' + g.time + ' Uhr' : ''} – ${g.isHome ? g.guest : g.home}`)
                            .join('  |  ')}
                        </div>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1.5 self-start sm:self-center px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-bold whitespace-nowrap transition">
                      <Zap className="w-4 h-4" />
                      Zum Live-Ticker
                    </span>
                  </div>
                </button>
              )}

              {/* Top KPI Cards Grid (Enhanced with Form, Relative Strength & Shot Efficiency) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {/* Rank & Form Card */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm relative overflow-hidden">
                  <div className="absolute top-0 right-0 w-24 h-24 bg-blue-600/10 rounded-bl-full -mr-4 -mt-4" />
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Tabellenplatz & Form
                    </span>
                    <div className="p-2 rounded-lg bg-blue-50 dark:bg-blue-950/80 text-blue-700 dark:text-blue-300">
                      <Trophy className="w-5 h-5" />
                    </div>
                  </div>
                  <div className="mt-2.5 flex items-baseline gap-2">
                    <span className="text-3xl font-black text-slate-900 dark:text-white">Platz {jsgRow.rank}</span>
                    <span className="text-sm font-medium text-slate-500 dark:text-slate-400">von {standings.length}</span>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between">
                    <span className="text-xs text-slate-500 dark:text-slate-400">Form ({jsgRow.form.length} Sp.):</span>
                    <FormBadges formArray={jsgRow.form} />
                  </div>
                </div>

                {/* Points & Win Rate Card */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm relative overflow-hidden">
                  <div className="absolute top-0 right-0 w-24 h-24 bg-red-600/10 rounded-bl-full -mr-4 -mt-4" />
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Bilanz & Punkte
                    </span>
                    <div className="p-2 rounded-lg bg-red-50 dark:bg-red-950/80 text-red-600 dark:text-red-400">
                      <Award className="w-5 h-5" />
                    </div>
                  </div>
                  <div className="mt-2.5 flex items-baseline gap-2">
                    <span className="text-3xl font-black text-slate-900 dark:text-white">
                      {jsgRow.ptsPlus}:{jsgRow.ptsMinus}
                    </span>
                    <span className="text-sm font-semibold text-red-600 dark:text-red-400">{Math.round((jsgRow.wins / Math.max(jsgRow.played, 1)) * 100)}% Siege</span>
                  </div>
                  <p className="mt-2.5 text-xs text-slate-500 dark:text-slate-400">
                    {jsgRow.wins} Siege • {jsgRow.draws} Remis • {jsgRow.losses} Niederlagen ({jsgRow.goalsFor}:{jsgRow.goalsAgainst} Tore)
                  </p>
                </div>

                {/* Relative Spielstärke (Power-Index) KPI Card */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm relative overflow-hidden">
                  <div className="absolute top-0 right-0 w-24 h-24 bg-emerald-500/10 rounded-bl-full -mr-4 -mt-4" />
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Relative Spielstärke
                    </span>
                    <div className="p-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/80 text-emerald-600 dark:text-emerald-400">
                      <Gauge className="w-5 h-5" />
                    </div>
                  </div>
                  <div className="mt-2.5 flex items-baseline gap-2">
                    <span className="text-3xl font-black text-slate-900 dark:text-white">
                      {fmt1(latestPowerPoint.rss)}
                    </span>
                    <span className="text-sm font-semibold text-emerald-600 dark:text-emerald-400">/ 100 Pkt</span>
                  </div>
                  <p className="mt-2.5 text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                    Über Ligaschnitt (50) • Aus letzten 2 Sp. & Gegnerplatz
                  </p>
                </div>

                {/* Offensive & 7-Meter Efficiency Card */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm relative overflow-hidden">
                  <div className="absolute top-0 right-0 w-24 h-24 bg-indigo-500/10 rounded-bl-full -mr-4 -mt-4" />
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Offensiv-Power & 7m
                    </span>
                    <div className="p-2 rounded-lg bg-indigo-50 dark:bg-indigo-950/80 text-indigo-600 dark:text-indigo-400">
                      <Flame className="w-5 h-5" />
                    </div>
                  </div>
                  <div className="mt-2.5 flex items-baseline gap-2">
                    <span className="text-3xl font-black text-slate-900 dark:text-white">
                      {fmt1(jsgRow.goalsFor / Math.max(jsgRow.played, 1))}
                    </span>
                    <span className="text-sm font-medium text-slate-500 dark:text-slate-400">Ø Tore / Spiel</span>
                  </div>
                  <p className="mt-2.5 text-xs text-slate-500 dark:text-slate-400">
                    {team.hasSquad && (
                      <>
                        7m-Quote: <strong className="text-slate-800 dark:text-slate-200">75,6%</strong> (34/45) •{' '}
                      </>
                    )}
                    {offensiveRank}. beste Offensive der Liga
                  </p>
                </div>
              </div>

              {/* NEXT MATCH COUNTDOWN HERO + HEAD-TO-HEAD QUICK PREVIEW */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

                {/* Next Match Highlight Widget (2 cols) */}
                <div className="lg:col-span-2 rounded-2xl bg-gradient-to-br from-blue-950 via-slate-900 to-blue-900 text-white p-6 sm:p-7 shadow-lg border border-blue-800/60 relative overflow-hidden flex flex-col justify-between">
                  <div className="absolute -right-12 -bottom-12 w-56 h-56 rounded-full bg-red-600/15 blur-2xl pointer-events-none" />

                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-red-600 text-white shadow">
                        <Clock className="w-3.5 h-3.5" />
                        {nextMatch ? `Spieltag ${nextMatchDayNo} • ${nextMatch.isHome ? 'Heimspiel' : 'Auswärtsspiel'}` : 'Kein Spiel angesetzt'}
                      </span>
                      <button
                        onClick={() => setActiveTab('analytics')}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-red-300 hover:text-white bg-white/10 px-3 py-1 rounded-full transition cursor-pointer"
                      >
                        <Swords className="w-3.5 h-3.5" /> Zum Head-to-Head & Verlaufs-Check
                      </button>
                    </div>

                    <div className="my-5 grid grid-cols-1 sm:grid-cols-7 items-center gap-4 bg-white/5 backdrop-blur-sm rounded-2xl p-4 sm:p-5 border border-white/10">
                      <div className="sm:col-span-3 text-center sm:text-left">
                        <span className="text-xs uppercase tracking-wider text-blue-300 font-semibold">
                          Heim
                          {nextOpponentRow && nextMatch?.isHome === false
                            ? ` • Platz ${nextOpponentRow.rank} (${nextOpponentRow.ptsPlus}:${nextOpponentRow.ptsMinus} Pkt | Ø ${fmt1(nextOpponentRow.goalsFor / Math.max(nextOpponentRow.played, 1))} Tore)`
                            : ''}
                        </span>
                        <h3 className="text-lg sm:text-xl font-extrabold mt-0.5 leading-snug">
                          {nextMatch ? nextMatch.homeTeam : '–'}
                        </h3>
                      </div>

                      <div className="sm:col-span-1 flex flex-col items-center justify-center">
                        <span className="px-3 py-1 rounded-lg bg-red-600/90 text-white font-black text-sm tracking-widest">
                          VS
                        </span>
                      </div>

                      <div className="sm:col-span-3 text-center sm:text-right">
                        <span className="text-xs uppercase tracking-wider text-red-300 font-semibold">
                          Gast
                          {nextOpponentRow && nextMatch?.isHome === true
                            ? ` • Platz ${nextOpponentRow.rank} (${nextOpponentRow.ptsPlus}:${nextOpponentRow.ptsMinus} Pkt | Ø ${fmt1(nextOpponentRow.goalsFor / Math.max(nextOpponentRow.played, 1))} Tore)`
                            : ''}
                        </span>
                        <h3 className="text-lg sm:text-xl font-extrabold mt-0.5 text-white leading-snug">
                          {nextMatch ? nextMatch.awayTeam : team.info.name}
                        </h3>
                      </div>
                    </div>
                  </div>

                  {/* Countdown & Venue Footer */}
                  <div className="mt-2 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                    <div className="space-y-1.5 text-sm text-blue-100">
                      <div className="flex items-center gap-2 font-semibold text-white">
                        <Calendar className="w-4 h-4 text-red-400 flex-shrink-0" />
                        <span>{nextMatch ? `${nextMatch.dateStr} • Anpfiff: ${nextMatch.timeStr}` : 'Termin folgt'}</span>
                      </div>
                      <div className="flex items-center gap-2 text-blue-200 text-xs sm:text-sm">
                        <MapPin className="w-4 h-4 text-red-400 flex-shrink-0" />
                        <span>{nextMatch?.venue ?? '–'}</span>
                        <a
                          href={`https://www.google.com/maps/search/?api=1&query=${nextMatch?.mapsQuery ?? ''}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-semibold text-red-300 hover:text-white underline ml-1"
                        >
                          Route <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </div>

                    {/* Live Countdown Boxes */}
                    {!countdown.isPast ? (
                      <div className="flex items-center gap-2 self-start sm:self-auto">
                        {[
                          { label: 'Tage', val: countdown.days },
                          { label: 'Std', val: countdown.hours },
                          { label: 'Min', val: countdown.minutes },
                          { label: 'Sek', val: countdown.seconds },
                        ].map((unit, idx) => (
                          <div
                            key={idx}
                            className="w-14 sm:w-16 bg-slate-950/70 border border-blue-700/50 rounded-xl py-2 px-1 text-center shadow-inner"
                          >
                            <div className="text-lg sm:text-xl font-black text-white tabular-nums">
                              {String(unit.val).padStart(2, '0')}
                            </div>
                            <div className="text-[10px] uppercase tracking-wider text-blue-300 font-semibold">
                              {unit.label}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="px-3.5 py-2 rounded-xl bg-emerald-600/30 border border-emerald-400/40 text-xs font-semibold text-emerald-200">
                        Spieltag erreicht – Ergebnisse im Tab „Live-Sync & Quellen“
                      </div>
                    )}
                  </div>
                </div>

                {/* Quick Analytics Snapshot & Top-Scorers Widget */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3 mb-4">
                      <h2 className="font-bold text-base flex items-center gap-2">
                        <Medal className="w-5 h-5 text-red-600" />
                        {team.hasSquad ? 'Top-Torschützinnen & Team' : 'Letzte Ergebnisse'}
                      </h2>
                      <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-blue-100 text-blue-900 dark:bg-blue-950 dark:text-blue-200">
                        {team.hasSquad ? `${jsgRow.goalsFor} Tore` : `${gameLog.length} Spiele`}
                      </span>
                    </div>

                    <div className="space-y-2.5">
                      {!team.hasSquad && matches.filter(m => m.status === 'completed').slice(0, 3).map(m => (
                        <div
                          key={m.id}
                          className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-700/60"
                        >
                          <div className="min-w-0">
                            <div className="text-xs sm:text-sm font-bold truncate">
                              {m.isHome ? m.awayTeam : m.homeTeam}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">{m.dateStr}</div>
                          </div>
                          <span
                            className={`text-sm font-black tabular-nums ${scoreTextClasses(
                              m.resultType ?? 'neutral',
                              false
                            )}`}
                          >
                            {m.score}
                          </span>
                        </div>
                      ))}
                      {team.hasSquad && topScorers.slice(0, 3).map((p, idx) => (
                        <div
                          key={p.id}
                          className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-700/60"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className={`w-6 h-6 rounded-lg text-xs font-black flex items-center justify-center text-white ${
                                idx === 0 ? 'bg-amber-500' : idx === 1 ? 'bg-slate-400' : 'bg-amber-700'
                              }`}
                            >
                              {idx + 1}
                            </span>
                            <div className="truncate">
                              <div className="text-xs sm:text-sm font-bold truncate">{p.name}</div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {p.fieldGoals} Feld • {p.sevenMGoals} 7m
                              </div>
                            </div>
                          </div>
                          <div className="text-right flex-shrink-0">
                            <span className="text-sm font-black text-red-600 dark:text-red-400">{p.goals}</span>
                            <span className="text-[10px] text-slate-500 block">
                              Ø {(p.goals / p.games).toFixed(1).replace('.', ',')}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>

                    {team.info.coaches.length > 0 && (
                      <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 flex justify-between">
                        <span>Trainerinnen:</span>
                        <strong className="text-slate-800 dark:text-slate-200">{team.info.coaches.join(' & ')}</strong>
                      </div>
                    )}
                  </div>

                  <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                    <button
                      onClick={() => setActiveTab('analytics')}
                      className="text-xs font-bold text-red-600 dark:text-red-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      Alle Saison-Charts öffnen <ChevronRight className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => setActiveTab('squad')}
                      className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      Kader-Tabelle
                    </button>
                  </div>
                </div>
              </div>

              {/* NEW COMPACT DUAL TIME-SERIES PREVIEW ON OVERVIEW TAB */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Preview Card A: Tabellenplatz-Verlauf (ST 1 - 10) */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm">
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <div>
                      <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700 dark:text-blue-400">
                        Saisonverlauf • Spieltag 1 – {gameLog.length}
                      </span>
                      <h2 className="text-base sm:text-lg font-extrabold flex items-center gap-2">
                        <LineChartIcon className="w-5 h-5 text-red-600" />
                        Tabellenposition im Zeitverlauf
                      </h2>
                    </div>
                    <button
                      onClick={() => setActiveTab('analytics')}
                      className="text-xs font-bold px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-red-50 dark:hover:bg-red-950/50 text-red-600 dark:text-red-400 transition cursor-pointer"
                    >
                      Detail-Analyse →
                    </button>
                  </div>

                  <div className="h-52 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={rankTimelineData} margin={{ top: 10, right: 14, left: -20, bottom: 0 }}>
                        <ReferenceArea y1={zoneEdges[0]} y2={zoneEdges[1]} fill="#10b981" fillOpacity={0.07} />
                        <ReferenceArea y1={zoneEdges[1]} y2={zoneEdges[2]} fill="#3b82f6" fillOpacity={0.05} />
                        <ReferenceArea y1={zoneEdges[2]} y2={zoneEdges[3]} fill="#ef4444" fillOpacity={0.06} />
                        <CartesianGrid strokeDasharray="3 3" stroke={darkMode ? '#1e293b' : '#e2e8f0'} />
                        <XAxis
                          dataKey="shortLabel"
                          tick={{ fontSize: 11, fill: darkMode ? '#94a3b8' : '#475569', fontWeight: 600 }}
                        />
                        <YAxis
                          reversed={true}
                          domain={[1, leagueSize]}
                          ticks={rankTicks}
                          tick={{ fontSize: 11, fill: darkMode ? '#94a3b8' : '#475569' }}
                        />
                        <Tooltip content={<CustomRankTimelineTooltip />} />
                        <Legend wrapperStyle={{ fontSize: '11px' }} />
                        {compareOpponent !== 'none' && (
                          <Line
                            type="monotone"
                            dataKey="compRank"
                            name={rankTimelineData[0]?.compName ?? 'Vergleich'}
                            stroke="#2563eb"
                            strokeWidth={2}
                            strokeDasharray="5 4"
                            dot={{ r: 3, fill: '#2563eb' }}
                            activeDot={{ r: 5 }}
                          />
                        )}
                        <Line
                          type="monotone"
                          dataKey="jsgRank"
                          name={team.shortName}
                          stroke="#dc2626"
                          strokeWidth={3}
                          dot={{ r: 4.5, fill: '#dc2626', stroke: '#ffffff', strokeWidth: 1.5 }}
                          activeDot={{ r: 6.5 }}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="mt-2 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span>
                      Bestwert: <strong className="text-slate-800 dark:text-slate-200">Platz {bestRank} (ST {bestRankDay})</strong>
                    </span>
                    <span>
                      Aktuell auf <strong className="text-red-600 dark:text-red-400">Platz {jsgRow.rank} (ST {gameLog.length})</strong>
                    </span>
                  </div>
                </div>

                {/* Preview Card B: Relative Spielstärke (Power-Index ST 1 - 10) */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm">
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <div>
                      <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                        Letzte 2 Ergebnisse + Gegner-Tabellenplatz
                      </span>
                      <h2 className="text-base sm:text-lg font-extrabold flex items-center gap-2">
                        <Gauge className="w-5 h-5 text-blue-700 dark:text-blue-400" />
                        Relative Spielstärke (Power-Index)
                      </h2>
                    </div>
                    <button
                      onClick={() => setActiveTab('analytics')}
                      className="text-xs font-bold px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-blue-950/50 text-blue-700 dark:text-blue-300 transition cursor-pointer"
                    >
                      Formel & Details →
                    </button>
                  </div>

                  <div className="h-52 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={relativeStrengthTimelineData} margin={{ top: 10, right: 14, left: -20, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke={darkMode ? '#1e293b' : '#e2e8f0'} />
                        <XAxis
                          dataKey="shortLabel"
                          tick={{ fontSize: 11, fill: darkMode ? '#94a3b8' : '#475569', fontWeight: 600 }}
                        />
                        <YAxis
                          domain={[0, 100]}
                          ticks={[0, 25, 50, 75, 100]}
                          tick={{ fontSize: 11, fill: darkMode ? '#94a3b8' : '#475569' }}
                        />
                        <Tooltip content={<CustomRelativeStrengthTooltip />} />
                        <ReferenceLine y={50} stroke="#64748b" strokeDasharray="4 4" />
                        <Bar
                          dataKey="opponentStrengthIdx"
                          name="Gegnerstärke"
                          fill={darkMode ? '#334155' : '#cbd5e1'}
                          fillOpacity={0.55}
                          maxBarSize={22}
                          radius={[4, 4, 0, 0]}
                        />
                        <Line
                          type="monotone"
                          dataKey="rss"
                          name="Relative Spielstärke"
                          stroke="#1d4ed8"
                          strokeWidth={3}
                          dot={{ r: 4.5, fill: '#dc2626', stroke: '#ffffff', strokeWidth: 1.5 }}
                          activeDot={{ r: 6.5 }}
                        />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="mt-2 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span>Ligaschnitt: <strong>50,0</strong> • Peak: <strong className="text-emerald-600">{fmt1(peakPowerPoint.rss)} ({peakPowerPoint.shortLabel})</strong></span>
                    <span>Aktuell ({latestPowerPoint.shortLabel}): <strong className="text-blue-700 dark:text-blue-400">{fmt1(latestPowerPoint.rss)} / 100</strong></span>
                  </div>
                </div>
              </div>

              {/* MINI SEASON GOAL TREND PREVIEW + COMPACT TABLE */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">

                {/* Compact Standings Snapshot (7 cols) */}
                <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm">
                  <div className="flex items-center justify-between mb-4">
                    <div>
                      <h2 className="text-base sm:text-lg font-bold flex items-center gap-2">
                        <Trophy className="w-5 h-5 text-blue-700 dark:text-blue-400" />
                        Tabellenausschnitt {team.shortName}
                      </h2>
                    </div>
                    <button
                      onClick={() => setActiveTab('standings')}
                      className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition cursor-pointer"
                    >
                      Heim / Auswärts / Gesamt
                    </button>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs sm:text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                          <th className="py-2.5 px-2 font-semibold">Pl.</th>
                          <th className="py-2.5 px-2 font-semibold">Mannschaft</th>
                          <th className="py-2.5 px-2 font-semibold text-center">Sp.</th>
                          <th className="py-2.5 px-2 font-semibold text-center">Tore</th>
                          <th className="py-2.5 px-2 font-semibold text-center hidden sm:table-cell">Form</th>
                          <th className="py-2.5 px-2 font-semibold text-right">Pkt.</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                        {standingsExcerpt.map(row => (
                          <tr
                            key={row.rank}
                            className={
                              row.isJsg
                                ? 'bg-red-50/90 dark:bg-red-950/40 font-bold text-slate-900 dark:text-white'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                            }
                          >
                            <td className="py-2.5 px-2">
                              <span
                                className={`inline-flex items-center justify-center w-6 h-6 rounded-md text-xs font-bold ${
                                  row.isJsg
                                    ? 'bg-red-600 text-white'
                                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                {row.rank}
                              </span>
                            </td>
                            <td className="py-2.5 px-2">
                              <div className="flex items-center gap-2">
                                <span className="truncate max-w-[180px]">{row.team}</span>
                                {row.isJsg && (
                                  <span className="hidden md:inline-block text-[10px] px-1.5 py-0.5 rounded bg-blue-900 text-white uppercase">
                                    JSG
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-2.5 px-2 text-center">{row.played}</td>
                            <td className="py-2.5 px-2 text-center tabular-nums">
                              {row.goalsFor}:{row.goalsAgainst}
                            </td>
                            <td className="py-2.5 px-2 text-center hidden sm:table-cell">
                              <FormBadges formArray={row.form} />
                            </td>
                            <td className="py-2.5 px-2 text-right font-bold tabular-nums">
                              {row.ptsPlus}:{row.ptsMinus}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Latest Verified Results & Quick Heim/Auswärts Split (5 cols) */}
                <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between mb-4">
                      <h2 className="text-base sm:text-lg font-bold flex items-center gap-2">
                        <FileText className="w-5 h-5 text-red-600" />
                        Letzte Ergebnisse
                      </h2>
                      <button
                        onClick={() => setActiveTab('schedule')}
                        className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        Alle {matches.length} Spiele
                      </button>
                    </div>

                    <div className="space-y-2.5">
                      {matches
                        .filter(m => m.status === 'completed')
                        .slice(0, 4)
                        .map(match => (
                          <div
                            key={match.id}
                            className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                                <span>{match.dateStr}</span>
                                <span>•</span>
                                <span>{match.isHome ? 'Heim' : 'Auswärts'}</span>
                                {match.htScore && <span>• {match.htScore}</span>}
                              </div>
                              <div className="text-xs sm:text-sm font-semibold truncate mt-0.5">
                                {match.homeTeam} – {match.awayTeam}
                              </div>
                            </div>
                            <span
                              className={`px-2.5 py-1 rounded-lg text-xs font-extrabold tabular-nums flex-shrink-0 ${scorePillClasses(
                                match.resultType
                              )}`}
                            >
                              {match.score}
                            </span>
                          </div>
                        ))}
                    </div>
                  </div>

                  <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-2 text-xs">
                    <div className="p-2 rounded-lg bg-blue-50/70 dark:bg-blue-950/40">
                      <span className="text-slate-500 dark:text-slate-400 block">Heimbilanz ({jsgRow.home.played} Sp.)</span>
                      <strong className="text-blue-900 dark:text-blue-200">{jsgRow.home.ptsPlus}:{jsgRow.home.ptsMinus} Pkt • {jsgRow.home.gf}:{jsgRow.home.ga} Tore</strong>
                    </div>
                    <div className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800/80">
                      <span className="text-slate-500 dark:text-slate-400 block">Auswärtsbilanz ({jsgRow.away.played} Sp.)</span>
                      <strong className="text-slate-800 dark:text-slate-200">{jsgRow.away.ptsPlus}:{jsgRow.away.ptsMinus} Pkt • {jsgRow.away.gf}:{jsgRow.away.ga} Tore</strong>
                    </div>
                  </div>
                </div>
              </div>

              {/* TRAINING SCHEDULE QUICK CARDS ON OVERVIEW */}
              <div id="training-section" className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                  <h2 className="text-base sm:text-lg font-bold flex items-center gap-2">
                    <MapPin className="w-5 h-5 text-red-600" />
                    Wöchentliche Trainingszeiten & Hallen
                  </h2>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {team.info.coaches.length > 0 && (
                      <>Trainerteam: <strong>{team.info.coaches.join(' & ')}</strong></>
                    )}
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {team.training.map(t => (
                    <div
                      key={t.day}
                      className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60 flex items-center justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded text-[11px] font-extrabold uppercase bg-blue-900 text-white">
                            {t.day}
                          </span>
                          <span className="text-sm font-extrabold">{t.time}</span>
                        </div>
                        <div className="text-xs text-slate-600 dark:text-slate-300 mt-1 font-medium">
                          {t.venue} • <span className="text-slate-500">{t.address}</span>
                        </div>
                      </div>
                      <a
                        href={t.mapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-2 rounded-xl text-xs font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-red-500 text-blue-900 dark:text-blue-300 inline-flex items-center gap-1 flex-shrink-0 transition"
                      >
                        <Navigation className="w-3.5 h-3.5 text-red-600" /> Maps
                      </a>
                    </div>
                  ))}
                </div>
              </div>

              {/* NEXT HOME MATCHDAY: ALLE MANNSCHAFTEN AN EINEM TAG */}
              {homeMatchday && (
                <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                    <h2 className="text-base sm:text-lg font-bold flex items-center gap-2">
                      <Calendar className="w-5 h-5 text-red-600" />
                      Nächster Heimspieltag: {homeMatchday.dateStr}
                    </h2>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {homeMatchday.games.length} Mannschaft{homeMatchday.games.length === 1 ? '' : 'en'} der JSG spielen zu Hause
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {homeMatchday.games.map(g => (
                      <div
                        key={g.teamKey}
                        className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60 flex items-center gap-3"
                      >
                        <span className="px-2.5 py-1 rounded-lg text-xs font-extrabold bg-red-600 text-white tabular-nums flex-shrink-0">
                          {g.time}
                        </span>
                        <div className="min-w-0">
                          <div className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                            {g.teamLabel} <span className="font-medium text-slate-500 dark:text-slate-400">gegen</span> {g.opponent}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 truncate flex items-center gap-1 mt-0.5">
                            <MapPin className="w-3 h-3 text-red-500 flex-shrink-0" />
                            {g.venue || 'Halle noch offen'} · {g.league}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Weitere kommende Heimspiele der übrigen Mannschaften */}
                  {upcomingHomeGames.filter(g => !homeMatchday.games.some(x => x.teamKey === g.teamKey)).length > 0 && (
                    <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">
                        Weitere kommende Heimspiele (chronologisch)
                      </h3>
                      <div className="space-y-2">
                        {upcomingHomeGames
                          .filter(g => !homeMatchday.games.some(x => x.teamKey === g.teamKey))
                          .map(g => (
                            <div key={g.teamKey} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm">
                              <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 font-bold tabular-nums text-slate-700 dark:text-slate-300 flex-shrink-0">
                                {g.dateStr} • {g.time}
                              </span>
                              <span className="font-bold text-slate-900 dark:text-white">{g.teamLabel}</span>
                              <span className="text-slate-500 dark:text-slate-400">
                                gegen {g.opponent} · {g.venue || 'Halle offen'}
                              </span>
                            </div>
                          ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* INTERACTIVE LEAGUE COMPARISON BAR CHART */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                  <div>
                    <h2 className="text-base sm:text-lg font-bold flex items-center gap-2">
                      <TrendingUp className="w-5 h-5 text-red-600" />
                      Liga-Leistungsvergleich aller {standings.length} Teams
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                      Direkter Vergleich nach Tordifferenz, Angriff und Abwehr
                    </p>
                  </div>

                  <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1 self-start">
                    {[
                      { id: 'diff', label: 'Tordifferenz' },
                      { id: 'goalsFor', label: 'Offensive (Tore)' },
                      { id: 'goalsAgainst', label: 'Defensive (Gegentore)' },
                    ].map(tab => (
                      <button
                        key={tab.id}
                        onClick={() => setChartMetric(tab.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                          chartMetric === tab.id
                            ? 'bg-white dark:bg-slate-900 text-blue-900 dark:text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-3">
                  {chartData.map((team, idx) => {
                    if (chartMetric === 'diff') {
                      const pct = Math.min(Math.abs(team.diff) / maxAbsDiff, 1) * 50;
                      const isPositive = team.diff >= 0;
                      return (
                        <div
                          key={team.team}
                          className={`p-2.5 rounded-xl transition ${
                            team.isJsg
                              ? 'bg-red-50/90 dark:bg-red-950/30 border border-red-300 dark:border-red-800/70'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <div className="flex items-center justify-between text-xs sm:text-sm mb-1.5">
                            <span className={`truncate pr-2 ${team.isJsg ? 'font-extrabold text-red-700 dark:text-red-300' : 'font-medium'}`}>
                              {idx + 1}. {team.team}
                            </span>
                            <span className={`font-bold tabular-nums ${isPositive ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                              {team.diff > 0 ? `+${team.diff}` : team.diff} ({team.goalsFor}:{team.goalsAgainst})
                            </span>
                          </div>
                          <div className="relative h-3.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                            <div className="absolute left-1/2 top-0 bottom-0 w-0.5 bg-slate-300 dark:bg-slate-600 z-10" />
                            {isPositive ? (
                              <div
                                style={{ left: '50%', width: `${pct}%` }}
                                className={`absolute top-0 bottom-0 rounded-r-full transition-all duration-500 ${
                                  team.isJsg ? 'bg-red-600' : 'bg-emerald-500'
                                }`}
                              />
                            ) : (
                              <div
                                style={{ left: `${50 - pct}%`, width: `${pct}%` }}
                                className={`absolute top-0 bottom-0 rounded-l-full transition-all duration-500 ${
                                  team.isJsg ? 'bg-red-600' : 'bg-blue-800 dark:bg-blue-600'
                                }`}
                              />
                            )}
                          </div>
                        </div>
                      );
                    }

                    const val = chartMetric === 'goalsFor' ? team.goalsFor : team.goalsAgainst;
                    const perGame = (val / team.played).toFixed(1).replace('.', ',');
                    const widthPct = Math.min((val / maxGoals) * 100, 100);

                    return (
                      <div
                        key={team.team}
                        className={`p-2.5 rounded-xl transition ${
                          team.isJsg
                            ? 'bg-red-50/90 dark:bg-red-950/30 border border-red-300 dark:border-red-800/70'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs sm:text-sm mb-1.5">
                          <span className={`truncate pr-2 ${team.isJsg ? 'font-extrabold text-red-700 dark:text-red-300' : 'font-medium'}`}>
                            {idx + 1}. {team.team}
                          </span>
                          <span className="font-bold tabular-nums">
                            {val} {chartMetric === 'goalsFor' ? 'Tore' : 'Gegentore'} (Ø {perGame}/Sp.)
                          </span>
                        </div>
                        <div className="h-3.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                          <div
                            style={{ width: `${widthPct}%` }}
                            className={`h-full rounded-full transition-all duration-500 ${
                              team.isJsg
                                ? 'bg-gradient-to-r from-red-600 to-red-500'
                                : chartMetric === 'goalsFor'
                                ? 'bg-blue-700 dark:bg-blue-500'
                                : 'bg-slate-500 dark:bg-slate-600'
                            }`}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 2: STATISTIKEN & ANALYSE (DEEP HANDBALL ANALYTICS)         */}
          {/* ============================================================== */}
          {/* ========================================== */}
          {/* TAB 2: HEUTE LIVE (LIVE-TICKER)            */}
          {/* ========================================== */}
          {activeTab === 'live' && (
            <div className="space-y-6">

              {/* Kopf-Karte: Erklaerung + Datenstand */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-800 shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
                  <div>
                    <h2 className="text-xl font-extrabold flex items-center gap-2">
                      <Zap className="w-6 h-6 text-red-600" />
                      Spiele heute – Live-Ticker
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-2xl">
                      Alle JSG-Spiele des heutigen Tages über alle Mannschaften. Während der Spiele prüft
                      diese Seite jede Minute, ob ein neuer Spielstand vorliegt.
                    </p>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 sm:text-right whitespace-nowrap">
                    {liveFile.day === todayIso && liveFile.fetchedAt
                      ? `Live-Datenstand: ${formatFetchedAt(liveFile.fetchedAt)}`
                      : 'Termine aus dem lokalen Snapshot'}
                  </div>
                </div>
              </div>

              {todayGames.length === 0 ? (
                /* Kein Spieltag heute */
                <div className="bg-white dark:bg-slate-900 rounded-2xl p-8 sm:p-12 border border-slate-200 dark:border-slate-800 shadow-sm text-center">
                  <div className="w-14 h-14 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center mx-auto">
                    <Calendar className="w-7 h-7 text-slate-400" />
                  </div>
                  <h3 className="mt-4 text-lg font-extrabold">Heute stehen keine Spiele der JSG an</h3>
                  <p className="text-sm text-slate-500 dark:text-slate-400 mt-1.5 max-w-md mx-auto">
                    An Spieltagen erscheinen hier alle Partien aller JSG-Mannschaften mit Live-Spielständen.
                  </p>
                  <button
                    onClick={() => setActiveTab('schedule')}
                    className="mt-5 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-900 hover:bg-blue-800 text-white text-xs font-bold transition cursor-pointer"
                  >
                    <Calendar className="w-4 h-4" />
                    Zum Spielplan der aktiven Mannschaft
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  {todayGames.map((g) => {
                    const status = gameStatus(g, todayIso, new Date(nowTick));
                    const tone = jsgScoreTone(g.goalsHome, g.goalsGuest, g.isHome);
                    return (
                      <div
                        key={`${g.teamKey}-${g.id}`}
                        className={`bg-white dark:bg-slate-900 rounded-2xl p-5 border shadow-sm ${
                          status === 'live'
                            ? 'border-red-500/70 dark:border-red-500/50 ring-2 ring-red-500/20'
                            : 'border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        {/* Kopfzeile: Mannschaft + Status */}
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="px-2.5 py-1 rounded-lg text-[11px] font-extrabold uppercase bg-red-600 text-white whitespace-nowrap">
                              {g.teamLabel}
                            </span>
                            <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{g.league}</span>
                          </div>
                          {status === 'live' ? (
                            <span
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-600 text-white text-[11px] font-black uppercase animate-pulse whitespace-nowrap"
                              title={lastEventLabel(g) ?? undefined}
                            >
                              <span className="w-1.5 h-1.5 bg-white rounded-full" />
                              Live{gameMinuteLabel(g, todayIso, new Date(nowTick)) ? ` · ${gameMinuteLabel(g, todayIso, new Date(nowTick))}` : ''}
                            </span>
                          ) : status === 'finished' ? (
                            <span className="px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 text-[11px] font-bold uppercase whitespace-nowrap">
                              Beendet
                            </span>
                          ) : (
                            <span className="px-2.5 py-1 rounded-lg bg-blue-100 dark:bg-blue-950 text-blue-900 dark:text-blue-200 text-[11px] font-bold whitespace-nowrap">
                              {g.time ? `Heute · ${g.time} Uhr` : 'Heute'}
                            </span>
                          )}
                        </div>

                        {/* Duell + Spielstand: Heim zuerst, Gast danach, Ergebnis als Heim:Gast */}
                        <div className="mt-4 flex items-end justify-between gap-4">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[10px] font-bold uppercase text-slate-400 dark:text-slate-500 flex-shrink-0">Heim</span>
                              <span
                                className={`text-sm sm:text-base font-extrabold truncate ${
                                  g.isHome ? 'text-red-600 dark:text-red-400' : 'text-slate-900 dark:text-white'
                                }`}
                              >
                                {g.home}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-400 my-0.5">vs.</div>
                            <div className="flex items-center gap-1.5">
                              <span className="text-[10px] font-bold uppercase text-slate-400 dark:text-slate-500 flex-shrink-0">Gast</span>
                              <span
                                className={`text-sm sm:text-base font-bold truncate ${
                                  !g.isHome ? 'text-red-600 dark:text-red-400' : 'text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                {g.guest}
                              </span>
                            </div>
                          </div>
                          {status === 'upcoming' ? (
                            <div className="text-2xl sm:text-3xl font-black text-slate-300 dark:text-slate-600 tabular-nums flex-shrink-0">
                              – : –
                            </div>
                          ) : (
                            <div
                              className={`text-3xl sm:text-4xl font-black tabular-nums flex-shrink-0 ${scoreTextClasses(
                                tone,
                                status === 'live'
                              )}`}
                              title={
                                tone === 'win'
                                  ? 'JSG liegt vorne'
                                  : tone === 'loss'
                                  ? 'JSG liegt hinten'
                                  : tone === 'draw'
                                  ? 'Unentschieden'
                                  : undefined
                              }
                            >
                              {g.goalsHome ?? 0}
                              <span className="text-slate-400 mx-1">:</span>
                              {g.goalsGuest ?? 0}
                            </div>
                          )}
                        </div>

                        {/* Nachrichtenticker (Laufband) unterhalb des Spielstands */}
                        {(tickerMessages[g.id] ?? []).length > 0 && (
                          <div className="mt-3 overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60">
                            <div className="animate-ticker flex w-max py-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                              {[0, 1].map((dup) => (
                                <span key={dup} className="whitespace-nowrap px-4">
                                  {(tickerMessages[g.id] ?? []).map((m) => m.text).join('\u00a0\u00a0•\u00a0\u00a0')}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Halbzeitstand (Heim:Gast) */}
                        {status !== 'upcoming' && (g.htHome !== null || g.htGuest !== null) && (
                          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mt-1.5">
                            Halbzeitstand: {g.htHome ?? 0}:{g.htGuest ?? 0}
                          </div>
                        )}

                        {/* Zeitpunkt der zuletzt gemeldeten Änderung (Anker der Spielminute) */}
                        {status === 'live' && lastEventLabel(g) && (
                          <div className="text-[11px] font-medium text-slate-400 dark:text-slate-500 mt-0.5">
                            {lastEventLabel(g)}
                          </div>
                        )}

                        {/* Offizieller Spielbericht (inkl. Strafen), sobald vorhanden */}
                        {g.reportId && g.reportId !== '0' && (
                          <a
                            href={`https://spo.handball4all.de/misc/sboPublicReports.php?sGID=${g.reportId}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 mt-2 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            Offizieller Spielbericht (Tore &amp; Strafen)
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}

                        {/* Fusszeile: Halle + Anfahrt */}
                        <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <span className="truncate">
                            <MapPin className="w-3.5 h-3.5 inline-block mr-1 -mt-0.5" />
                            {g.venue || 'Halle offen'}
                          </span>
                          {g.venue && (
                            <a
                              href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(g.venue)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-300 hover:underline font-semibold flex-shrink-0"
                            >
                              <Navigation className="w-3.5 h-3.5" />
                              Anfahrt
                            </a>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Datenquelle-Hinweis */}
              <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/70 dark:border-blue-800/50 text-xs sm:text-sm text-slate-700 dark:text-slate-300">
                <Info className="w-4 h-4 text-blue-700 dark:text-blue-400 flex-shrink-0 mt-0.5" />
                <span>
                  <strong>Aktualisierung:</strong> Diese Seite fragt während der Spiele
                  <strong> alle 60 Sekunden</strong> direkt die offizielle handball4all-Schnittstelle ab –
                  ohne API-Key, mit aktuellem Stand aus der Halle. Klappt der Direktabruf einmal nicht,
                  dient ein regelmäßig aktualisierter GitHub-Snapshot als Rückfallebene; die Anzeige
                  springt danach automatisch wieder auf den 60-Sekunden-Rhythmus zurück. Der Nachrichtenticker
                  unterhalb des Spielstands meldet Tore, Halbzeit und Spielende automatisch.
                  <strong>Strafen:</strong> Verwarnungen und 2-Minuten-Zeiten werden live nicht
                  übermittelt – der offizielle Spielbericht (Button in der Spielkarte) listet sie,
                  sobald er vom Verein eingereicht ist; die Disziplin-Kennzahlen der App ziehen mit
                  dem täglichen Datenabgleich nach.
                </span>
              </div>

            </div>
          )}

          {activeTab === 'analytics' && (
            <div className="space-y-6">

              {/* ======================================================================== */}
              {/* NEW TOP FEATURE SECTION: 2 PROMINENT TIME-SERIES CHARTS (ST 1 – ST 10)   */}
              {/* ======================================================================== */}
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">

                {/* CHART A: TABELLENPOSITION IM SAISONVERLAUF (SPIELTAG 1 - 10) */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col justify-between">
                  <div>
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
                      <div>
                        <span className="text-xs font-bold uppercase tracking-wider text-red-600 dark:text-red-400">
                          Zeitverlauf • {team.info.league}
                        </span>
                        <h3 className="text-lg sm:text-xl font-extrabold flex items-center gap-2 mt-0.5">
                          <LineChartIcon className="w-5 h-5 text-red-600" />
                          Tabellenposition im Saisonverlauf (ST 1 – {gameLog.length})
                        </h3>
                      </div>

                      {/* Opponent Comparison Dropdown */}
                      <div className="flex flex-col gap-1 self-start">
                        <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Vergleichsteam einblenden:
                        </label>
                        <select
                          value={compareOpponent}
                          onChange={e => setCompareOpponent(e.target.value)}
                          className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500 cursor-pointer"
                        >
                          <option value="none">Kein Vergleich (nur JSG)</option>
                          {standings
                            .filter(t => !t.isJsg)
                            .map(t => (
                              <option key={t.team} value={t.team}>
                                #{t.rank} {t.team}
                              </option>
                            ))}
                        </select>
                      </div>
                    </div>

                    {/* Zone Legend Pills */}
                    <div className="mt-3 mb-2 flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 border border-emerald-200/60 dark:border-emerald-800/50">
                        <span className="w-2 h-2 rounded-full bg-emerald-500" /> Platz 1–{Math.round(zoneEdges[1] - 1)}: Spitzengruppe
                      </span>
                      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-blue-50 text-blue-800 dark:bg-blue-950/50 dark:text-blue-300 border border-blue-200/60 dark:border-blue-800/50">
                        <span className="w-2 h-2 rounded-full bg-blue-500" /> Platz {Math.round(zoneEdges[1])}–{Math.round(zoneEdges[2] - 1)}: Mittelfeld
                      </span>
                      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-rose-50 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300 border border-rose-200/60 dark:border-rose-800/50">
                        <span className="w-2 h-2 rounded-full bg-rose-500" /> Platz {Math.round(zoneEdges[2])}–{leagueSize}: Unteres Drittel
                      </span>
                    </div>

                    {/* Inverted Y-Axis LineChart */}
                    <div className="h-72 sm:h-80 w-full mt-2">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={rankTimelineData} margin={{ top: 12, right: 18, left: -12, bottom: 5 }}>
                          {/* Background League Zones */}
                          <ReferenceArea y1={zoneEdges[0]} y2={zoneEdges[1]} fill="#10b981" fillOpacity={darkMode ? 0.1 : 0.08} />
                          <ReferenceArea y1={zoneEdges[1]} y2={zoneEdges[2]} fill="#3b82f6" fillOpacity={darkMode ? 0.08 : 0.06} />
                          <ReferenceArea y1={zoneEdges[2]} y2={zoneEdges[3]} fill="#f43f5e" fillOpacity={darkMode ? 0.1 : 0.07} />

                          <CartesianGrid strokeDasharray="3 3" stroke={darkMode ? '#1e293b' : '#e2e8f0'} />
                          <XAxis
                            dataKey="shortLabel"
                            tick={{ fontSize: 11, fill: darkMode ? '#cbd5e1' : '#334155', fontWeight: 700 }}
                          />
                          <YAxis
                            reversed={true}
                            domain={[1, leagueSize]}
                            ticks={rankTicks}
                            tickFormatter={v => `#${v}`}
                            tick={{ fontSize: 11, fill: darkMode ? '#cbd5e1' : '#334155', fontWeight: 700 }}
                          />
                          <Tooltip content={<CustomRankTimelineTooltip />} />
                          <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }} />

                          {compareOpponent !== 'none' && (
                            <Line
                              type="monotone"
                              dataKey="compRank"
                              name={compareOpponent}
                              stroke="#2563eb"
                              strokeWidth={2.5}
                              strokeDasharray="5 5"
                              dot={{ r: 3.5, fill: '#2563eb' }}
                              activeDot={{ r: 5.5 }}
                            />
                          )}

                          <Line
                            type="monotone"
                            dataKey="jsgRank"
                            name={team.shortName}
                            stroke="#dc2626"
                            strokeWidth={3.5}
                            dot={{ r: 5, fill: '#dc2626', stroke: '#ffffff', strokeWidth: 2 }}
                            activeDot={{ r: 7.5, fill: '#dc2626', stroke: '#ffffff', strokeWidth: 2 }}
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  {/* Summary Strip below Rank Timeline */}
                  <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-3 gap-2 text-xs">
                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                      <span className="text-slate-500 block text-[11px]">Höchste Platzierung</span>
                      <strong className="text-emerald-600 dark:text-emerald-400 text-sm">Platz {bestRank} (ST {bestRankDay})</strong>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                      <span className="text-slate-500 block text-[11px]">Saison-Korridor</span>
                      <strong className="text-slate-900 dark:text-white text-sm">Platz {bestRank} – {worstRank}</strong>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                      <span className="text-slate-500 block text-[11px]">Aktuell (nach ST {gameLog.length})</span>
                      <strong className="text-red-600 dark:text-red-400 text-sm">Platz {jsgRow.rank} ({jsgRow.ptsPlus}:{jsgRow.ptsMinus} Pkt)</strong>
                    </div>
                  </div>
                </div>

                {/* CHART B: RELATIVE SPIELSTÄRKE (POWER-INDEX) IM ZEITVERLAUF */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col justify-between">
                  <div>
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
                      <div>
                        <span className="text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-blue-400">
                          Gegnergewichteter Form-Indikator (Skala 0 – 100)
                        </span>
                        <h3 className="text-lg sm:text-xl font-extrabold flex items-center gap-2 mt-0.5">
                          <Gauge className="w-5 h-5 text-blue-700 dark:text-blue-400" />
                          Relative Spielstärke (Power-Index) im Zeitverlauf
                        </h3>
                      </div>

                      {/* Weighting Switcher 50/50 vs 60/40 */}
                      <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1 self-start flex-shrink-0">
                        <button
                          onClick={() => setPowerWeightMode('50-50')}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                            powerWeightMode === '50-50'
                              ? 'bg-blue-900 text-white dark:bg-red-600 shadow-xs'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                          title="Beide letzten Spiele fließen zu je 50% ein"
                        >
                          50/50 Gleich
                        </button>
                        <button
                          onClick={() => setPowerWeightMode('60-40')}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                            powerWeightMode === '60-40'
                              ? 'bg-blue-900 text-white dark:bg-red-600 shadow-xs'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                          title="60% Fokus auf das aktuellste Spiel, 40% auf das Vorspiel"
                        >
                          60/40 Aktuell
                        </button>
                      </div>
                    </div>

                    {/* Interactive Layer Checkboxes / Toggles */}
                    <div className="mt-3 mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          onClick={() => setShowSingleMatchScore(!showSingleMatchScore)}
                          className={`px-2.5 py-1 rounded-lg font-semibold border transition cursor-pointer ${
                            showSingleMatchScore
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                              : 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
                          }`}
                        >
                          {showSingleMatchScore ? '✓' : '+'} Einzelspiel-Wert (S_t)
                        </button>
                        <button
                          onClick={() => setShowOpponentStrengthBars(!showOpponentStrengthBars)}
                          className={`px-2.5 py-1 rounded-lg font-semibold border transition cursor-pointer ${
                            showOpponentStrengthBars
                              ? 'bg-slate-200/80 text-slate-800 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-600'
                              : 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800/40 dark:text-slate-400 dark:border-slate-700'
                          }`}
                        >
                          {showOpponentStrengthBars ? '✓' : '+'} Gegnerstärke-Balken
                        </button>
                      </div>
                      <span className="text-slate-500 dark:text-slate-400 font-semibold">
                        Liga-Mittelwert = 50,0
                      </span>
                    </div>

                    {/* ComposedChart for Relative Playing Strength */}
                    <div className="h-72 sm:h-80 w-full mt-2">
                      <ResponsiveContainer width="100%" height="100%">
                        <ComposedChart data={relativeStrengthTimelineData} margin={{ top: 12, right: 18, left: -12, bottom: 5 }}>
                          <ReferenceArea y1={50} y2={100} fill="#10b981" fillOpacity={darkMode ? 0.06 : 0.04} />
                          <ReferenceArea y1={0} y2={50} fill="#f59e0b" fillOpacity={darkMode ? 0.05 : 0.03} />
                          <CartesianGrid strokeDasharray="3 3" stroke={darkMode ? '#1e293b' : '#e2e8f0'} />
                          <XAxis
                            dataKey="shortLabel"
                            tick={{ fontSize: 11, fill: darkMode ? '#cbd5e1' : '#334155', fontWeight: 700 }}
                          />
                          <YAxis
                            domain={[0, 100]}
                            ticks={[0, 20, 40, 50, 60, 80, 100]}
                            tick={{ fontSize: 11, fill: darkMode ? '#cbd5e1' : '#334155', fontWeight: 700 }}
                          />
                          <Tooltip content={<CustomRelativeStrengthTooltip />} />
                          <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }} />
                          <ReferenceLine
                            y={50}
                            stroke={darkMode ? '#94a3b8' : '#475569'}
                            strokeDasharray="5 5"
                            strokeWidth={1.5}
                          />

                          {showOpponentStrengthBars && (
                            <Bar
                              dataKey="opponentStrengthIdx"
                              name="Gegnerstärke-Index (#1=100)"
                              fill={darkMode ? '#334155' : '#cbd5e1'}
                              fillOpacity={0.6}
                              maxBarSize={26}
                              radius={[5, 5, 0, 0]}
                            />
                          )}

                          {showSingleMatchScore && (
                            <Line
                              type="monotone"
                              dataKey="singleScore"
                              name="Einzelspiel-Wert (S_t)"
                              stroke="#10b981"
                              strokeWidth={2}
                              strokeDasharray="4 4"
                              dot={{ r: 3.5, fill: '#10b981' }}
                            />
                          )}

                          <Line
                            type="monotone"
                            dataKey="rss"
                            name="Relative Spielstärke (Ø 2 Spiele)"
                            stroke="#1d4ed8"
                            strokeWidth={3.5}
                            dot={{ r: 5, fill: '#dc2626', stroke: '#ffffff', strokeWidth: 2 }}
                            activeDot={{ r: 7.5, fill: '#dc2626', stroke: '#ffffff', strokeWidth: 2 }}
                          />
                        </ComposedChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  {/* Collapsible Formula & Methodology Info Box */}
                  <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800">
                    <button
                      onClick={() => setShowFormulaDetails(!showFormulaDetails)}
                      className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200/80 dark:border-slate-700/70 text-xs font-bold text-slate-800 dark:text-slate-200 transition cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <Calculator className="w-4 h-4 text-red-600" />
                        Formel & Methodik: Wie wird die „Relative Spielstärke“ berechnet?
                      </span>
                      {showFormulaDetails ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </button>

                    {showFormulaDetails && (
                      <div className="mt-2.5 p-4 rounded-xl bg-blue-50/60 dark:bg-slate-800/90 border border-blue-200/70 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 space-y-2 leading-relaxed">
                        <p>
                          <strong>1. Einzelspiel-Bewertung (S_t):</strong> Jedes Spiel startet beim Liga-Mittelwert <strong>50</strong> und kombiniert das eigene Ergebnis (Tordifferenz × 2,0 plus Ausgangsbonus: <strong>+8</strong> Sieg / <strong>0</strong> Remis / <strong>-8</strong> Niederlage) mit dem <strong>Gegnerstärke-Faktor</strong> aus der Tabellenposition:
                        </p>
                        <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 font-mono text-[11px] border border-slate-200 dark:border-slate-700 text-blue-900 dark:text-blue-300">
                          S_t = clamp(50 + (Tordiff_t × 2,0 + Bonus_t) + ((5,5 − GegnerPlatz_t) × 4,5), 5, 98)
                        </div>
                        <p>
                          <strong>2. Gleitendes 2-Spiele-Fenster (RSS_t):</strong> Die ausgewiesene <strong>Relative Spielstärke</strong> am Spieltag <em>t</em> ist der Durchschnitt aus dem aktuellen Spiel (<em>S_t</em>) und dem unmittelbaren Vorspiel (<em>S_&#123;t-1&#125;</em>).
                        </p>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400">
                          <strong>Praxis-Beispiel {exPrev?.shortLabel} & {exCurr?.shortLabel}:</strong> Das Spiel {exPrev?.currGame.score} ({exPrev?.currGame.result === 'S' ? 'Sieg' : exPrev?.currGame.result === 'U' ? 'Remis' : 'Niederlage'}) gegen #{exPrev?.currGame.opponentRank} {exPrev?.currGame.opponent} ergibt mit Gegnerfaktor {fmt1(exPrev?.currGame.opponentFactor)} den Einzelwert <strong>S = {fmt1(exPrev?.currGame.singleScore)}</strong>, das Spiel {exCurr?.currGame.score} gegen #{exCurr?.currGame.opponentRank} {exCurr?.currGame.opponent} den Wert <strong>S = {fmt1(exCurr?.currGame.singleScore)}</strong> → zusammen eine Relative Spielstärke von <strong>{fmt1(exCurr?.rss)} / 100</strong> ({powerWeightMode}-Modus).
                        </p>
                      </div>
                    )}
                  </div>
                </div>

              </div>

              {/* SECTION 1: EXTENDED TEAM KPIs WITH FILTER (GESAMT / HEIM / AUSWÄRTS) */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
                  <div>
                    <span className="text-xs font-bold uppercase tracking-wider text-red-600 dark:text-red-400">
                      Performance Analytics • {team.info.season}
                    </span>
                    <h2 className="text-xl sm:text-2xl font-extrabold mt-0.5 flex items-center gap-2">
                      <BarChart3 className="w-6 h-6 text-red-600" />
                      Erweiterte Team-KPIs & Saison-Metriken
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                      Filtere alle Kennzahlen und Torverläufe interaktiv nach Gesamt-, Heim- oder Auswärtsspielen
                    </p>
                  </div>

                  {/* Scope Filter Buttons */}
                  <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1 self-start">
                    {[
                      { id: 'all', label: 'Gesamt (10 Sp.)' },
                      { id: 'home', label: `Heim (${jsgRow.home.played} Sp.)` },
                      { id: 'away', label: `Auswärts (${jsgRow.away.played} Sp.)` },
                    ].map(scope => (
                      <button
                        key={scope.id}
                        onClick={() => setStatsScope(scope.id)}
                        className={`px-3.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                          statsScope === scope.id
                            ? 'bg-blue-900 text-white dark:bg-red-600 shadow-sm'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        {scope.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 6 KPI Metric Tiles */}
                <div className="mt-5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60">
                    <span className="text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">Ø Tore / Spiel</span>
                    <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
                      {scopedMetrics.avgGf.replace('.', ',')}
                    </div>
                    <span className="text-[11px] text-slate-500">{scopedMetrics.gf} Tore in {scopedMetrics.played} Sp.</span>
                  </div>

                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60">
                    <span className="text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">Ø Gegentore</span>
                    <div className="text-2xl font-black text-rose-600 dark:text-rose-400 mt-1 tabular-nums">
                      {scopedMetrics.avgGa.replace('.', ',')}
                    </div>
                    <span className="text-[11px] text-slate-500">{scopedMetrics.ga} Gegentore gesamt</span>
                  </div>

                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60">
                    <span className="text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">Siegquote</span>
                    <div className="text-2xl font-black text-slate-900 dark:text-white mt-1 tabular-nums">
                      {scopedMetrics.winPct}%
                    </div>
                    <span className="text-[11px] text-slate-500">{scopedMetrics.wins}S • {scopedMetrics.draws}U • {scopedMetrics.losses}N</span>
                  </div>

                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60">
                    <span className="text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">Punkte / Spiel</span>
                    <div className="text-2xl font-black text-blue-700 dark:text-blue-400 mt-1 tabular-nums">
                      {scopedMetrics.ptsPerGame.replace('.', ',')}
                    </div>
                    <span className="text-[11px] text-slate-500">{scopedMetrics.ptsPlus}:{scopedMetrics.ptsMinus} Punkte</span>
                  </div>

                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60">
                    <span className="text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">Höchste Ausbeute</span>
                    <div className="text-2xl font-black text-amber-600 dark:text-amber-400 mt-1 tabular-nums">
                      {scopedMetrics.maxGoalsGame?.gf} Tore
                    </div>
                    <span className="text-[11px] text-slate-500 truncate block">
                      gg. {scopedMetrics.maxGoalsGame?.shortOpponent}
                    </span>
                  </div>

                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60">
                    <span className="text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">Enge Spiele (≤3 T.)</span>
                    <div className="text-2xl font-black text-indigo-600 dark:text-indigo-400 mt-1 tabular-nums">
                      {scopedMetrics.closeGamesCount} Sp.
                    </div>
                    <span className="text-[11px] text-slate-500">
                      ±2 Tore: {scopedMetrics.veryCloseGamesCount} • ≤3 T.: 0:{scopedMetrics.closeGamesCount * 2} Pkt
                    </span>
                  </div>
                </div>

                {/* DETAILED HOME VS. AWAY COMPARISON BARS */}
                <div className="mt-6 pt-6 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                    <h3 className="text-sm sm:text-base font-extrabold flex items-center gap-2">
                      <Zap className="w-4 h-4 text-red-600" />
                      Direkter Heim- vs. Auswärts-Vergleich
                    </h3>
                    <div className="flex items-center gap-4 text-xs font-bold">
                      <span className="inline-flex items-center gap-1.5 text-blue-700 dark:text-blue-400">
                        <span className="w-2.5 h-2.5 rounded-full bg-blue-700 dark:bg-blue-500" /> Heim ({jsgRow.home.played} Spiele)
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-red-600 dark:text-red-400">
                        <span className="w-2.5 h-2.5 rounded-full bg-red-600" /> Auswärts ({jsgRow.away.played} Spiele)
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {(() => {
                      const h = jsgRow.home;
                      const a = jsgRow.away;
                      const hPtsPct = Math.round((h.ptsPlus / Math.max(h.played * 2, 1)) * 100);
                      const aPtsPct = Math.round((a.ptsPlus / Math.max(a.played * 2, 1)) * 100);
                      const hGf = fmt1(h.gf / Math.max(h.played, 1));
                      const aGf = fmt1(a.gf / Math.max(a.played, 1));
                      const hGa = fmt1(h.ga / Math.max(h.played, 1));
                      const aGa = fmt1(a.ga / Math.max(a.played, 1));
                      const hDiff = h.gf - h.ga;
                      const aDiff = a.gf - a.ga;
                      return [
                        {
                          label: 'Punktequote (% der möglichen Punkte)',
                          homeDisplay: `${hPtsPct}% (${h.ptsPlus}:${h.ptsMinus} Pkt)`,
                          awayDisplay: `${aPtsPct}% (${a.ptsPlus}:${a.ptsMinus} Pkt)`,
                          homeVal: hPtsPct,
                          awayVal: aPtsPct,
                        },
                        {
                          label: 'Ø Erzielte Tore pro Spiel',
                          homeDisplay: `${hGf} Tore (${h.gf})`,
                          awayDisplay: `${aGf} Tore (${a.gf})`,
                          homeVal: h.gf / Math.max(h.played, 1),
                          awayVal: a.gf / Math.max(a.played, 1),
                        },
                        {
                          label: 'Ø Gegentore pro Spiel (niedriger = besser)',
                          homeDisplay: `${hGa} Gegentore (${h.ga})`,
                          awayDisplay: `${aGa} Gegentore (${a.ga})`,
                          homeVal: h.ga / Math.max(h.played, 1),
                          awayVal: a.ga / Math.max(a.played, 1),
                        },
                        {
                          label: 'Tordifferenz Gesamt (Heim vs. Auswärts)',
                          homeDisplay: `${hDiff >= 0 ? '+' : ''}${hDiff} Tore (${h.gf}:${h.ga})`,
                          awayDisplay: `${aDiff >= 0 ? '+' : ''}${aDiff} Tore (${a.gf}:${a.ga})`,
                          homeVal: 50 + hDiff,
                          awayVal: 50 + aDiff,
                        },
                      ];
                    })().map((row, idx) => {
                      const total = row.homeVal + row.awayVal;
                      const homePct = Math.round((row.homeVal / total) * 100);
                      const awayPct = 100 - homePct;
                      return (
                        <div
                          key={idx}
                          className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/60"
                        >
                          <div className="text-xs font-bold text-slate-600 dark:text-slate-300 mb-2">
                            {row.label}
                          </div>
                          <div className="flex items-center justify-between text-xs font-extrabold mb-1.5">
                            <span className="text-blue-800 dark:text-blue-300">Heim: {row.homeDisplay}</span>
                            <span className="text-red-600 dark:text-red-400">Auswärts: {row.awayDisplay}</span>
                          </div>
                          <div className="h-3 w-full rounded-full overflow-hidden flex bg-slate-200 dark:bg-slate-700">
                            <div
                              style={{ width: `${homePct}%` }}
                              className="bg-blue-800 dark:bg-blue-500 h-full transition-all duration-500"
                            />
                            <div
                              style={{ width: `${awayPct}%` }}
                              className="bg-red-600 h-full transition-all duration-500"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* KENNZAHL: DISZIPLIN & ABWEHR (2-MIN-Strafen vs. Gegentore je Spiel) */}
              <DisciplineDefenseCard gameDiscipline={team.gameDiscipline} teamLabel={team.shortName} />

              {/* SECTION 2: INTERACTIVE SEASON GOAL TREND & HALFTIME ANALYSIS */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">

                {/* Match-by-Match Goal Trend Composed Chart (8 cols) */}
                <div className="lg:col-span-8 bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
                    <div>
                      <h3 className="text-base sm:text-lg font-extrabold flex items-center gap-2">
                        <TrendingUp className="w-5 h-5 text-red-600" />
                        Spiel-für-Spiel Torverlauf & Tordifferenz ({statsScope === 'all' ? `Alle ${scopedGames.length} Saisonspiele` : statsScope === 'home' ? `${jsgRow.home.played} Heimspiele` : `${jsgRow.away.played} Auswärtsspiele`})
                      </h3>
                    </div>
                  </div>

                  <div className="h-72 sm:h-80 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={gameTrendChartData} margin={{ top: 10, right: 12, left: -16, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke={darkMode ? '#1e293b' : '#e2e8f0'} />
                        <XAxis
                          dataKey="shortOpponent"
                          tick={{ fontSize: 11, fill: darkMode ? '#94a3b8' : '#475569' }}
                          interval={0}
                          angle={-18}
                          textAnchor="end"
                          height={50}
                        />
                        <YAxis
                          tick={{ fontSize: 11, fill: darkMode ? '#94a3b8' : '#475569' }}
                          domain={[-20, 42]}
                        />
                        <Tooltip content={<CustomGameTooltip />} />
                        <Legend wrapperStyle={{ fontSize: '12px' }} />
                        <ReferenceLine y={0} stroke={darkMode ? '#475569' : '#94a3b8'} />
                        <Bar dataKey="diff" name="Tordifferenz" radius={[4, 4, 0, 0]} maxBarSize={34}>
                          {gameTrendChartData.map((entry, index) => (
                            <Cell
                              key={`cell-${index}`}
                              fill={entry.diff >= 0 ? '#10b981' : '#ef4444'}
                              fillOpacity={0.75}
                            />
                          ))}
                        </Bar>
                        <Line
                          type="monotone"
                          dataKey="gf"
                          name="JSG Tore"
                          stroke="#10b981"
                          strokeWidth={3}
                          dot={{ r: 4, fill: '#10b981' }}
                          activeDot={{ r: 6 }}
                        />
                        <Line
                          type="monotone"
                          dataKey="ga"
                          name="Gegentore"
                          stroke="#f43f5e"
                          strokeWidth={2.5}
                          strokeDasharray="4 4"
                          dot={{ r: 4, fill: '#f43f5e' }}
                        />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Halftime Analysis (1. HZ vs 2. HZ) & Form Distribution (4 cols) */}
                <div className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col justify-between">
                  <div>
                    <h3 className="text-base sm:text-lg font-extrabold flex items-center gap-2">
                      <Clock className="w-5 h-5 text-blue-700 dark:text-blue-400" />
                      Halbzeit-Analyse (1. HZ vs. 2. HZ)
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 mb-4">
                      Torausbeute vor & nach der Pause (2×25 Min. {team.key.toUpperCase()})
                    </p>

                    <div className="h-48 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={halftimeChartData} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke={darkMode ? '#1e293b' : '#e2e8f0'} />
                          <XAxis dataKey="half" tick={{ fontSize: 10, fill: darkMode ? '#94a3b8' : '#475569' }} />
                          <YAxis tick={{ fontSize: 11, fill: darkMode ? '#94a3b8' : '#475569' }} />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: '#0f172a',
                              borderColor: '#334155',
                              borderRadius: '12px',
                              color: '#fff',
                              fontSize: '12px'
                            }}
                          />
                          <Legend wrapperStyle={{ fontSize: '11px' }} />
                          <Bar dataKey="Tore" fill="#10b981" radius={[6, 6, 0, 0]} />
                          <Bar dataKey="Gegentore" fill="#ef4444" radius={[6, 6, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>

                    <div className="mt-3 space-y-2 text-xs">
                      <div className="p-2.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/50">
                        <strong className="text-emerald-800 dark:text-emerald-300 block">
                          Konditionsstärke in Halbzeit 2:
                        </strong>
                        <span className="text-slate-600 dark:text-slate-300">
                          Nach der Pause steigert sich die JSG auf <strong>{scopedMetrics.ht2Gf} Tore</strong> (Ø {scopedMetrics.avgHt2Gf}) bei nahezu ausgeglichener 2. Halbzeit-Bilanz ({scopedMetrics.ht2Gf}:{scopedMetrics.ht2Ga})!
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Goal Margin & Form Trend Box */}
                  <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-500">Formkurve (Letzte 5):</span>
                      <div className="flex items-center gap-2">
                        <FormBadges formArray={jsgRow.form} />
                        <strong className="text-slate-800 dark:text-slate-200">0,80 Pkt/Sp.</strong>
                      </div>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-500">Ø Tore bei Siegen (4 Sp.):</span>
                      <strong className="text-emerald-600 dark:text-emerald-400">28,8 : 18,3 Tore (+10,5)</strong>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-500">Ø Tore bei Niederlagen (6 Sp.):</span>
                      <strong className="text-rose-600 dark:text-rose-400">22,8 : 31,8 Tore (-9,0)</strong>
                    </div>
                  </div>
                </div>
              </div>

              {/* SECTION 3: HEAD-TO-HEAD OPPONENT CHECK (JSG vs. SAASE3 LEUTERSHAUSEN) */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
                  <div>
                    <span className="text-xs font-bold uppercase tracking-wider text-red-600 dark:text-red-400">
                      Gegner-Check {nextMatch ? `zum ${nextMatch.isHome ? 'Heimspiel' : 'Auswärtsspiel'} am ${nextMatch.dateStr} (${nextMatch.timeStr})` : '– kein Spiel angesetzt'}
                    </span>
                    <h3 className="text-lg sm:text-xl font-extrabold flex items-center gap-2 mt-0.5">
                      <Swords className="w-5 h-5 text-red-600" />
                      Head-to-Head Vergleich: {team.info.name} vs. {nextOpponentRow?.team ?? 'Gegner offen'}
                    </h3>
                  </div>
                  <span className="px-3 py-1 rounded-full text-xs font-bold bg-blue-100 text-blue-900 dark:bg-blue-950 dark:text-blue-200 self-start sm:self-center">
                    {previousMeeting
                      ? `Hinspiel (${previousMeeting.shortLabel}): ${homeScore(previousMeeting)} (HZ ${homeHalfScore(previousMeeting)})`
                      : 'Kein direktes Duell in dieser Saison'}
                  </span>
                </div>

                <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
                  {/* Radar Chart (5 cols) */}
                  <div className="lg:col-span-5 h-72 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <RadarChart cx="50%" cy="50%" outerRadius="74%" data={headToHeadData.radar}>
                        <PolarGrid stroke={darkMode ? '#334155' : '#cbd5e1'} />
                        <PolarAngleAxis
                          dataKey="subject"
                          tick={{ fontSize: 11, fill: darkMode ? '#cbd5e1' : '#334155', fontWeight: 600 }}
                        />
                        <PolarRadiusAxis angle={30} domain={[0, 100]} tick={false} axisLine={false} />
                        <Radar
                          name={team.shortName}
                          dataKey="JSG"
                          stroke="#ef4444"
                          fill="#ef4444"
                          fillOpacity={0.45}
                          strokeWidth={2.5}
                        />
                        <Radar
                          name={nextOpponentRow?.team ?? 'Gegner'}
                          dataKey="Leutershausen"
                          stroke="#3b82f6"
                          fill="#3b82f6"
                          fillOpacity={0.3}
                          strokeWidth={2.5}
                        />
                        <Legend wrapperStyle={{ fontSize: '12px' }} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#0f172a',
                            borderColor: '#334155',
                            borderRadius: '10px',
                            color: '#fff',
                            fontSize: '12px'
                          }}
                        />
                      </RadarChart>
                    </ResponsiveContainer>
                  </div>

                  {/* Direct Bar Duels (7 cols) */}
                  <div className="lg:col-span-7 space-y-3.5">
                    <div className="flex items-center justify-between text-xs font-extrabold uppercase tracking-wider pb-1">
                      <span className="text-red-600 dark:text-red-400 truncate max-w-[38%]">{team.shortName}</span>
                      <span className="text-slate-400">Kennzahl</span>
                      <span className="text-blue-700 dark:text-blue-400 truncate max-w-[38%] text-right">{nextOpponentRow?.team ?? 'Gegner'}</span>
                    </div>

                    {headToHeadData.metrics.map((m, idx) => {
                      const sum = m.jsgScore + m.oppScore || 1;
                      const jsgPct = Math.round((m.jsgScore / sum) * 100);
                      return (
                        <div key={idx} className="space-y-1">
                          <div className="flex items-center justify-between text-xs sm:text-sm font-bold">
                            <span className="text-red-600 dark:text-red-400 tabular-nums">{m.jsgVal}</span>
                            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">{m.label}</span>
                            <span className="text-blue-700 dark:text-blue-400 tabular-nums">{m.oppVal}</span>
                          </div>
                          <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-slate-200 dark:bg-slate-800 gap-0.5">
                            <div
                              style={{ width: `${jsgPct}%` }}
                              className="bg-red-600 h-full rounded-l-full transition-all duration-500"
                            />
                            <div
                              style={{ width: `${100 - jsgPct}%` }}
                              className="bg-blue-600 h-full rounded-r-full transition-all duration-500"
                            />
                          </div>
                        </div>
                      );
                    })}

                    <div className="pt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <div className="flex items-center gap-2">
                        <span>{team.shortName} Form:</span>
                        <FormBadges formArray={jsgRow.form} />
                      </div>
                      <div className="flex items-center gap-2">
                        <span>{(nextOpponentRow?.team ?? 'Gegner').slice(0, 20)} Form:</span>
                        <FormBadges formArray={opponentRow.form} />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* SECTION 4: SPECIAL STATS (7-METER, TORHÜTER & DISZIPLIN) – nur wB hat gepflegte Einzeldaten */}
              {team.hasSquad && (
              <>
              {/* SECTION 4: SPECIAL STATS (7-METER, GOALKEEPER & DISCIPLINE / FAIR PLAY) */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">

                {/* 7-Meter & Goalkeeper Penalty Saves */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm space-y-5">
                  <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                    <div>
                      <h3 className="text-base sm:text-lg font-extrabold flex items-center gap-2">
                        <Crosshair className="w-5 h-5 text-red-600" />
                        7-Meter-Bilanz & Torhüter-Quote
                      </h3>
                      {!team.hasSquad && (
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Siebenmeter- und Torwartquoten werden nur für die wB geführt.
                        </p>
                      )}
                    </div>
                    <span className="px-2.5 py-1 rounded-lg text-xs font-black bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                      {fmt1(sevenMStats.pct)}% verwandelt
                    </span>
                  </div>

                  {/* Offensive 7m Gauge */}
                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-bold uppercase text-slate-500 dark:text-slate-400">
                        Angriff: Verwandelte 7-Meter
                      </span>
                      <span className="text-lg font-black text-emerald-600 dark:text-emerald-400">
                        {fmt1(sevenMStats.pct)}% ({sevenMStats.goals} / {sevenMStats.attempts})
                      </span>
                    </div>
                    <div className="h-3.5 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden flex">
                      <div style={{ width: `${sevenMStats.pct}%` }} className="bg-emerald-500 h-full" title={`${sevenMStats.goals} Treffer`} />
                      <div style={{ width: `${100 - sevenMStats.pct}%` }} className="bg-rose-500/80 h-full" title={`${sevenMStats.attempts - sevenMStats.goals} Fehlwürfe`} />
                    </div>
                    <div className="flex justify-between text-[11px] text-slate-500 mt-1.5">
                      <span>{sevenMStats.goals} verwandelt • {sevenMStats.attempts - sevenMStats.goals} verworfen</span>
                      <span>
                        {sevenMStats.topShooter
                          ? `Top-7m: ${sevenMStats.topShooter.name} (${sevenMStats.topShooter.sevenMGoals}/${sevenMStats.topShooter.sevenMAttempts} • ${fmt1(sevenMStats.topShooter.sevenMGoals / Math.max(sevenMStats.topShooter.sevenMAttempts, 1) * 100)}%)`
                          : '–'}
                      </span>
                    </div>
                  </div>

                  {/* Top-5 der 7m-Schuetzen nach Quote (mindestens 3 Versuche) */}
                  {sevenMStats.topByQuota.length > 0 && (
                    <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60">
                      <div className="flex items-center justify-between mb-3">
                        <span className="text-xs font-bold uppercase text-slate-500 dark:text-slate-400">
                          Top-5 nach Quote
                        </span>
                        <span className="text-[11px] text-slate-400 dark:text-slate-500">
                          mind. 3 Versuche
                        </span>
                      </div>
                      <div className="space-y-2">
                        {sevenMStats.topByQuota.map((p, i) => (
                          <div key={p.id} className="flex items-center gap-2.5">
                            <span className="w-5 h-5 rounded-md bg-slate-200 dark:bg-slate-700 text-[11px] font-black flex items-center justify-center flex-shrink-0 text-slate-700 dark:text-slate-200">
                              {i + 1}
                            </span>
                            <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate flex-1">
                              {p.name}
                            </span>
                            <div className="w-24 sm:w-32 h-2 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden flex-shrink-0">
                              <div className="bg-emerald-500 h-full" style={{ width: `${p.pct}%` }} />
                            </div>
                            <span className="text-xs font-black tabular-nums text-emerald-700 dark:text-emerald-400 w-14 text-right flex-shrink-0">
                              {fmt1(p.pct)}%
                            </span>
                            <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums w-12 text-right flex-shrink-0">
                              {p.sevenMGoals}/{p.sevenMAttempts}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Torwart-Paraden stehen nicht in den Spielberichten */}
                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60 text-[11px] text-slate-500 dark:text-slate-400">
                    Gehaltene 7-Meter der Torhüterinnen werden in den offiziellen Spielberichten nicht ausgewiesen.
                  </div>
                </div>

                {/* Discipline & Fair-Play Overview */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                      <div>
                        <h3 className="text-base sm:text-lg font-extrabold flex items-center gap-2">
                          <Shield className="w-5 h-5 text-blue-700 dark:text-blue-400" />
                          Disziplin & Fair-Play-Übersicht
                        </h3>
                        {!team.hasSquad && (
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            Karten und Zeitstrafen werden nur für die wB geführt.
                          </p>
                        )}
                      </div>
                      <span className="px-2.5 py-1 rounded-lg text-xs font-black bg-blue-100 text-blue-900 dark:bg-blue-950 dark:text-blue-200">
                        Fair-Play Top 3
                      </span>
                    </div>

                    <div className="mt-4 grid grid-cols-3 gap-3 text-center">
                      <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/50">
                        <div className="w-5 h-7 mx-auto rounded bg-amber-400 shadow-xs mb-1.5" />
                        <div className="text-2xl font-black text-slate-900 dark:text-white">{disciplineTotals.yellow}</div>
                        <div className="text-[11px] font-bold text-amber-800 dark:text-amber-300">Gelbe Karten</div>
                        <div className="text-[10px] text-slate-500">Ø {disciplineTotals.yellowPerGame.replace('.', ',')} / Spiel</div>
                      </div>

                      <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                        <div className="h-7 flex items-center justify-center font-black text-base text-blue-700 dark:text-blue-400 mb-1.5">
                          2 MIN
                        </div>
                        <div className="text-2xl font-black text-slate-900 dark:text-white">{disciplineTotals.twoMin}</div>
                        <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Zeitstrafen</div>
                        <div className="text-[10px] text-slate-500">Ø {disciplineTotals.twoMinPerGame.replace('.', ',')} / Spiel</div>
                      </div>

                      <div className="p-3.5 rounded-2xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/60 dark:border-rose-800/50">
                        <div className="w-5 h-7 mx-auto rounded bg-rose-600 shadow-xs mb-1.5" />
                        <div className="text-2xl font-black text-slate-900 dark:text-white">{disciplineTotals.red}</div>
                        <div className="text-[11px] font-bold text-rose-700 dark:text-rose-300">Rote Karten</div>
                        <div className="text-[10px] text-slate-500">0 Disqualifikationen</div>
                      </div>
                    </div>
                  </div>

                  {/* Comparison vs League Avg */}
                  <div className="mt-5 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/60 space-y-2 text-xs">
                    <div className="flex items-center justify-between font-semibold">
                      <span>JSG 2-Minuten-Strafen / Spiel:</span>
                      <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                        {disciplineTotals.twoMinPerGame} (ca. {fmt1((disciplineTotals.twoMin / Math.max(jsgRow.played, 1)) * 2)} Unterzahl-Min./Sp.)
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-500">
                      <span>Gelbe Karten / Spiel:</span>
                      <span>{disciplineTotals.yellowPerGame}</span>
                    </div>
                    <p className="text-[11px] text-slate-500 pt-1">
                      {disciplineTotals.red === 0
                        ? `${team.shortName} kommt ohne Rote Karte / Disqualifikation aus.`
                        : `Rote Karten/Disq.: ${disciplineTotals.red}.`}
                    </p>
                  </div>
                </div>
              </div>

              </>
              )}
              {!team.hasSquad && (
                <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                  <strong>7-Meter-, Torwart- und Disziplin-Statistiken liegen für {team.info.category} noch nicht vor.</strong>{' '}
                  Quelle sind die offiziellen Spielberichte (PDF) bei handball4all.
                </div>
              )}

              {/* SECTION 5: LEAGUE OFFENSE VS DEFENSE BENCHMARK MATRIX */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
                  <div>
                    <h3 className="text-base sm:text-lg font-extrabold flex items-center gap-2">
                      <Percent className="w-5 h-5 text-red-600" />
                      Liga-Benchmark: Angriffsstärke vs. Abwehrstärke aller 10 Teams
                    </h3>
                  </div>
                  <div className="flex items-center gap-3 text-xs font-bold">
                    <span className="inline-flex items-center gap-1.5 text-red-600">
                      <span className="w-3 h-3 rounded-full bg-red-600 inline-block" /> JSG Ilvesheim/Lad.
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-amber-500">
                      <span className="w-3 h-3 rounded-full bg-amber-500 inline-block" /> Leutershausen
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
                  <div className="lg:col-span-7">
                    <div className="flex items-stretch gap-1">
                      <span
                        className="text-[11px] text-slate-400 dark:text-slate-500 whitespace-nowrap select-none self-center"
                        style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}
                        aria-label="Y-Achse: Ø Gegentore pro Spiel"
                      >
                        Ø Gegentore / Spiel →
                      </span>
                      <div className="flex-1 h-72 sm:h-80 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <ScatterChart margin={{ top: 15, right: 20, bottom: 15, left: -10 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke={darkMode ? '#1e293b' : '#e2e8f0'} />
                            <XAxis
                              type="number"
                              dataKey="avgFor"
                              name="Ø Tore"
                              domain={[17, 33]}
                              tick={{ fontSize: 11, fill: darkMode ? '#94a3b8' : '#475569' }}
                              label={{ value: 'Ø Erzielte Tore / Spiel →', position: 'insideBottom', offset: -8, fontSize: 11, fill: '#94a3b8' }}
                            />
                            <YAxis
                              type="number"
                              dataKey="avgAgainst"
                              name="Ø Gegentore"
                              domain={[16, 34]}
                              tick={{ fontSize: 11, fill: darkMode ? '#94a3b8' : '#475569' }}
                            />
                        <ZAxis type="number" dataKey="ptsPlus" range={[90, 260]} />
                        <Tooltip content={<CustomScatterTooltip />} />
                        <ReferenceLine x={leagueAvgGoals} stroke="#64748b" strokeDasharray="4 4" />
                        <ReferenceLine y={leagueAvgGoals} stroke="#64748b" strokeDasharray="4 4" />
                        <Scatter name="Bezirksoberliga Teams" data={leagueBenchmarkData}>
                          {leagueBenchmarkData.map((entry, idx) => (
                            <Cell
                              key={`sc-${idx}`}
                              fill={entry.isJsg ? '#ef4444' : entry.isNextOpp ? '#f59e0b' : '#3b82f6'}
                              stroke={entry.isJsg ? '#ffffff' : 'none'}
                              strokeWidth={entry.isJsg ? 2 : 0}
                            />
                          ))}
                        </Scatter>
                          </ScatterChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  </div>

                  {/* Offense & Defense Top Rankings Side List */}
                  <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3">
                    <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60">
                      <h4 className="text-xs font-extrabold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 mb-2">
                        Offensiv-Ranking (Ø Tore / Spiel)
                      </h4>
                      <div className="space-y-1.5 text-xs">
                        {[...leagueBenchmarkData]
                          .sort((a, b) => b.avgFor - a.avgFor)
                          .slice(0, 6)
                          .map((t, i) => (
                            <div
                              key={t.team}
                              className={`flex justify-between px-2 py-1 rounded-lg ${
                                t.isJsg ? 'bg-red-600 text-white font-bold' : ''
                              }`}
                            >
                              <span className="truncate pr-2">{i + 1}. {t.shortName}</span>
                              <span className="tabular-nums font-semibold">{String(t.avgFor).replace('.', ',')}</span>
                            </div>
                          ))}
                      </div>
                    </div>

                    <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60">
                      <h4 className="text-xs font-extrabold uppercase tracking-wider text-blue-700 dark:text-blue-400 mb-2">
                        Defensiv-Ranking (Ø Gegentore / Spiel)
                      </h4>
                      <div className="space-y-1.5 text-xs">
                        {[...leagueBenchmarkData]
                          .sort((a, b) => a.avgAgainst - b.avgAgainst)
                          .slice(0, 6)
                          .map((t, i) => (
                            <div
                              key={t.team}
                              className={`flex justify-between px-2 py-1 rounded-lg ${
                                t.isJsg ? 'bg-red-600 text-white font-bold' : ''
                              }`}
                            >
                              <span className="truncate pr-2">{i + 1}. {t.shortName}</span>
                              <span className="tabular-nums font-semibold">{String(t.avgAgainst).replace('.', ',')}</span>
                            </div>
                          ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {team.hasSquad && (
              <>
              {/* SECTION 6: TOP SCORERS PODIUM & SORTABLE PLAYER STATS TABLE QUICK ACCESS */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-5">
                  <div>
                    <h3 className="text-base sm:text-lg font-extrabold flex items-center gap-2">
                      <Medal className="w-5 h-5 text-amber-500" />
                      Torschützinnen-Ranking von {team.shortName}
                    </h3>
                    {!team.hasSquad && (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Einzel-Torschützinnen liegen nur für die wB vor (Quelle: Spielberichte).
                      </p>
                    )}
                  </div>
                  <button
                    onClick={() => setActiveTab('squad')}
                    className="text-xs font-bold text-blue-700 dark:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer self-start sm:self-center"
                  >
                    Zur sortierbaren Komplett-Tabelle <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                {/* Top 3 Podium Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
                  {topScorers.slice(0, 3).map((p, idx) => (
                    <div
                      key={p.id}
                      className={`p-4 rounded-2xl border relative overflow-hidden ${
                        idx === 0
                          ? 'bg-gradient-to-br from-amber-500/15 via-red-500/5 to-transparent border-amber-400/60'
                          : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase text-white ${
                            idx === 0 ? 'bg-amber-500' : idx === 1 ? 'bg-slate-500' : 'bg-amber-700'
                          }`}
                        >
                          Platz {idx + 1}
                        </span>
                        <span className="text-xs font-semibold text-slate-500">{p.games} Spiele</span>
                      </div>
                      <h4 className="text-base sm:text-lg font-extrabold mt-2">{p.name}</h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400">{p.position}</p>
                      <div className="mt-3 flex items-baseline justify-between">
                        <div>
                          <span className="text-2xl font-black text-red-600 dark:text-red-400">{p.goals}</span>
                          <span className="text-xs font-semibold ml-1">Tore</span>
                        </div>
                        <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                          Ø {(p.goals / p.games).toFixed(1).replace('.', ',')} / Sp.
                        </span>
                      </div>
                      <div className="mt-2 text-[11px] text-slate-500 flex justify-between">
                        <span>{p.fieldGoals} Feldtore</span>
                        <span>{p.sevenMGoals}/{p.sevenMAttempts} 7m ({Math.round((p.sevenMGoals / p.sevenMAttempts) * 100)}%)</span>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Stacked Horizontal Bar Chart for All Scorers */}
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      layout="vertical"
                      data={topScorers}
                      margin={{ top: 5, right: 20, left: 30, bottom: 5 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke={darkMode ? '#1e293b' : '#e2e8f0'} />
                      <XAxis type="number" tick={{ fontSize: 11, fill: darkMode ? '#94a3b8' : '#475569' }} />
                      <YAxis
                        dataKey="name"
                        type="category"
                        width={125}
                        tick={{ fontSize: 11, fill: darkMode ? '#e2e8f0' : '#1e293b', fontWeight: 600 }}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0f172a',
                          borderColor: '#334155',
                          borderRadius: '12px',
                          color: '#fff',
                          fontSize: '12px'
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: '12px' }} />
                      <Bar dataKey="fieldGoals" name="Feldtore" stackId="a" fill="#1d4ed8" radius={[0, 0, 0, 0]} />
                      <Bar dataKey="sevenMGoals" name="7-Meter-Tore" stackId="a" fill="#ef4444" radius={[0, 6, 6, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
              </>
              )}
              {!team.hasSquad && (
                <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                  <strong>Torschützinnen-Ranking für {team.info.category} noch nicht verfügbar.</strong>{' '}
                  Einzel-Tore pro Spielerin stehen nur in den offiziellen Spielberichten (PDF) bei handball4all.
                </div>
              )}

            </div>
          )}

          {/* ========================================== */}
          {/* TAB 3: TABELLE & LIGA (ENHANCED)           */}
          {/* ========================================== */}
          {activeTab === 'standings' && (
            <div className="space-y-6">
              <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
                  <div>
                    <span className="text-xs font-bold uppercase tracking-wider text-red-600 dark:text-red-400">
                      Handballverband Baden-Württemberg (HBW)
                    </span>
                    <h2 className="text-xl sm:text-2xl font-extrabold mt-0.5">
                      {team.info.league}
                    </h2>
                  </div>

                  {/* Table View Switcher: Gesamt / Heim / Auswärts */}
                  <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1 self-start">
                    {[
                      { id: 'all', label: 'Gesamt-Tabelle' },
                      { id: 'home', label: 'Heim-Tabelle' },
                      { id: 'away', label: 'Auswärts-Tabelle' },
                    ].map(mode => (
                      <button
                        key={mode.id}
                        onClick={() => setTableViewMode(mode.id)}
                        className={`px-3.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                          tableViewMode === mode.id
                            ? 'bg-blue-900 text-white dark:bg-red-600 shadow-sm'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Full Enhanced League Table */}
                <div className="mt-5 overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs sm:text-sm">
                    <thead>
                      <tr className="border-b-2 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 uppercase text-[11px] tracking-wider">
                        <th className="py-3 px-2.5">Pl.</th>
                        <th className="py-3 px-2.5">Mannschaft</th>
                        <th className="py-3 px-2 text-center">Sp.</th>
                        <th className="py-3 px-2 text-center hidden md:table-cell">S</th>
                        <th className="py-3 px-2 text-center hidden md:table-cell">U</th>
                        <th className="py-3 px-2 text-center hidden md:table-cell">N</th>
                        <th className="py-3 px-2.5 text-center">Tore</th>
                        <th className="py-3 px-2.5 text-center hidden sm:table-cell">Ø Tore/Sp.</th>
                        <th className="py-3 px-2.5 text-center">Diff.</th>
                        <th className="py-3 px-2.5 text-center hidden lg:table-cell">Form (5)</th>
                        <th className="py-3 px-2.5 text-right">Punkte</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {dynamicStandings.map(row => {
                        const avgFor = (row.vGf / (row.vPlayed || 1)).toFixed(1).replace('.', ',');
                        const avgAgainst = (row.vGa / (row.vPlayed || 1)).toFixed(1).replace('.', ',');
                        return (
                          <tr
                            key={row.team}
                            className={`transition ${
                              row.isJsg
                                ? 'bg-red-50 dark:bg-red-950/40 font-bold text-slate-900 dark:text-white ring-1 ring-inset ring-red-400/50'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                            }`}
                          >
                            <td className="py-3.5 px-2.5">
                              <span
                                className={`inline-flex items-center justify-center w-7 h-7 rounded-lg text-xs font-extrabold ${
                                  row.isJsg
                                    ? 'bg-red-600 text-white shadow'
                                    : row.displayRank <= 2
                                    ? 'bg-blue-900 text-white dark:bg-blue-700'
                                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                {row.displayRank}
                              </span>
                            </td>
                            <td className="py-3.5 px-2.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm">{row.team}</span>
                                {row.isJsg && (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-red-600 text-white">
                                    Unser Team
                                  </span>
                                )}
                                {row.rank === 4 && (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                                    Gegner am 20.12.
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-3.5 px-2 text-center tabular-nums">{row.vPlayed}</td>
                            <td className="py-3.5 px-2 text-center tabular-nums text-emerald-600 dark:text-emerald-400 hidden md:table-cell">{row.vWins}</td>
                            <td className="py-3.5 px-2 text-center tabular-nums text-slate-400 hidden md:table-cell">{row.vDraws}</td>
                            <td className="py-3.5 px-2 text-center tabular-nums text-rose-500 hidden md:table-cell">{row.vLosses}</td>
                            <td className="py-3.5 px-2.5 text-center tabular-nums font-medium">
                              {row.vGf}:{row.vGa}
                            </td>
                            <td className="py-3.5 px-2.5 text-center tabular-nums text-slate-500 dark:text-slate-400 hidden sm:table-cell">
                              {avgFor} : {avgAgainst}
                            </td>
                            <td className="py-3.5 px-2.5 text-center tabular-nums">
                              <span
                                className={`inline-block px-2 py-0.5 rounded-md text-xs font-semibold ${
                                  row.vDiff > 0
                                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'
                                    : row.vDiff < 0
                                    ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300'
                                    : 'bg-slate-100 text-slate-600'
                                }`}
                              >
                                {row.vDiff > 0 ? `+${row.vDiff}` : row.vDiff}
                              </span>
                            </td>
                            <td className="py-3.5 px-2.5 text-center hidden lg:table-cell">
                              <FormBadges formArray={row.form} />
                            </td>
                            <td className="py-3.5 px-2.5 text-right font-extrabold text-sm tabular-nums">
                              {row.vPtsPlus}:{row.vPtsMinus}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Analytical Insights Footer */}
                <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-4 pt-5 border-t border-slate-100 dark:border-slate-800 text-xs sm:text-sm">
                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50">
                    <strong className="block text-slate-900 dark:text-white mb-1">Offensiv-Ranking: Platz {offensiveRank}</strong>
                    <span className="text-slate-600 dark:text-slate-400">
                      Mit Ø {(jsgRow.goalsFor / Math.max(jsgRow.played, 1)).toFixed(1).replace('.', ',')} Toren pro Spiel ({jsgRow.goalsFor} Treffer in {jsgRow.played} Spielen) belegt {team.shortName} Platz {offensiveRank} der Offensiv-Rangliste.
                    </span>
                  </div>
                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50">
                    <strong className="block text-slate-900 dark:text-white mb-1">Ausgeglichene Heim-/Auswärts-Punkte</strong>
                    <span className="text-slate-600 dark:text-slate-400">
                      Zu Hause {jsgRow.home.ptsPlus}:{jsgRow.home.ptsMinus} Punkte aus {jsgRow.home.played} Spielen, in fremden Hallen {jsgRow.away.ptsPlus}:{jsgRow.away.ptsMinus} aus {jsgRow.away.played} Spielen.
                    </span>
                  </div>
                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50">
                    <strong className="block text-slate-900 dark:text-white mb-1">Abstand nach unten gesichert</strong>
                    <span className="text-slate-600 dark:text-slate-400">
                      Mit {jsgRow.ptsPlus}:{jsgRow.ptsMinus} Punkten liegt {team.shortName} vor {standings.filter(r => r.rank > jsgRow.rank).map(r => r.team).join(', ') || 'keiner Mannschaft'}.
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ========================================== */}
          {/* TAB 4: SPIELPLAN & ERGEBNISSE              */}
          {/* ========================================== */}
          {activeTab === 'schedule' && (
            <div className="space-y-6">
              <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
                  <div>
                    <h2 className="text-xl font-extrabold flex items-center gap-2">
                      <Calendar className="w-6 h-6 text-red-600" />
                      Spielplan, Termine & Saisonergebnisse {team.info.season}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Datenstand: Snapshot vom {formatFetchedAt(SNAPSHOT_INFO.fetchedAt)} – Terminishedaten nach diesem Tag können sich geändert haben.
                    </p>
                  </div>

                  {/* Filter Buttons */}
                  <div className="inline-flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl self-start">
                    {[
                      { id: 'all', label: 'Alle Termine' },
                      { id: 'upcoming', label: 'Kommende Spiele' },
                      { id: 'completed', label: `Ergebnisse (${matches.filter(m => m.status === 'completed').length})` },
                    ].map(f => (
                      <button
                        key={f.id}
                        onClick={() => setMatchFilter(f.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                          matchFilter === f.id
                            ? 'bg-white dark:bg-slate-900 text-blue-900 dark:text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Match Cards List */}
                <div className="mt-6 space-y-4">
                  {filteredMatches.map(match => {
                    const isUpcoming = match.status === 'upcoming';
                    return (
                      <div
                        key={match.id}
                        className={`rounded-2xl p-5 border transition ${
                          match.highlight
                            ? 'bg-gradient-to-r from-blue-950/5 via-red-500/5 to-blue-950/5 dark:from-blue-950/50 dark:to-slate-900 border-red-400 dark:border-red-700 shadow-sm'
                            : 'bg-slate-50/70 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                          {/* Date & Venue Badge */}
                          <div className="space-y-1 md:w-56 flex-shrink-0">
                            <div className="flex items-center gap-2">
                              <span
                                className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold uppercase ${
                                  match.isHome
                                    ? 'bg-blue-100 text-blue-900 dark:bg-blue-950 dark:text-blue-200'
                                    : 'bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-200'
                                }`}
                              >
                                {match.isHome ? 'Heimspiel' : 'Auswärts'}
                              </span>
                              {match.highlight && (
                                <span className="px-2 py-0.5 rounded-md text-[11px] font-bold uppercase bg-red-600 text-white">
                                  Nächstes Spiel
                                </span>
                              )}
                            </div>
                            <div className="font-bold text-sm text-slate-900 dark:text-white pt-1">
                              {match.dateStr} • {match.timeStr}
                            </div>
                            <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                              <MapPin className="w-3.5 h-3.5 text-red-500 flex-shrink-0" />
                              <span className="truncate">{match.venue}</span>
                            </div>
                          </div>

                          {/* Matchup & Score */}
                          <div className="flex-1">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                              <div className="space-y-1">
                                <div className="text-sm sm:text-base font-bold">
                                  <span className={match.homeTeam.includes('Ilvesheim') ? 'text-red-600 dark:text-red-400' : ''}>
                                    {match.homeTeam}
                                  </span>
                                  <span className="mx-2 text-slate-400">vs.</span>
                                  <span className={match.awayTeam.includes('Ilvesheim') ? 'text-red-600 dark:text-red-400' : ''}>
                                    {match.awayTeam}
                                  </span>
                                </div>
                                {(match.report || match.note) && (
                                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                                    {match.report || match.note}
                                  </p>
                                )}
                              </div>

                              {/* Score / Action Pill */}
                              <div className="flex items-center gap-2 self-start sm:self-center flex-shrink-0">
                                {isUpcoming ? (
                                  match.mapsQuery && (
                                    <a
                                      href={`https://www.google.com/maps/search/?api=1&query=${match.mapsQuery}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-blue-900 text-white hover:bg-blue-800 transition shadow-sm"
                                    >
                                      <Navigation className="w-3.5 h-3.5" />
                                      Anfahrt öffnen
                                    </a>
                                  )
                                ) : (
                                  <div className="text-right">
                                    <div
                                      className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-sm font-black tabular-nums ${scorePillClasses(
                                        match.resultType
                                      )}`}
                                    >
                                      <span>{match.score}</span>
                                    </div>
                                    {match.htScore && (
                                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 text-center">
                                        ({match.htScore})
                                      </div>
                                    )}
                                    {match.reconstructed && (
                                      <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border border-amber-300/60">
                                        Wertung
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 5: KADER, TORSCHÜTZINNEN-TABELLE & TRAINING                */}
          {/* ============================================================== */}
          {activeTab === 'squad' && (
            <div className="space-y-6">

              {/* Spielerinnen-Statistiken gibt es nur für die wB (einzige Mannschaft mit ausgewerteten Spielberichten) */}
              {team.hasSquad ? (
              <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
                  <div>
                    <span className="text-xs font-bold uppercase tracking-wider text-red-600 dark:text-red-400">
                      Kader-Statistiken • {squad.length} Spieler • {team.info.season}
                    </span>
                    <h2 className="text-xl font-extrabold flex items-center gap-2 mt-0.5">
                      <Users className="w-6 h-6 text-blue-700 dark:text-blue-400" />
                      {/Männlich|Herren/.test(team.info.category) ? 'Kader, Torschützen & Disziplin-Tabelle' : 'Kader, Torschützinnen & Disziplin-Tabelle'}
                    </h2>
                  </div>

                  {/* Player Search Input */}
                  <div className="relative w-full md:w-72">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={playerSearch}
                      onChange={e => setPlayerSearch(e.target.value)}
                      placeholder="Name oder Position suchen..."
                      className="w-full pl-10 pr-4 py-2 rounded-xl text-sm bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-red-500"
                    />
                  </div>
                </div>

                {/* Coaches Highlight Cards */}
                <div className="mt-5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">
                    Trainerteam
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {(team.info.coaches.length ? team.info.coaches : ['Noch offen']).map(coach => {
                      const initials = coach.split(' ').map(n => n[0]).join('');
                      return (
                        <div
                          key={coach}
                          className="flex items-center gap-4 p-4 rounded-2xl bg-gradient-to-r from-blue-950 to-slate-900 text-white border border-blue-800/60 shadow-sm"
                        >
                          <div className="w-12 h-12 rounded-xl bg-red-600 flex items-center justify-center font-black text-base shadow">
                            {initials}
                          </div>
                          <div>
                            <span className="text-[11px] font-bold uppercase tracking-wider text-red-300">
                              Trainer:in {team.info.category}
                            </span>
                            <h4 className="text-base sm:text-lg font-extrabold">{coach}</h4>
                            <p className="text-xs text-blue-200">JSG Ilvesheim/Ladenburg</p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Sortable Player Stats Table */}
                <div className="mt-7 overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs sm:text-sm">
                    <thead>
                      <tr className="border-b-2 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 uppercase text-[11px] tracking-wider select-none">
                        <th className="py-3 px-2.5 cursor-pointer hover:text-slate-900 dark:hover:text-white" onClick={() => handleSortPlayers('name')}>
                          Spielerin {renderSortIcon('name')}
                        </th>
                        <th className="py-3 px-2.5 cursor-pointer hover:text-slate-900 dark:hover:text-white hidden sm:table-cell" onClick={() => handleSortPlayers('position')}>
                          Position {renderSortIcon('position')}
                        </th>
                        <th className="py-3 px-2 text-center cursor-pointer hover:text-slate-900 dark:hover:text-white" onClick={() => handleSortPlayers('games')}>
                          Sp. {renderSortIcon('games')}
                        </th>
                        <th className="py-3 px-2 text-center cursor-pointer hover:text-slate-900 dark:hover:text-white" onClick={() => handleSortPlayers('goals')}>
                          Tore {renderSortIcon('goals')}
                        </th>
                        <th className="py-3 px-2 text-center cursor-pointer hover:text-slate-900 dark:hover:text-white" onClick={() => handleSortPlayers('fieldGoals')}>
                          Feld {renderSortIcon('fieldGoals')}
                        </th>
                        <th className="py-3 px-2 text-center cursor-pointer hover:text-slate-900 dark:hover:text-white" onClick={() => handleSortPlayers('sevenMGoals')}>
                          7m (Quote) {renderSortIcon('sevenMGoals')}
                        </th>
                        <th className="py-3 px-2 text-center cursor-pointer hover:text-slate-900 dark:hover:text-white" onClick={() => handleSortPlayers('avgGoals')}>
                          Ø Tore/Sp. {renderSortIcon('avgGoals')}
                        </th>
                        <th className="py-3 px-2 text-center cursor-pointer hover:text-slate-900 dark:hover:text-white" onClick={() => handleSortPlayers('yellowCards')}>
                          Gelb {renderSortIcon('yellowCards')}
                        </th>
                        <th className="py-3 px-2 text-center cursor-pointer hover:text-slate-900 dark:hover:text-white" onClick={() => handleSortPlayers('twoMin')}>
                          2-Min {renderSortIcon('twoMin')}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {sortedPlayers.map((p) => (
                        <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition">
                          <td className="py-3 px-2.5">
                            <div className="flex items-center gap-2.5">
                              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-900 to-blue-700 text-white font-bold text-xs flex items-center justify-center flex-shrink-0">
                                {p.initials}
                              </div>
                              <div>
                                <div className="font-bold text-slate-900 dark:text-white">{p.name}</div>
                                <div className="text-[11px] text-slate-500 sm:hidden">{p.position}</div>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-2.5 text-slate-600 dark:text-slate-300 hidden sm:table-cell">
                            <span className="px-2 py-0.5 rounded-md text-xs bg-slate-100 dark:bg-slate-800">
                              {p.position}
                            </span>
                          </td>
                          <td className="py-3 px-2 text-center tabular-nums font-medium">{p.games}</td>
                          <td className="py-3 px-2 text-center tabular-nums">
                            <span className="inline-block min-w-[2rem] px-2 py-0.5 rounded-lg font-extrabold bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300">
                              {p.goals}
                            </span>
                          </td>
                          <td className="py-3 px-2 text-center tabular-nums">{p.fieldGoals}</td>
                          <td className="py-3 px-2 text-center tabular-nums">
                            {p.sevenMAttempts > 0 ? (
                              <span>
                                <strong>{p.sevenMGoals}</strong>/{p.sevenMAttempts}{' '}
                                <span className="text-[11px] text-emerald-600 dark:text-emerald-400">
                                  ({Math.round(p.sevenMPct)}%)
                                </span>
                              </span>
                            ) : (p as any).gkSevenMSaved ? (
                              <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                                TW: {(p as any).gkSevenMSaved}/{(p as any).gkSevenMFaced} geh.
                              </span>
                            ) : (
                              <span className="text-slate-400">–</span>
                            )}
                          </td>
                          <td className="py-3 px-2 text-center tabular-nums font-semibold">
                            {p.avgGoals.toFixed(1).replace('.', ',')}
                          </td>
                          <td className="py-3 px-2 text-center tabular-nums">
                            {p.yellowCards > 0 ? (
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 font-bold text-xs">
                                {p.yellowCards}
                              </span>
                            ) : (
                              <span className="text-slate-400">0</span>
                            )}
                          </td>
                          <td className="py-3 px-2 text-center tabular-nums">
                            {p.twoMin > 0 ? (
                              <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 font-bold text-xs">
                                {p.twoMin}
                              </span>
                            ) : (
                              <span className="text-slate-400">0</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-slate-200 dark:border-slate-800 font-extrabold bg-slate-50/90 dark:bg-slate-800/50 text-xs">
                        <td className="py-3 px-2.5">Team-Gesamt ({squad.length} Spielerinnen)</td>
                        <td className="py-3 px-2.5 hidden sm:table-cell">{team.info.season}</td>
                        <td className="py-3 px-2 text-center">{jsgRow.played}</td>
                        <td className="py-3 px-2 text-center text-red-600 dark:text-red-400">{squad.reduce((a, p) => a + p.goals, 0)}</td>
                        <td className="py-3 px-2 text-center">{squad.reduce((a, p) => a + p.fieldGoals, 0)}</td>
                        <td className="py-3 px-2 text-center">
                          {sevenMStats.goals}/{sevenMStats.attempts} ({fmt1(sevenMStats.pct)}%)
                        </td>
                        <td className="py-3 px-2 text-center">
                          {fmt1(squad.reduce((a, p) => a + p.goals, 0) / Math.max(jsgRow.played, 1))}
                        </td>
                        <td className="py-3 px-2 text-center">{disciplineTotals.yellow}</td>
                        <td className="py-3 px-2 text-center">{disciplineTotals.twoMin}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
              ) : (
                <div className="bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/70 dark:border-blue-800/50 rounded-2xl p-5 text-xs sm:text-sm flex items-start gap-2.5">
                  <Info className="w-4 h-4 text-blue-700 dark:text-blue-400 flex-shrink-0 mt-0.5" />
                  <span>
                    <strong>Einzel-Statistiken sind für {team.shortName} noch nicht verfügbar.</strong>{' '}
                    Tore, Siebenmeter und Karten stehen beim Verband nur im Spielbericht (PDF) – sobald diese
                    Berichte ausgewertet sind, erscheint hier die Kader-Tabelle.
                  </span>
                </div>
              )}

              {/* Training Schedule & Venues Section */}
              <div id="training-section-squad" className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm">
                <div className="pb-4 border-b border-slate-200 dark:border-slate-800">
                  <h2 className="text-xl font-extrabold flex items-center gap-2">
                    <MapPin className="w-6 h-6 text-red-600" />
                    Trainingszeiten & Heimhallen
                  </h2>
                </div>

                <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-5">
                  {team.training.map(item => (
                    <div
                      key={item.day}
                      className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/70 flex flex-col justify-between gap-4"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="px-3 py-1 rounded-lg text-xs font-extrabold uppercase bg-red-600 text-white">
                            {item.day}
                          </span>
                          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                            Standort: {item.clubHost}
                          </span>
                        </div>
                        <div className="mt-3 text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                          <Clock className="w-5 h-5 text-blue-700 dark:text-blue-400" />
                          <span>{item.time}</span>
                        </div>
                        <div className="mt-2">
                          <div className="font-bold text-sm text-slate-800 dark:text-slate-200">
                            {item.venue}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            {item.address}
                          </div>
                        </div>
                      </div>

                      <a
                        href={item.mapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-blue-900 hover:bg-blue-800 text-white transition shadow-sm"
                      >
                        <Navigation className="w-4 h-4" />
                        <span>Google Maps Route zur {item.venue}</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  ))}
                </div>

                <div className="mt-5 p-4 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/70 dark:border-blue-800/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs sm:text-sm">
                  <div className="flex items-start sm:items-center gap-2.5">
                    <Info className="w-4 h-4 text-blue-700 dark:text-blue-400 flex-shrink-0 mt-0.5 sm:mt-0" />
                    <span>
                      <strong>Weitere genutzte Spiel- & Trainingshalle der JSG:</strong> Dreifeldsporthalle am Römerstadion (Ladenburg).
                    </span>
                  </div>
                  <a
                    href="https://www.google.com/maps/search/?api=1&query=Dreifeldsporthalle+am+Römerstadion+Ladenburg"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-bold text-blue-800 dark:text-blue-300 hover:underline inline-flex items-center gap-1 flex-shrink-0"
                  >
                    Auf Karte zeigen <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            </div>
          )}

          {/* ========================================== */}
          {/* TAB 6: LIVE-SYNC, KI-ASSISTENT & QUELLEN   */}
          {/* ========================================== */}
          {activeTab === 'livesync' && (
            <div className="space-y-6">

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">

                {/* Left: Live-Ticker / KI-Newsfeed Panel (7 cols) */}
                <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col justify-between">
                  <div>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
                      <div>
                        <div className="flex items-center gap-2">
                          <Sparkles className="w-5 h-5 text-red-600" />
                          <h2 className="text-lg sm:text-xl font-extrabold">
                            Live-Status & Datenabgleich
                          </h2>
                        </div>
                      </div>

                      <button
                        onClick={handleLiveSync}
                        disabled={isSyncing}
                        className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-bold text-white bg-red-600 hover:bg-red-500 disabled:opacity-60 transition shadow cursor-pointer self-start sm:self-auto"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                        <span>{isSyncing ? 'Wird berechnet...' : 'Status neu berechnen'}</span>
                      </button>
                    </div>

                    {/* Report Body */}
                    <div className="mt-5 p-4 sm:p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/60 text-sm text-slate-800 dark:text-slate-200">
                      {isSyncing ? (
                        <div className="py-8 flex flex-col items-center justify-center text-center space-y-3">
                          <RefreshCw className="w-8 h-8 text-red-600 animate-spin" />
                          <div className="font-bold">Status wird berechnet...</div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md">
                            Werte Tabellenstand, Torbilanz, Form und den nächsten Spieltag aus den hinterlegten Saisondaten aus...
                          </p>
                        </div>
                      ) : (
                        <div>{renderFormattedText(liveReport.text)}</div>
                      )}
                    </div>

                    {/* Grounding Citations */}
                    {liveReport.sources && liveReport.sources.length > 0 && (
                      <div className="mt-4">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-2">
                          Offizielle Quellen zum Nachlesen:
                        </span>
                        <div className="flex flex-wrap gap-2">
                          {liveReport.sources.map((src, idx) => (
                            <a
                              key={idx}
                              href={src.uri}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 border border-blue-200/70 dark:border-blue-800/60 hover:bg-blue-100 transition"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />
                              <span className="truncate max-w-[220px]">{src.title}</span>
                              <ExternalLink className="w-3 h-3 flex-shrink-0" />
                            </a>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between">
                    <span>Datenstand: Snapshot vom {formatFetchedAt(SNAPSHOT_INFO.fetchedAt)} • zuletzt lokal berechnet: {lastSyncTime}</span>
                    <span>Berechnung: lokale Datenbasis, ohne API-Key</span>
                  </div>
                </div>

                {/* Right: Interactive JSG Team Assistant Chat (5 cols) */}
                <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col h-[540px]">
                  <div className="pb-3 border-b border-slate-200 dark:border-slate-800">
                    <h2 className="text-lg font-extrabold flex items-center gap-2">
                      <Sparkles className="w-5 h-5 text-blue-700 dark:text-blue-400" />
                      JSG Team-Assistent
                    </h2>
                  </div>

                  {/* Quick Prompt Chips */}
                  <div className="py-2.5 flex flex-wrap gap-1.5 border-b border-slate-100 dark:border-slate-800">
                    {[
                      'Wie ist unsere Form und Relative Spielstärke?',
                      'Wer sind unsere Top-Torschützinnen?',
                      'Wann ist das nächste Spiel und wo?',
                    ].map((preset, idx) => (
                      <button
                        key={idx}
                        onClick={() => handleAskAssistant(preset)}
                        disabled={isAsking}
                        className="text-[11px] font-medium px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-red-50 dark:hover:bg-red-950/50 hover:text-red-600 dark:hover:text-red-300 transition cursor-pointer disabled:opacity-50"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>

                  {/* Chat Messages Scroll Area */}
                  <div className="flex-1 overflow-y-auto py-3 space-y-3 pr-1">
                    {chatHistory.map((msg, i) => (
                      <div
                        key={i}
                        className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                      >
                        <div
                          className={`max-w-[90%] rounded-2xl px-4 py-2.5 text-xs sm:text-sm ${
                            msg.role === 'user'
                              ? 'bg-blue-900 text-white rounded-br-sm'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 rounded-bl-sm'
                          }`}
                        >
                          {msg.role === 'assistant' ? renderFormattedText(msg.text) : msg.text}

                          {msg.sources && msg.sources.length > 0 && (
                            <div className="mt-2 pt-2 border-t border-slate-200/70 dark:border-slate-700 flex flex-wrap gap-1.5">
                              {msg.sources.slice(0, 3).map((s, idx) => (
                                <a
                                  key={idx}
                                  href={s.uri}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[10px] font-semibold text-blue-700 dark:text-blue-300 hover:underline"
                                >
                                  <ExternalLink className="w-2.5 h-2.5" />
                                  <span className="truncate max-w-[140px]">{s.title}</span>
                                </a>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                    {isAsking && (
                      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 pl-2">
                        <RefreshCw className="w-3.5 h-3.5 animate-spin text-red-600" />
                        <span>Antwort wird aus den Saisondaten berechnet...</span>
                      </div>
                    )}
                  </div>

                  {/* Input Form */}
                  <form
                    onSubmit={e => {
                      e.preventDefault();
                      handleAskAssistant();
                    }}
                    className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2"
                  >
                    <input
                      type="text"
                      value={questionInput}
                      onChange={e => setQuestionInput(e.target.value)}
                      placeholder={`Frage zu ${team.info.category} stellen...`}
                      className="flex-1 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-red-500"
                    />
                    <button
                      type="submit"
                      disabled={isAsking || !questionInput.trim()}
                      className="p-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white disabled:opacity-50 transition cursor-pointer"
                      aria-label="Senden"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </form>
                </div>

              </div>

              {/* Official Public Sources Hub */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm">
                <h2 className="text-lg font-extrabold flex items-center gap-2 mb-1">
                  <ExternalLink className="w-5 h-5 text-red-600" />
                  Öffentliche Original-Quellen & Vereinsportale
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mb-5">
                  Direkte Links zu den offiziellen Webseiten der Spielgemeinschaft SpVgg Ilvesheim / LSV Ladenburg und des Verbands
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {PUBLIC_SOURCES.map((src, idx) => (
                    <a
                      key={idx}
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/70 hover:border-red-500 dark:hover:border-red-500 transition flex flex-col justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase bg-blue-100 text-blue-900 dark:bg-blue-950 dark:text-blue-200">
                            {src.badge}
                          </span>
                          <ExternalLink className="w-4 h-4 text-slate-400 group-hover:text-red-600 transition" />
                        </div>
                        <h3 className="font-bold text-sm text-slate-900 dark:text-white group-hover:text-red-600 dark:group-hover:text-red-400 transition">
                          {src.title}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                          {src.subtitle}
                        </p>
                      </div>
                      <span className="text-[11px] font-semibold text-blue-700 dark:text-blue-400 truncate">
                        {src.url.replace(/^https?:\/\//, '')}
                      </span>
                    </a>
                  ))}
                </div>
              </div>

            </div>
          )}

        </main>

        {/* FOOTER */}
        <footer className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 border-t border-slate-200 dark:border-slate-800/80 text-[11px] text-slate-500 dark:text-slate-400">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
            <span>
              <strong>{team.info.name}</strong> · {team.info.category}
            </span>
            <span>
              Daten: handball4all-Snapshot vom {formatFetchedAt(SNAPSHOT_INFO.fetchedAt)}
            </span>
          </div>
        </footer>

      </div>
    </div>
  );
}
