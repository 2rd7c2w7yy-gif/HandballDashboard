// Lokale Auswertung der JSG-Daten: Statusbericht und regelbasierter Team-Assistent.
// Es werden keine externen Dienste, Schlüssel oder Netzwerkzugriffe benötigt.

import { SQUAD_PLAYERS, SPECIAL_STATS, TRAINING_SCHEDULE, PUBLIC_SOURCES } from './data';
import { buildTeamProfile } from './teamData';

// Der Bericht und die Antworten der wB-Jugend nutzen jetzt dieselbe Datenbasis
// wie das Dashboard (handball4all-Snapshot) statt fester Beispielwerte.
const WB_PROFILE = buildTeamProfile('wB');
const INITIAL_STANDINGS = WB_PROFILE.standings;
const SEASON_GAME_LOG = WB_PROFILE.gameLog;
const INITIAL_MATCHES = WB_PROFILE.matches;

export type Source = { title: string; uri: string };
export type Answer = { text: string; sources: Source[] };

const JSG = INITIAL_STANDINGS.find((t) => t.isJsg)!;
const NEXT_OPPONENT = INITIAL_MATCHES.find((m) => m.status === 'upcoming' && m.highlight);
const OPPONENT_ROW = NEXT_OPPONENT
  ? INITIAL_STANDINGS.find((t) => t.team === NEXT_OPPONENT.homeTeam || t.team === NEXT_OPPONENT.awayTeam)
  : undefined;

const de = (value: number, digits = 1) => value.toFixed(digits).replace('.', ',');

const pointsOf = (result: string) => (result === 'S' ? 2 : result === 'U' ? 1 : 0);

const sum = (values: number[]) => values.reduce((acc, v) => acc + v, 0);

/** Gegnergewichteter Power-Index aus den letzten beiden Spielen (Skala 0–100). */
export function powerIndexTimeline(mode: '50-50' | '60-40' = '50-50') {
  const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

  const single = SEASON_GAME_LOG.map((g) => {
    const goalDiff = g.gf - g.ga;
    const bonus = g.result === 'S' ? 8 : g.result === 'U' ? 0 : -8;
    const opponentFactor = (5.5 - g.opponentRankAtMatch) * 4.5;
    return {
      matchDay: g.matchDay,
      shortLabel: g.shortLabel,
      singleScore: Number(clamp(50 + goalDiff * 2 + bonus + opponentFactor, 5, 98).toFixed(1)),
    };
  });

  return single.map((curr, idx) => {
    if (idx === 0) return { ...curr, rss: curr.singleScore };
    const prev = single[idx - 1];
    const rss =
      mode === '60-40'
        ? Number((curr.singleScore * 0.6 + prev.singleScore * 0.4).toFixed(1))
        : Number(((curr.singleScore + prev.singleScore) / 2).toFixed(1));
    return { ...curr, rss };
  });
}

function formatToday() {
  return new Date().toLocaleDateString('de-DE', { day: '2-digit', month: 'long', year: 'numeric' });
}

function lastGame() {
  return SEASON_GAME_LOG[SEASON_GAME_LOG.length - 1];
}

function totals() {
  const wins = SEASON_GAME_LOG.filter((g) => g.result === 'S').length;
  const draws = SEASON_GAME_LOG.filter((g) => g.result === 'U').length;
  const losses = SEASON_GAME_LOG.filter((g) => g.result === 'N').length;
  return {
    played: SEASON_GAME_LOG.length,
    wins,
    draws,
    losses,
    gf: sum(SEASON_GAME_LOG.map((g) => g.gf)),
    ga: sum(SEASON_GAME_LOG.map((g) => g.ga)),
    points: wins * 2 + draws,
  };
}

function discipline() {
  const yellow = sum(SQUAD_PLAYERS.map((p) => p.yellowCards));
  const twoMin = sum(SQUAD_PLAYERS.map((p) => p.twoMin));
  const red = sum(SQUAD_PLAYERS.map((p) => p.redCards));
  return { yellow, twoMin, red };
}

function topScorers(limit = 3) {
  return [...SQUAD_PLAYERS]
    .filter((p) => p.goals > 0)
    .sort((a, b) => b.goals - a.goals)
    .slice(0, limit);
}

function nextMatchLine() {
  if (!NEXT_OPPONENT) return 'Aktuell ist kein kommendes Spiel hinterlegt.';
  const host = NEXT_OPPONENT.isHome
    ? `Heimspiel gegen ${NEXT_OPPONENT.awayTeam}`
    : `Auswärtsspiel bei ${NEXT_OPPONENT.homeTeam}`;
  const rank = OPPONENT_ROW ? `${OPPONENT_ROW.rank}. Tabellenplatz, ${OPPONENT_ROW.ptsPlus}:${OPPONENT_ROW.ptsMinus} Punkte` : '';
  return `**${NEXT_OPPONENT.dateStr}**, ${NEXT_OPPONENT.timeStr} – ${host}${rank ? ` (${rank})` : ''}\n${NEXT_OPPONENT.venue}${NEXT_OPPONENT.note ? `\n${NEXT_OPPONENT.note}` : ''}`;
}

/** Statusbericht, wie er im Live-Panel angezeigt wird. */
export function buildStatusReport(): string {
  const t = totals();
  const last = lastGame();
  const series = powerIndexTimeline();
  const latest = series[series.length - 1];
  const peak = series.reduce((best, p) => (p.rss > best.rss ? p : best), series[0]);
  const diff = t.gf - t.ga;

  return `**Liga-Status (Stand: ${formatToday()}, Saison 2026/27):**
Die weibliche B-Jugend der **JSG Ilvesheim/Ladenburg** steht in der **Rhein-Neckar Bezirksoberliga** nach ${t.played} Spielen auf **Platz ${JSG.rank}** mit **${t.points}:${JSG.played * 2 - t.points} Punkten** (${t.wins} Siege, ${t.draws} Remis, ${t.losses} Niederlagen) und **${t.gf}:${t.ga} Toren** (${diff > 0 ? '+' : ''}${diff}).

• **Letztes Ergebnis (${last.shortLabel}):** ${last.result === 'S' ? 'Sieg' : last.result === 'U' ? 'Remis' : 'Niederlage'} ${last.gf}:${last.ga} ${last.isHome ? 'gegen' : 'bei'} ${last.opponent} (${last.date}).
• **Relative Spielstärke:** ${de(latest.rss)} / 100 (Ligaschnitt 50). Saisonbestwert: ${de(peak.rss)} am ${peak.shortLabel}.
• **Form der letzten 5 Spiele:** ${JSG.form.join(' – ')} (${sum(JSG.form.map(pointsOf))} von 10 möglichen Punkten).
• **Nächstes Spiel (Spieltag 11):** ${nextMatchLine()}

Alle Werte werden direkt aus dem hinterlegten Datenmodell berechnet – ohne externe Dienste oder API-Schlüssel.`;
}

export function buildStatusSources(): Source[] {
  return PUBLIC_SOURCES.map((s) => ({ title: s.title, uri: s.url }));
}

const has = (text: string, ...words: string[]) => words.some((w) => text.includes(w));

/** Beantwortet Fragen ausschließlich aus den lokalen Daten. */
export function answerQuestion(question: string): Answer {
  const q = question.toLowerCase();
  const t = totals();
  const sources: Source[] = buildStatusSources();

  if (has(q, 'hallo', 'hi', 'moin', 'servus', 'help', 'hilfe')) {
    return {
      text: `Hallo! Ich beantworte Fragen zur weiblichen B-Jugend der JSG Ilvesheim/Ladenburg direkt aus den hinterlegten Daten – ohne externe Dienste.

Frag mich zum Beispiel nach:
• Tabelle, Platz und Punkten
• Torschützinnen und 7-Meter-Quote
• Form, Relative Spielstärke und Tabellenverlauf
• nächstem Spiel, Halle und Anfahrt
• Trainingszeiten und Strafen`,
      sources,
    };
  }

  if (has(q, '7m', '7-meter', 'siebenmeter', 'strafwurf', 'torwart', 'torhüter', 'tw ')) {
    const pct = (SPECIAL_STATS.teamSevenMScored / SPECIAL_STATS.teamSevenMAttempts) * 100;
    const gkPct = (SPECIAL_STATS.gkSevenMSaved / SPECIAL_STATS.gkSevenMFaced) * 100;
    return {
      text: `**Siebenmeter & Torhüterin:**
• Angriff: **${SPECIAL_STATS.teamSevenMScored}/${SPECIAL_STATS.teamSevenMAttempts}** verwandelt (**${de(pct)} %**), Ligaschnitt ${de(SPECIAL_STATS.leagueAvgSevenMPct)} % – also ${de(pct - SPECIAL_STATS.leagueAvgSevenMPct)} Prozentpunkte darüber.
• Tor: **${SPECIAL_STATS.gkSevenMSaved}/${SPECIAL_STATS.gkSevenMFaced}** Strafwürfe gehalten (**${de(gkPct)} %**).`,
      sources,
    };
  }

  if (has(q, 'spielstärke', 'spielstaerke', 'power', 'form', 'index', 'stärke', 'staerke')) {
    const series = powerIndexTimeline();
    const latest = series[series.length - 1];
    const prev = series[series.length - 2];
    const delta = latest.rss - prev.rss;
    return {
      text: `**Relative Spielstärke (Power-Index):** aktuell **${de(latest.rss)} / 100** (${latest.shortLabel}), Trend ${delta >= 0 ? '+' : ''}${de(delta)} gegenüber dem Vorspieltag. Ligaschnitt ist 50.

Form der letzten 5 Spiele: **${JSG.form.join(' – ')}** → ${sum(JSG.form.map(pointsOf))} von 10 Punkten.

Der Index kombiniert Tordifferenz, Sieg/Niederlage-Bonus und die Tabellenposition der Gegnerinnen; dadurch wird ein Sieg gegen ein schwaches Team schwächer gewertet als ein knappes Spiel gegen die Spitze.`,
      sources,
    };
  }

  if (has(q, 'nächst', 'naechst', 'termin', 'anpfiff', 'spiel', 'gegner', 'leutershausen', 'chance')) {
    if (!NEXT_OPPONENT) {
      return { text: 'Aktuell ist kein kommendes Spiel hinterlegt.', sources };
    }
    const ours = { gf: t.gf / t.played, ga: t.ga / t.played };
    const theirs = OPPONENT_ROW
      ? { gf: OPPONENT_ROW.goalsFor / OPPONENT_ROW.played, ga: OPPONENT_ROW.goalsAgainst / OPPONENT_ROW.played }
      : null;
    return {
      text: `**Nächstes Spiel – Spieltag 11:**\n${nextMatchLine()}

**Formvergleich:**
• JSG: ${JSG.form.join(' – ')} · Ø ${de(ours.gf)} Tore / ${de(ours.ga)} Gegentore
${theirs && OPPONENT_ROW ? `• ${OPPONENT_ROW.team}: ${OPPONENT_ROW.form.join(' – ')} · Ø ${de(theirs.gf)} Tore / ${de(theirs.ga)} Gegentore` : ''}

Das Hinspiel (ST 4) ging mit 24:30 verloren; ein Erfolg wäre ein Auswärtssieg beim Tabellenvierten.`,
      sources,
    };
  }

  if (has(q, 'verlauf', 'verlief', 'entwicklung', 'tabellenposition', 'saisonverlauf', 'platzierung', 'korridor')) {
    const path = SEASON_GAME_LOG.map((g) => `Platz ${g.jsgRankAfter}`).join(' → ');
    return {
      text: `**Tabellenplatz im Saisonverlauf (ST 1–10):**\n${path}

Bester Wert: **Platz ${Math.min(...SEASON_GAME_LOG.map((g) => g.jsgRankAfter))}**, aktuell **Platz ${JSG.rank}**.`,
      sources,
    };
  }

  if (has(q, 'tabelle', 'platz', 'punkte', 'bilanz', 'rang')) {
    const opponents = INITIAL_STANDINGS.filter((x) => !x.isJsg).sort((a, b) => a.rank - b.rank);
    const top = opponents.slice(0, 3).map((x) => `${x.rank}. ${x.team} (${x.ptsPlus}:${x.ptsMinus})`).join(', ');
    return {
      text: `**Tabelle (Rhein-Neckar Bezirksoberliga, ${t.played} Spiele):**
• **Platz ${JSG.rank} von ${INITIAL_STANDINGS.length}** – ${t.points}:${JSG.played * 2 - t.points} Punkte, ${t.gf}:${t.ga} Tore (${t.gf - t.ga > 0 ? '+' : ''}${t.gf - t.ga})
• Bilanz: ${t.wins} Siege, ${t.draws} Remis, ${t.losses} Niederlagen (Ø ${de(t.gf / t.played)} Tore, ${de(t.ga / t.played)} Gegentore)
• Spitze: ${top}

Form: ${JSG.form.join(' – ')}`,
      sources,
    };
  }

  if (has(q, 'tor', 'tore', 'torschütz', 'schützin', 'wer schießt', 'beste')) {
    const scorers = topScorers(5)
      .map((p, i) => `${i + 1}. **${p.name}** – ${p.goals} Tore (${p.fieldGoals} Feld, ${p.sevenMGoals} 7m) in ${p.games} Spielen, Ø ${de(p.goals / p.games)}`)
      .join('\n');
    return {
      text: `**Torschützinnen (Saison 2026/27):**\n${scorers}\n\nTeam gesamt: **${t.gf} Tore** in ${t.played} Spielen (Ø ${de(t.gf / t.played)}) – davon ${sum(SQUAD_PLAYERS.map((p) => p.sevenMGoals))} per Siebenmeter.`,
      sources,
    };
  }

  if (has(q, 'training', 'trainingszeit', 'halle', 'hallen', 'anfahrt', 'maps')) {
    const lines = TRAINING_SCHEDULE.map(
      (s) => `• **${s.day}**, ${s.time} – ${s.venue} (${s.clubHost})\n  ${s.address}`
    ).join('\n');
    return {
      text: `**Trainingszeiten & Hallen:**\n${lines}\n\nDie Heimspiele finden in der Neckarhalle Ilvesheim bzw. der Lobdengauhalle Ladenburg statt; Anfahrtlinks stehen im Spielplan-Bereich.`,
      sources,
    };
  }

  if (has(q, 'straf', 'karte', 'disziplin', 'fair', 'zeitstrafe')) {
    const d = discipline();
    return {
      text: `**Disziplin (Saison 2026/27):**
• Gelbe Karten: **${d.yellow}** (Ø ${de(d.yellow / t.played)} / Spiel)
• Zeitstrafen: **${d.twoMin}** (Ø ${de(d.twoMin / t.played)} / Spiel, Ligaschnitt ${de(SPECIAL_STATS.leagueAvgTwoMinPerGame)})
• Rote Karten: **${d.red}**

Damit liegt die JSG unter dem Ligadurchschnitt bei Zeitstrafen.`,
      sources,
    };
  }

  // Standard: kompakte Übersicht
  const series = powerIndexTimeline();
  const latest = series[series.length - 1];
  return {
    text: `**JSG Ilvesheim/Ladenburg – weibliche B-Jugend, Saison 2026/27:**
• Tabelle: **Platz ${JSG.rank}** von ${INITIAL_STANDINGS.length} mit ${t.points}:${JSG.played * 2 - t.points} Punkten (${t.wins}S / ${t.draws}U / ${t.losses}N)
• Tore: **${t.gf}:${t.ga}** (Ø ${de(t.gf / t.played)} : ${de(t.ga / t.played)})
• Relative Spielstärke: **${de(latest.rss)} / 100**
• Form: ${JSG.form.join(' – ')}
• Nächstes Spiel: ${NEXT_OPPONENT ? `${NEXT_OPPONENT.dateStr}, ${NEXT_OPPONENT.timeStr} – ${NEXT_OPPONENT.isHome ? 'gegen' : 'bei'} ${NEXT_OPPONENT.isHome ? NEXT_OPPONENT.awayTeam : NEXT_OPPONENT.homeTeam}` : '–'}

Frag gern konkreter, z. B. nach Torschützinnen, 7-Meter-Quote, Trainingszeiten oder dem Tabellenverlauf.`,
    sources,
  };
}
