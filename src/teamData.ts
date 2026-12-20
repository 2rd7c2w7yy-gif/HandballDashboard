/**
 * Baut aus dem handball4all-Snapshot (src/data/leagues.json) je JSG-Mannschaft
 * genau die Datenstrukturen, die das Dashboard erwartet:
 * Tabelle (inkl. Heim/Auswärts-Split, Form, Rangverlauf), Spiellog und Termine.
 *
 * Der Snapshot wird mit `npm run fetch:data` aktualisiert – die App selbst
 * arbeitet weiterhin vollständig offline.
 */
import raw from './data/leagues.json';
import { PUBLIC_SOURCES } from './data';

type RawStanding = {
  rank: number;
  teamId: string;
  team: string;
  played: number;
  won: number;
  draw: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  diff: number;
  ptsPlus: number;
  ptsMinus: number;
};

type RawGame = {
  id: string;
  no: string;
  date: string | null;
  dateShort: string;
  weekday: string;
  time: string;
  home: string;
  guest: string;
  goalsHome: number | null;
  goalsGuest: number | null;
  htHome: number | null;
  htGuest: number | null;
  live: boolean;
  gym: string;
  gymStreet: string;
  gymTown: string;
  reportId: string;
  /**
   * Ergebnis aus offiziellen Tabellendaten rekonstruiert (Spiel ohne Bericht,
   * aber von der Liga mit Wertung verbucht): Sieger aus Sicht des Heimteams.
   */
  reconstructed?: 'home' | 'guest' | 'draw';
};

type RawLeague = {
  id: string;
  name: string | null;
  shortName: string | null;
  district: string | null;
  round: string | null;
  updated: string | null;
  standings: RawStanding[];
  games: RawGame[];
  error?: string;
};

export type SquadPlayer = {
  id: number;
  name: string;
  initials: string;
  year: string;
  position: string;
  games: number;
  goals: number;
  fieldGoals: number;
  sevenMGoals: number;
  sevenMAttempts: number;
  yellowCards: number;
  twoMin: number;
  redCards: number;
};

type RawTeam = {
  key: string;
  name: string;
  gender: string;
  ageGroup: string;
  leagueId: string;
  teamId: string;
  leagueName: string | null;
  district: string | null;
  hasTable: boolean;
  squad?: SquadPlayer[];
  reportCount?: number;
  squadGoalSum?: number;
  training?: { day: string; time: string; venue: string }[];
  coaches?: string[];
  gameDiscipline?: GameDiscipline[];
};

type Snapshot = {
  source: string;
  fetchedAt: string;
  teams: RawTeam[];
  leagues: Record<string, RawLeague>;
};

let snapshot = raw as unknown as Snapshot;

export const SNAPSHOT_INFO = {
  source: snapshot.source,
  fetchedAt: snapshot.fetchedAt,
};

export const TEAM_LIST = snapshot.teams;

/**
 * Übernimmt einen neueren Live-Snapshot (z. B. von raw.githubusercontent.com beim
 * Seitenaufruf oder über den „Aktualisieren“-Button). Ältere Daten werden abgelehnt.
 * Gibt true zurück, wenn der Snapshot übernommen wurde.
 */
export function applyLiveSnapshot(data: unknown, force = false): boolean {
  const next = data as Snapshot;
  if (!next || !Array.isArray(next.teams) || !next.leagues || !next.fetchedAt) return false;
  if (!force && new Date(next.fetchedAt).getTime() <= new Date(snapshot.fetchedAt).getTime()) return false;
  snapshot = next;
  SNAPSHOT_INFO.source = next.source;
  SNAPSHOT_INFO.fetchedAt = next.fetchedAt;
  TEAM_LIST.length = 0;
  TEAM_LIST.push(...next.teams);
  cache.clear();
  return true;
}

/** Auswahllisten-Beschriftung: Jugend nach Klasse (wA, mB …), Erwachsene nach Teamname. */
export const TEAM_OPTIONS = TEAM_LIST.map((t) => ({
  key: t.key,
  label: /^[A-E]$/.test(t.ageGroup)
    ? `${t.gender === 'w' ? 'Weibliche' : 'Männliche'} ${t.ageGroup}-Jugend (${t.gender}${t.ageGroup})`
    : t.name,
}));

export const DEFAULT_TEAM_KEY = TEAM_LIST.some((t) => t.key === 'wB') ? 'wB' : TEAM_LIST[0]?.key ?? 'wB';

export type StandingRow = {
  rank: number;
  team: string;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  diff: number;
  ptsPlus: number;
  ptsMinus: number;
  home: { played: number; wins: number; draws: number; losses: number; gf: number; ga: number; ptsPlus: number; ptsMinus: number };
  away: { played: number; wins: number; draws: number; losses: number; gf: number; ga: number; ptsPlus: number; ptsMinus: number };
  form: string[];
  rankHistory: number[];
  isJsg: boolean;
};

export type GameLogEntry = {
  matchDay: number;
  shortLabel: string;
  date: string;
  isoDate: string;
  opponent: string;
  shortOpponent: string;
  opponentRankAtMatch: number;
  jsgRankAfter: number;
  isHome: boolean;
  venue: string;
  gf: number;
  ga: number;
  htGf: number;
  htGa: number;
  result: 'S' | 'U' | 'N';
};

export type MatchCard = {
  id: string;
  dateStr: string;
  timeStr: string;
  isoDate: string | null;
  homeTeam: string;
  awayTeam: string;
  isHome: boolean;
  venue: string;
  mapsQuery: string;
  status: 'upcoming' | 'completed';
  highlight: boolean;
  /** true, wenn das Ergebnis aus offiziellen Tabellendaten rekonstruiert wurde. */
  reconstructed?: boolean;
  note?: string;
  score?: string;
  htScore?: string;
  resultType?: 'win' | 'loss' | 'draw';
  report?: string;
  reportUrl?: string;
};

export type TrainingSlot = {
  day: string;
  time: string;
  venue: string;
  address: string;
  clubHost: string;
  mapsUrl: string;
};

/** Hallen der JSG mit Adresse, Stammverein und Google-Maps-Abfrage. */
const VENUES: Record<string, { address: string; clubHost: string; mapsQuery: string }> = {
  'Neckarhalle Ilvesheim': {
    address: 'Schloßstraße / Kanalstraße, 68549 Ilvesheim',
    clubHost: 'SpVgg Ilvesheim',
    mapsQuery: 'Neckarhalle+Ilvesheim',
  },
  'Lobdengauhalle Ladenburg': {
    address: 'Realschulstraße, 68526 Ladenburg',
    clubHost: 'LSV Ladenburg',
    mapsQuery: 'Lobdengauhalle+Ladenburg',
  },
};

function enrichTraining(raw: RawTeam['training']): TrainingSlot[] {
  return (raw ?? []).map((t) => {
    const v = VENUES[t.venue];
    return {
      day: t.day,
      time: t.time,
      venue: t.venue,
      address: v?.address ?? '',
      clubHost: v?.clubHost ?? 'JSG Ilvesheim/Ladenburg',
      mapsUrl: v
        ? `https://www.google.com/maps/search/?api=1&query=${v.mapsQuery}`
        : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(t.venue)}`,
    };
  });
}

/** Disziplin und Ergebnis eines Spiels (aus dem offiziellen Spielbericht). */
export type GameDiscipline = {
  date: string;
  opponent: string;
  gf: number;
  ga: number;
  twoMin: number;
  yellow: number;
  red: number;
};

export type TeamProfile = {
  key: string;
  shortName: string;
  leagueId: string;
  teamId: string;
  info: {
    name: string;
    category: string;
    clubs: string;
    ageGroup: string;
    league: string;
    season: string;
    federation: string;
    coaches: string[];
  };
  hasTable: boolean;
  hasSquad: boolean;
  squad: SquadPlayer[];
  reportCount: number;
  standings: StandingRow[];
  gameLog: GameLogEntry[];
  matches: MatchCard[];
  training: TrainingSlot[];
  gameDiscipline: GameDiscipline[];
  updated: string | null;
  source: string;
};

const JSG_FULL_NAME = 'JSG Ilvesheim/Ladenburg';
const CLUBS = 'Spielgemeinschaft SpVgg Ilvesheim & LSV Ladenburg';
const FEDERATION = 'Handballverband Baden-Württemberg (HBW / Handball4all)';
const COACHES_WB = ['Lea Paeschke', 'Chiara Wittmann'];

const MONTHS_DE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const WEEKDAYS_DE = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

/**
 * handball4all liefert für noch nicht gespielte Partien 0:0 und Report-ID "0".
 * Gespielt ist ein Spiel daher nur mit vorhandener Report-ID und Datum <= Snapshot-Tag.
 */
const SNAPSHOT_DAY = (snapshot.fetchedAt ?? new Date().toISOString()).slice(0, 10);

const isPlayed = (g: RawGame) =>
  (g.reconstructed !== undefined) ||
  (g.goalsHome !== null &&
    g.goalsGuest !== null &&
    g.reportId !== '0' &&
    !!g.date &&
    g.date <= SNAPSHOT_DAY);

/**
 * Vergangenes Spiel, dessen Ergebnis vom Verband (noch) nicht erfasst wurde
 * (Platzhalter 0:0 ohne Spielbericht). Solche Partien duessen nicht als
 * "anstehend" gelten – sonst verdraengen sie den echten naechsten Termin
 * vom Startbildschirm (z. B. wA am 05.12.2026 ohne Ergebnis-Eintrag).
 */
const isPastWithoutResult = (g: RawGame) => !isPlayed(g) && !!g.date && g.date < SNAPSHOT_DAY;

const outcome = (own: number, other: number): 'S' | 'U' | 'N' => (own > other ? 'S' : own === other ? 'U' : 'N');

/** Ergebnis immer in Heim:Gast-Schreibweise (Standard-Ansicht der App). */
export function homeScore(g: { isHome: boolean; gf: number; ga: number }): string {
  return g.isHome ? `${g.gf}:${g.ga}` : `${g.ga}:${g.gf}`;
}

/** Halbzeitstand immer in Heim:Gast-Schreibweise. */
export function homeHalfScore(g: { isHome: boolean; htGf: number; htGa: number }): string {
  return g.isHome ? `${g.htGf}:${g.htGa}` : `${g.htGa}:${g.htGf}`;
}

/** Ergebnis eines Spiels aus Sicht der JSG; bei Rekonstruktion zaehlt die offizielle Wertung (0:0 kann Sieg/Niederlage sein). */
function outcomeOfGame(g: RawGame, isHome: boolean): 'S' | 'U' | 'N' {
  if (g.reconstructed) {
    if (g.reconstructed === 'draw') return 'U';
    return (g.reconstructed === 'home') === isHome ? 'S' : 'N';
  }
  return outcome((isHome ? g.goalsHome : g.goalsGuest) as number, (isHome ? g.goalsGuest : g.goalsHome) as number);
}

const points = (g: RawGame, side: 'home' | 'guest') => {
  if (!isPlayed(g)) return 0;
  const own = side === 'home' ? (g.goalsHome as number) : (g.goalsGuest as number);
  const other = side === 'home' ? (g.goalsGuest as number) : (g.goalsHome as number);
  return own > other ? 2 : own === other ? 1 : 0;
};

/** Kurznamen der Spiele ("HSG Wein-Oberf") auf die Tabellennamen abbilden. */
function buildNameResolver(league: RawLeague) {
  const rows = league.standings;
  if (!rows.length) return (short: string) => short;
  const norm = (value: string) => value.toLowerCase().replace(/[^0-9a-zäöüß]+/g, '');
  const tokens = (value: string) => value.split(/[^0-9A-Za-zÄÖÜäöüß]+/).filter(Boolean).map((t) => t.toLowerCase());
  // Exakter Treffer nach Normalisierung (z. B. "SG HDKirchheim" -> "SG HD-Kirchheim")
  const exact = new Map<string, string>();
  for (const row of rows) exact.set(norm(row.team), row.team);
  return (short: string) => {
    const hit = exact.get(norm(short));
    if (hit) return hit;
    const shortTokens = tokens(short);
    let best = { score: 0, name: short };
    for (const row of rows) {
      const rowTokens = tokens(row.team);
      let score = 0;
      for (const rt of rowTokens) {
        const match = shortTokens.some(
          (st) => st === rt || (st.length >= 4 && rt.startsWith(st)) || (rt.length >= 4 && st.startsWith(rt))
        );
        if (match) score += 1;
      }
      if (score > best.score) best = { score, name: row.team };
    }
    return best.name;
  };
}

/**
 * Rekonstruiert Ergebnisse vergangener Spiele ohne Spielbericht aus den
 * offiziellen Tabellenwerten: Ist die Summe der erfassten Spiele kleiner
 * als die offizielle Bilanz (Spiele/Tore/S-U-N), gehört die Differenz zu
 * genau einem fehlenden Spiel. Nur wenn sie für BEIDE Teams eindeutig zu
 * genau einem Spiel passt und torseitig konsistent ist, wird das
 * Wertungsergebnis übernommen (z. B. 0:0-Wertungssieg).
 */
function reconstructLeague(league: RawLeague): RawGame[] {
  if (!league.standings.length || !league.games.length) return league.games;
  const resolve = buildNameResolver(league);

  // Summen der erfassten Spiele je Tabellenteam
  const agg = new Map<string, { played: number; gf: number; ga: number; w: number; d: number; l: number }>();
  for (const g of league.games) {
    if (g.reconstructed || !isPlayed(g)) continue;
    const rows: Array<[string, number, number]> = [
      [resolve(g.home), g.goalsHome as number, g.goalsGuest as number],
      [resolve(g.guest), g.goalsGuest as number, g.goalsHome as number],
    ];
    for (const [name, gf, ga] of rows) {
      const e = agg.get(name) ?? { played: 0, gf: 0, ga: 0, w: 0, d: 0, l: 0 };
      e.played += 1;
      e.gf += gf;
      e.ga += ga;
      if (gf > ga) e.w += 1;
      else if (gf === ga) e.d += 1;
      else e.l += 1;
      agg.set(name, e);
    }
  }

  // Offen je Team: offizielle Bilanz minus erfasste Spiele
  const open = new Map<string, { count: number; gf: number; ga: number; w: number; d: number; l: number }>();
  for (const row of league.standings) {
    const a = agg.get(row.team) ?? { played: 0, gf: 0, ga: 0, w: 0, d: 0, l: 0 };
    open.set(row.team, {
      count: row.played - a.played,
      gf: row.goalsFor - a.gf,
      ga: row.goalsAgainst - a.ga,
      w: row.won - a.w,
      d: row.draw - a.d,
      l: row.lost - a.l,
    });
  }

  const games = league.games.map((g) => ({ ...g }));
  let progress = true;
  let guard = 0;
  while (progress && guard++ < 10) {
    progress = false;
    for (const g of games) {
      if (g.reconstructed || isPlayed(g)) continue;
      if (!g.date || g.date >= SNAPSHOT_DAY) continue;
      const home = resolve(g.home);
      const guest = resolve(g.guest);
      const oh = open.get(home);
      const og = open.get(guest);
      if (!oh || !og || oh.count !== 1 || og.count !== 1) continue;
      // Tore müssen gegenlaufen konsistent sein (Heim gf = Gast ga und umgekehrt)
      if (oh.gf !== og.ga || og.gf !== oh.ga || oh.gf < 0 || og.gf < 0) continue;
      let outcome: 'home' | 'guest' | 'draw' | null = null;
      if (oh.w === 1 && og.l === 1) outcome = 'home';
      else if (og.w === 1 && oh.l === 1) outcome = 'guest';
      else if (oh.d === 1 && og.d === 1) outcome = 'draw';
      if (!outcome) continue;
      g.reconstructed = outcome;
      g.goalsHome = oh.gf;
      g.goalsGuest = og.gf;
      // Halbzeitstand ist bei einer Wertung nicht erfasst
      g.htHome = null;
      g.htGuest = null;
      open.set(home, { count: 0, gf: 0, ga: 0, w: 0, d: 0, l: 0 });
      open.set(guest, { count: 0, gf: 0, ga: 0, w: 0, d: 0, l: 0 });
      progress = true;
      break;
    }
  }
  return games;
}

/** Tabellenstand, gerechnet aus den Spielen bis einschließlich `untilDate`. */
function tableAsOf(league: RawLeague, untilDate: string | null, inclusive: boolean) {
  const bucket = new Map<string, { team: string; played: number; won: number; draw: number; lost: number; gf: number; ga: number }>();
  for (const g of league.games) {
    if (!isPlayed(g) || !g.date) continue;
    if (untilDate) {
      if (inclusive ? g.date > untilDate : g.date >= untilDate) continue;
    }
    for (const [name, goalsFor, goalsAgainst] of [
      [g.home, g.goalsHome as number, g.goalsGuest as number],
      [g.guest, g.goalsGuest as number, g.goalsHome as number],
    ] as Array<[string, number, number]>) {
      const entry = bucket.get(name) ?? { team: name, played: 0, won: 0, draw: 0, lost: 0, gf: 0, ga: 0 };
      entry.played += 1;
      entry.gf += goalsFor;
      entry.ga += goalsAgainst;
      if (goalsFor > goalsAgainst) entry.won += 1;
      else if (goalsFor === goalsAgainst) entry.draw += 1;
      else entry.lost += 1;
      bucket.set(name, entry);
    }
  }
  return [...bucket.values()]
    .map((e) => ({ ...e, diff: e.gf - e.ga, ptsPlus: e.won * 2 + e.draw }))
    .sort((a, b) => b.ptsPlus - a.ptsPlus || b.diff - a.diff || b.gf - a.gf);
}

function rankOf(rows: Array<{ team: string }>, name: string) {
  const idx = rows.findIndex((r) => r.team === name);
  return idx >= 0 ? idx + 1 : 0;
}

/** Findet den Kurznamen der JSG in den Spielen dieser Liga. */
function findJsgSide(league: RawLeague, team: RawTeam) {
  const sides = new Set<string>();
  for (const g of league.games) {
    sides.add(g.home);
    sides.add(g.guest);
  }
  const candidates = [...sides].filter((s) => /ilves|ladb/i.test(s));
  if (!candidates.length) return null;
  if (candidates.length === 1) return candidates[0];
  const wantsSecond = /2\s*$/.test(team.name);
  const withSuffix = candidates.find((c) => / 2$/.test(c));
  const withoutSuffix = candidates.find((c) => !/ 2$/.test(c));
  return (wantsSecond ? withSuffix : withoutSuffix) ?? candidates[0];
}

function formatDate(iso: string | null, weekday: string) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  const day = weekday || WEEKDAYS_DE[new Date(`${iso}T12:00:00`).getDay()] || '';
  return `${day}, ${d}.${m}.${y}`;
}

export function isoDateTime(iso: string | null, time: string) {
  if (!iso || !time) return null;
  // Hallenrunde läuft über die Zeitumstellung: grobe Zeitzonenwahl nach Monat.
  const month = Number(iso.slice(5, 7));
  const offset = month >= 4 && month <= 10 ? '+02:00' : '+01:00';
  return `${iso}T${time.padStart(5, '0')}:00${offset}`;
}

function mapsQuery(gym: string, town: string) {
  return [gym, town].filter(Boolean).join('+').replace(/[\s,]+/g, '+');
}

function categoryFromLeague(leagueName: string | null, team: RawTeam) {
  const name = (leagueName ?? '').toLowerCase();
  // Erwachsene: der Verband nennt sie "Frauen"/"Männer", im Verein heißen sie Damen/Herren.
  if (name.startsWith('frauen')) return team.name; // Damen 1 / Damen 2
  if (name.startsWith('männer')) return team.name; // Herren 1 / Herren 2
  const age = team.ageGroup || 'B';
  const gender = name.startsWith('weibliche') ? 'Weibliche' : name.startsWith('männliche') ? 'Männliche' : name.startsWith('gemischte') ? 'Gemischte' : team.gender === 'w' ? 'Weibliche' : 'Männliche';
  const prefix = gender === 'Weibliche' ? 'w' : gender === 'Männliche' ? 'm' : 'gem';
  return `${gender} ${age}-Jugend (${prefix}${age})`;
}

function seasonFromRound(round: string | null) {
  const match = /(\d{4})\/(\d{4})/.exec(round ?? '');
  return match ? `Saison ${match[1]}/${match[2]}` : 'Aktuelle Saison';
}

function buildProfile(team: RawTeam): TeamProfile {
  const leagueBase = snapshot.leagues[team.leagueId] ?? {
    id: team.leagueId,
    name: team.leagueName,
    shortName: null,
    district: team.district,
    round: null,
    updated: null,
    standings: [],
    games: [],
  };
  // Ergebnisse fehlender Berichte aus den offiziellen Tabellenwerten rekonstruieren
  const league: RawLeague = { ...leagueBase, games: reconstructLeague(leagueBase) };
  const resolve = buildNameResolver(league);
  // Kurznamen der Spiele auf die Namen der Tabelle abbilden ("R-N Löwen" -> "Rhein-Neckar Löwen")
  const canonicalNames = new Map<string, string>();
  for (const g of league.games) {
    canonicalNames.set(g.home, resolve(g.home));
    canonicalNames.set(g.guest, resolve(g.guest));
  }
  const canonical = (side: string) => canonicalNames.get(side) ?? resolve(side);
  const jsgSide = findJsgSide(league, team);
  const jsgFull = league.standings.find((r) => /ilvesheim/i.test(r.team))?.team ?? JSG_FULL_NAME;

  // Eigene Spiele chronologisch
  const ownGames = league.games
    .filter((g) => jsgSide && (g.home === jsgSide || g.guest === jsgSide))
    .slice()
    .sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '') || a.time.localeCompare(b.time));

  const gameLog: GameLogEntry[] = ownGames
    .filter((g) => isPlayed(g))
    .map((g, idx) => {
      const side = g.home === jsgSide ? 'home' : 'guest';
      const gf = (side === 'home' ? g.goalsHome : g.goalsGuest) as number;
      const ga = (side === 'home' ? g.goalsGuest : g.goalsHome) as number;
      const htGf = (side === 'home' ? g.htHome : g.htGuest) ?? 0;
      const htGa = (side === 'home' ? g.htGuest : g.htHome) ?? 0;
      const before = g.date ? tableAsOf(league, g.date, false) : [];
      const after = g.date ? tableAsOf(league, g.date, true) : [];
      const opponentSide = side === 'home' ? g.guest : g.home;
      return {
        matchDay: idx + 1,
        shortLabel: `ST ${idx + 1}`,
        date: formatDate(g.date, g.weekday),
        isoDate: g.date ?? '',
        opponent: resolve(opponentSide),
        shortOpponent: opponentSide,
        opponentRankAtMatch: rankOf(before, opponentSide) || 1,
        jsgRankAfter: rankOf(after, jsgSide ?? '') || 0,
        isHome: side === 'home',
        venue: [g.gym, g.gymTown].filter(Boolean).join(', '),
        gf,
        ga,
        htGf,
        htGa,
        result: outcomeOfGame(g, side === 'home'),
      };
    });

  // Rangverlauf aller Teams nach jedem Spieltag der aktiven Mannschaft
  // (dadurch lässt sich auch die Kurve eines Vergleichsgegners zeichnen)
  const rankHistoryByTeam = new Map<string, number[]>(
    (league.standings.length ? league.standings : []).map((row) => [row.team, [] as number[]])
  );
  for (const g of gameLog) {
    if (!g.isoDate) {
      for (const list of rankHistoryByTeam.values()) list.push(0);
      continue;
    }
    const table = tableAsOf(league, g.isoDate, true);
    const rankByTeam = new Map<string, number>();
    table.forEach((row, idx) => rankByTeam.set(canonical(row.team), idx + 1));
    const teamCount = league.standings.length || 10;
    for (const [teamName, list] of rankHistoryByTeam) {
      const previous = list.length ? list[list.length - 1] : teamCount;
      // Noch kein Spiel absolviert -> ans Tabellenende (statt 0, das die Kurve verfälscht)
      list.push(rankByTeam.get(teamName) ?? previous);
    }
  }

  // Tabelle inkl. Heim/Auswärts-Split (aus allen Ligaspielen gerechnet).
  // Punktgleiche Teams teilen sich den Platz – der Verband liefert die Zahl nur beim ersten.
  let lastRank = 0;
  const standings: StandingRow[] = (league.standings.length ? league.standings : []).map((row, idx) => {
    lastRank = row.rank || lastRank || idx + 1;
    const own = league.games.filter((g) => isPlayed(g) && (canonical(g.home) === row.team || canonical(g.guest) === row.team));
    const split = (isHome: boolean) => {
      const games = own.filter((g) => (canonical(g.home) === row.team) === isHome);
      let wins = 0;
      let draws = 0;
      let losses = 0;
      let gf = 0;
      let ga = 0;
      for (const g of games) {
        const side = canonical(g.home) === row.team ? 'home' : 'guest';
        const ownGoals = (side === 'home' ? g.goalsHome : g.goalsGuest) as number;
        const otherGoals = (side === 'home' ? g.goalsGuest : g.goalsHome) as number;
        gf += ownGoals;
        ga += otherGoals;
        const res = outcomeOfGame(g, side === 'home');
        if (res === 'S') wins += 1;
        else if (res === 'U') draws += 1;
        else losses += 1;
      }
      return { played: games.length, wins, draws, losses, gf, ga, ptsPlus: wins * 2 + draws, ptsMinus: losses * 2 + draws };
    };
    const form = own
      .slice()
      .sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '') || a.time.localeCompare(b.time))
      .slice(-5)
      .map((g) => {
        const side = canonical(g.home) === row.team ? 'home' : 'guest';
        return outcomeOfGame(g, side === 'home');
      });

    return {
      rank: lastRank,
      team: row.team,
      played: row.played,
      wins: row.won,
      draws: row.draw,
      losses: row.lost,
      goalsFor: row.goalsFor,
      goalsAgainst: row.goalsAgainst,
      diff: row.diff,
      ptsPlus: row.ptsPlus,
      ptsMinus: row.ptsMinus,
      home: split(true),
      away: split(false),
      form,
      rankHistory: rankHistoryByTeam.get(row.team) ?? [],
      isJsg: jsgSide ? row.team === jsgFull : false,
    };
  });

  // Termine & Ergebnisse als Karten
  const upcoming: MatchCard[] = ownGames
    .filter((g) => !isPlayed(g) && !isPastWithoutResult(g))
    .map((g) => {
      const isHome = g.home === jsgSide;
      return {
        id: `next-${g.id}`,
        dateStr: formatDate(g.date, g.weekday),
        timeStr: g.time ? `${g.time} Uhr` : 'Termin offen',
        isoDate: isoDateTime(g.date, g.time),
        homeTeam: isHome ? jsgFull : resolve(g.home),
        awayTeam: isHome ? resolve(g.guest) : jsgFull,
        isHome,
        venue: [g.gym, g.gymTown].filter(Boolean).join(', '),
        mapsQuery: mapsQuery(g.gym, g.gymTown),
        status: 'upcoming' as const,
        highlight: false,
        note: `${league.shortName ?? ''}${league.shortName ? ' · ' : ''}${g.weekday} ${g.dateShort}, ${g.time} Uhr`.trim(),
      };
    })
    .sort((a, b) => (a.isoDate ?? '').localeCompare(b.isoDate ?? ''));
  if (upcoming.length) upcoming[0].highlight = true;

  const completed: MatchCard[] = ownGames
    .filter((g) => isPlayed(g) || isPastWithoutResult(g))
    .map((g) => {
      const isHome = g.home === jsgSide;
      // Vergangenes Spiel ohne erfasstes Ergebnis: neutral ausweisen
      if (!isPlayed(g)) {
        return {
          id: `past-${g.id}`,
          dateStr: formatDate(g.date, g.weekday),
          timeStr: `${g.time} Uhr`,
          isoDate: isoDateTime(g.date, g.time),
          homeTeam: isHome ? jsgFull : resolve(g.home),
          awayTeam: isHome ? resolve(g.guest) : jsgFull,
          isHome,
          venue: [g.gym, g.gymTown].filter(Boolean).join(', '),
          mapsQuery: mapsQuery(g.gym, g.gymTown),
          status: 'completed' as const,
          highlight: false,
          score: '–:–',
          report: `Der Spieltag liegt zurück, ein Ergebnis wurde vom Verband bisher nicht erfasst.`,
        };
      }
      const own = (isHome ? g.goalsHome : g.goalsGuest) as number;
      const other = (isHome ? g.goalsGuest : g.goalsHome) as number;
      const res = outcomeOfGame(g, isHome);
      return {
        id: `past-${g.id}`,
        dateStr: formatDate(g.date, g.weekday),
        timeStr: `${g.time} Uhr`,
        isoDate: isoDateTime(g.date, g.time),
        homeTeam: isHome ? jsgFull : resolve(g.home),
        awayTeam: isHome ? resolve(g.guest) : jsgFull,
        isHome,
        venue: [g.gym, g.gymTown].filter(Boolean).join(', '),
        mapsQuery: mapsQuery(g.gym, g.gymTown),
        status: 'completed' as const,
        highlight: false,
        score: `${g.goalsHome}:${g.goalsGuest}`,
        htScore: g.htHome !== null && g.htGuest !== null ? `HZ ${g.htHome}:${g.htGuest}` : undefined,
        resultType: res === 'S' ? ('win' as const) : res === 'U' ? ('draw' as const) : ('loss' as const),
        report: g.reconstructed
          ? `${resultWord(res)} nach Wertung ${isHome ? 'zu Hause gegen' : 'auswärts bei'} ${resolve(isHome ? g.guest : g.home)} (${g.goalsHome}:${g.goalsGuest}, ${g.weekday} ${g.dateShort}) – Ergebnis aus den offiziellen Tabellendaten rekonstruiert, ein Spielbericht ist nicht hinterlegt.`
          : `${resultWord(res)} ${isHome ? 'zu Hause gegen' : 'auswärts bei'} ${resolve(isHome ? g.guest : g.home)} (${g.goalsHome}:${g.goalsGuest}, ${g.weekday} ${g.dateShort}) in ${[g.gym, g.gymTown].filter(Boolean).join(', ')}.`,
        reconstructed: Boolean(g.reconstructed),
        reportUrl: g.reportId && g.reportId !== '0' ? `https://spo.handball4all.de/misc/sboPublicReports.php?sGID=${g.reportId}` : undefined,
      };
    })
    .sort((a, b) => (b.isoDate ?? '').localeCompare(a.isoDate ?? ''));

  return {
    key: team.key,
    shortName: team.name,
    leagueId: team.leagueId,
    teamId: team.teamId,
    info: {
      name: jsgFull,
      category: categoryFromLeague(league.name, team),
      clubs: jsgFull.includes('Ladenburg') ? CLUBS : 'SpVgg Ilvesheim (Handball)',
      ageGroup: /^[A-E]$/.test(team.ageGroup) ? `${team.ageGroup}-Jugend` : 'Erwachsene',
      league: `${league.district ?? 'Rhein-Neckar'} – ${league.name ?? team.leagueName ?? 'Liga'}`,
      season: seasonFromRound(league.round),
      federation: FEDERATION,
      coaches: team.coaches?.length ? team.coaches : team.key === 'wB' ? COACHES_WB : [],
    },
    hasTable: standings.length > 0,
    squad: team.squad ?? [],
    reportCount: team.reportCount ?? 0,
    hasSquad: (team.squad?.length ?? 0) > 0,
    standings,
    gameLog,
    matches: [...upcoming, ...completed],
    training: enrichTraining(team.training),
    gameDiscipline: [...(team.gameDiscipline ?? [])].sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '')),
    updated: league.updated,
    source: snapshot.source,
  };
}

const cache = new Map<string, TeamProfile>();

export function buildTeamProfile(key: string): TeamProfile {
  const cached = cache.get(key);
  if (cached) return cached;
  const team = TEAM_LIST.find((t) => t.key === key) ?? TEAM_LIST[0];
  const profile = buildProfile(team);
  cache.set(key, profile);
  return profile;
}

export type HomeMatchdayGame = {
  teamKey: string;
  teamLabel: string;
  time: string;
  opponent: string;
  venue: string;
  league: string;
};

export type HomeMatchday = {
  date: string;
  dateStr: string;
  games: HomeMatchdayGame[];
};

/**
 * Nächster gemeinsamer Heimspieltag: pro Mannschaft das nächste eigene Heimspiel
 * ermitteln und alle Spiele am frühesten Datum gruppieren.
 */
export type UpcomingHomeGame = HomeMatchdayGame & { date: string; dateStr: string };

/** Nächste Heimspiele aller JSG-Mannschaften, chronologisch sortiert. */
export function buildUpcomingHomeGames(): UpcomingHomeGame[] {
  const entries: UpcomingHomeGame[] = [];
  for (const team of TEAM_LIST) {
    const league = snapshot.leagues[team.leagueId];
    if (!league) continue;
    const jsgSide = findJsgSide(league, team);
    if (!jsgSide) continue;
    const resolve = buildNameResolver(league);
    const next = league.games
      .filter((g) => !isPlayed(g) && g.date && g.home === jsgSide)
      .sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '') || a.time.localeCompare(b.time))[0];
    if (!next?.date) continue;
    entries.push({
      teamKey: team.key,
      teamLabel: teamLabel(team.key),
      time: next.time ? `${next.time} Uhr` : 'Zeit offen',
      opponent: resolve(next.guest),
      venue: [next.gym, next.gymTown].filter(Boolean).join(', '),
      league: league.shortName ?? league.name ?? team.leagueName ?? '',
      date: next.date,
      dateStr: formatDate(next.date, next.weekday),
    });
  }
  return entries.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
}

export function buildHomeMatchday(): HomeMatchday | null {
  const entries: (HomeMatchdayGame & { date: string; weekday: string })[] = [];
  for (const team of TEAM_LIST) {
    const league = snapshot.leagues[team.leagueId];
    if (!league) continue;
    const jsgSide = findJsgSide(league, team);
    if (!jsgSide) continue;
    const resolve = buildNameResolver(league);
    const next = league.games
      .filter((g) => !isPlayed(g) && g.date && g.home === jsgSide)
      .sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '') || a.time.localeCompare(b.time))[0];
    if (!next?.date) continue;
    entries.push({
      teamKey: team.key,
      teamLabel: teamLabel(team.key),
      time: next.time ? `${next.time} Uhr` : 'Zeit offen',
      opponent: resolve(next.guest),
      venue: [next.gym, next.gymTown].filter(Boolean).join(', '),
      league: league.shortName ?? league.name ?? team.leagueName ?? '',
      date: next.date,
      weekday: next.weekday,
    });
  }
  if (!entries.length) return null;
  const first = entries.reduce((min, e) => (e.date < min.date ? e : min));
  const games = entries
    .filter((e) => e.date === first.date)
    .map(({ date, weekday, ...rest }) => rest)
    .sort((a, b) => a.time.localeCompare(b.time));
  return { date: first.date, dateStr: formatDate(first.date, first.weekday), games };
}

// ------------------------------------------------------------- Spiele heute

export type TodayGame = {
  id: string;
  teamKey: string;
  teamLabel: string;
  leagueId: string;
  league: string;
  home: string;
  guest: string;
  isHome: boolean;
  time: string;
  venue: string;
  goalsHome: number | null;
  goalsGuest: number | null;
  htHome: number | null;
  htGuest: number | null;
  live: boolean;
  /** Offizielle Spielbericht-ID (handball4all, sGID) – '0' solange kein Bericht vorliegt. */
  reportId: string;
  /**
   * Epochen-ms des beobachteten Anpfiffs (Übergang nicht-live -> live).
   * Genauer als der geplante Termin, da Spiele oft verspätet beginnen.
   * Null, solange der Übergang nicht beobachtet wurde.
   */
  liveSince?: number | null;
  /**
   * Epochen-ms der zuletzt beobachteten Änderung (Tor, Halbzeitstand,
   * Spielende). Null, solange noch keine Änderung beobachtet wurde.
   */
  lastEventAt?: number | null;
};

/** Alle eigenen Spiele aller JSG-Mannschaften am Datum `dayIso` (YYYY-MM-DD). */
export function buildTodayGames(dayIso: string): TodayGame[] {
  const entries: TodayGame[] = [];
  for (const team of TEAM_LIST) {
    const league = snapshot.leagues[team.leagueId];
    if (!league?.games?.length) continue;
    const jsgSide = findJsgSide(league, team);
    if (!jsgSide) continue;
    for (const g of league.games) {
      if (g.date !== dayIso) continue;
      if (g.home !== jsgSide && g.guest !== jsgSide) continue;
      entries.push({
        id: g.id || `${team.key}-${g.home}-${g.guest}`,
        teamKey: team.key,
        teamLabel: team.name,
        leagueId: team.leagueId,
        league: league.shortName ?? league.name ?? team.leagueName ?? '',
        home: g.home,
        guest: g.guest,
        isHome: g.home === jsgSide,
        time: g.time,
        venue: [g.gym, g.gymTown].filter(Boolean).join(', '),
        // 0:0-Platzhalter ausstehender Partien neutralisieren: echte Spielstaende
        // gibt es erst mit Live-Flag (laufendes Spiel) oder mit Spielbericht.
        goalsHome: g.live || g.reportId !== '0' ? g.goalsHome : null,
        goalsGuest: g.live || g.reportId !== '0' ? g.goalsGuest : null,
        htHome: g.live || g.reportId !== '0' ? g.htHome : null,
        htGuest: g.live || g.reportId !== '0' ? g.htGuest : null,
        live: g.live,
        reportId: g.reportId ?? '0',
        liveSince: null,
        lastEventAt: null,
      });
    }
  }
  return entries.sort((a, b) => a.time.localeCompare(b.time) || a.teamKey.localeCompare(b.teamKey));
}

/** Nur für Tests: direkter Zugriff auf den aktiven Snapshot. */
export function currentSnapshot() {
  return snapshot;
}

export function teamLabel(key: string) {
  const team = TEAM_LIST.find((t) => t.key === key);
  if (!team) return key;
  return team.name;
}

export function formatFetchedAt(iso: string) {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())} Uhr`;
}

export { MONTHS_DE };


// ---------------------------------------------------------------- Textausgaben

const de = (value: number, digits = 1) => value.toFixed(digits).replace('.', ',');

const pointsOfResult = (result: string) => (result === 'S' ? 2 : result === 'U' ? 1 : 0);

const resultWord = (result: string) => (result === 'S' ? 'Sieg' : result === 'U' ? 'Remis' : 'Niederlage');

/** Kurzer Statusbericht für das Live-Panel der aktiven Mannschaft. */
export function teamStatusReport(profile: TeamProfile): string {
  const jsg = profile.standings.find((s) => s.isJsg);
  const last = profile.gameLog[profile.gameLog.length - 1];
  const next = profile.matches.find((m) => m.status === 'upcoming');
  const today = new Date().toLocaleDateString('de-DE', { day: '2-digit', month: 'long', year: 'numeric' });

  if (!profile.hasTable) {
    return `**${profile.info.name} · ${profile.info.category} (Stand: ${today})**\nFür die ${profile.info.ageGroup} führt der Verband keine Tabelle – die Runde läuft ohne Ergebniswertung.\n\n${next ? `• **Nächster Termin:** ${next.dateStr}, ${next.timeStr} – ${next.homeTeam} vs. ${next.awayTeam}\n${next.venue}` : '• Aktuell ist kein Termin hinterlegt.'}\n\nDie Daten stammen aus dem handball4all-Snapshot vom ${formatFetchedAt(SNAPSHOT_INFO.fetchedAt)}.`;
  }

  const form = jsg?.form ?? [];
  return `**Liga-Status (Stand: ${today}, ${profile.info.season}):**
Die **${profile.info.name}** (${profile.info.category}) steht in der **${profile.info.league}** nach ${jsg?.played ?? 0} Spielen auf **Platz ${jsg?.rank ?? '–'}** mit **${jsg?.ptsPlus ?? 0}:${jsg?.ptsMinus ?? 0} Punkten** (${jsg?.wins ?? 0} Siege, ${jsg?.draws ?? 0} Remis, ${jsg?.losses ?? 0} Niederlagen) und **${jsg?.goalsFor ?? 0}:${jsg?.goalsAgainst ?? 0} Toren** (${(jsg?.diff ?? 0) > 0 ? '+' : ''}${jsg?.diff ?? 0}).

${last ? `• **Letztes Ergebnis (${last.shortLabel}):** ${resultWord(last.result)} ${last.isHome ? 'zu Hause gegen' : 'auswärts bei'} ${last.opponent} (${homeScore(last)}, ${last.date}).` : '• Noch kein Spiel absolviert.'}
• **Form der letzten 5 Spiele:** ${form.length ? form.join(' – ') : '–'} (${form.reduce((acc, r) => acc + pointsOfResult(r), 0)} von ${form.length * 2} möglichen Punkten).
• **Nächstes Spiel:** ${next ? `${next.dateStr}, ${next.timeStr} – ${next.homeTeam} vs. ${next.awayTeam} (${next.venue})` : 'kein Termin hinterlegt'}

Alle Werte stammen aus dem handball4all-Snapshot vom ${formatFetchedAt(SNAPSHOT_INFO.fetchedAt)} – ohne externe Dienste, ohne API-Schlüssel.`;
}

export type TeamAnswer = { text: string; sources: Array<{ title: string; uri: string }> };

const teamSources = () =>
  PUBLIC_SOURCES.map((s) => ({ title: s.title, uri: s.url })).concat([
    { title: 'handball4all – Liga-Portal', uri: `https://www.handball4all.de/home/portal/baden-wuerttembergischer-hv#/league?ogId=216&lId=` },
  ]);

/** Regelbasierte Antworten für Mannschaften ohne gepflegte Spielerstatistiken. */
export function buildTeamAnswer(profile: TeamProfile, question: string): TeamAnswer {
  const q = question.toLowerCase();
  const sources = teamSources();
  const jsg = profile.standings.find((s) => s.isJsg);
  const next = profile.matches.find((m) => m.status === 'upcoming');
  const last = profile.gameLog[profile.gameLog.length - 1];

  if (/hallo|^hi|moin|servus|hilfe/.test(q)) {
    return {
      text: `Hallo! Ich beantworte Fragen zur **${profile.info.name}** (${profile.info.category}) direkt aus den hinterlegten Ligadaten – ohne externe Dienste. Frag mich nach Tabelle, Form, dem nächsten Spiel oder den Ergebnissen.`,
      sources,
    };
  }

  if (/tabelle|platz|punkt|rang/.test(q)) {
    if (!profile.hasTable) {
      return { text: `Für die **${profile.info.category}** führt der Verband keine Tabelle – die Runde läuft ohne Ergebniswertung.`, sources };
    }
    const rows = profile.standings
      .slice(0, 5)
      .map((r, i) => `${i + 1}. ${r.team} – ${r.ptsPlus}:${r.ptsMinus} Pkt., ${r.goalsFor}:${r.goalsAgainst}`)
      .join('\n');
    return {
      text: `**${profile.info.league}** – Stand nach ${jsg?.played ?? 0} Spielen:

${rows}

${profile.info.name}: **Platz ${jsg?.rank}** mit **${jsg?.ptsPlus}:${jsg?.ptsMinus} Punkten** und **${jsg?.goalsFor}:${jsg?.goalsAgainst} Toren**.`,
      sources,
    };
  }

  if (/nächst|naechst|termin|spielplan|wann/.test(q)) {
    const list = profile.matches
      .filter((m) => m.status === 'upcoming')
      .slice(0, 3)
      .map((m) => `• ${m.dateStr}, ${m.timeStr} – ${m.homeTeam} vs. ${m.awayTeam} (${m.venue})`)
      .join('\n');
    return { text: list ? `**Kommende Termine (${profile.info.name}):**
${list}` : 'Aktuell ist kein Termin hinterlegt.', sources };
  }

  if (/ergebnis|letzte|verlauf|form/.test(q)) {
    const list = profile.matches
      .filter((m) => m.status === 'completed' && m.score)
      .slice(0, 5)
      .map((m) => `• ${m.dateStr}: ${m.homeTeam} ${m.score} ${m.awayTeam}`)
      .join('\n');
    return {
      text: `**Letzte Ergebnisse (${profile.info.name}):**
${list || 'Noch keine Ergebnisse gemeldet.'}${last ? `

Form: ${jsg?.form.join(' – ') || '–'}` : ''}`,
      sources,
    };
  }

  return {
    text: `**${profile.info.name}** (${profile.info.category}) spielt in der ${profile.info.league}.${jsg ? ` Aktuell Platz ${jsg.rank} mit ${jsg.ptsPlus}:${jsg.ptsMinus} Punkten (${jsg.goalsFor}:${jsg.goalsAgainst} Tore).` : ''}${next ? `\nNächstes Spiel: ${next.dateStr}, ${next.timeStr} gegen ${next.isHome ? next.awayTeam : next.homeTeam}.` : ''}\n\nTipp: Für die wB-Jugend gibt es zusätzlich Spielerinnen-, 7m- und Disziplin-Statistiken.`,
    sources,
  };
}
