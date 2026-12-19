// Lokale Auswertung der JSG-Daten: Statusbericht und regelbasierter Team-Assistent.
// Es werden keine externen Dienste, Schlüssel oder Netzwerkzugriffe benötigt.
// Alle Antworten werden aus dem Profil der aktuell ausgewählten Mannschaft berechnet.

import { PUBLIC_SOURCES } from './data';
import { buildTeamProfile, homeScore, type TeamProfile } from './teamData';

const WB_PROFILE = buildTeamProfile('wB');

export type Source = { title: string; uri: string };
export type Answer = { text: string; sources: Source[] };

const de = (value: number, digits = 1) => value.toFixed(digits).replace('.', ',');

const pointsOf = (result: string) => (result === 'S' ? 2 : result === 'U' ? 1 : 0);

const sum = (values: number[]) => values.reduce((acc, v) => acc + v, 0);

const jsgOf = (p: TeamProfile) => p.standings.find((t) => t.isJsg);
const nextOf = (p: TeamProfile) => p.matches.find((m) => m.status === 'upcoming' && m.highlight) ?? p.matches.find((m) => m.status === 'upcoming');
const oppRowOf = (p: TeamProfile) => {
  const next = nextOf(p);
  if (!next) return undefined;
  return p.standings.find((t) => t.team === next.homeTeam || t.team === next.awayTeam);
};

/** Gegnergewichteter Power-Index aus den letzten beiden Spielen (Skala 0–100). */
export function powerIndexTimeline(mode: '50-50' | '60-40' = '50-50', profile: TeamProfile = WB_PROFILE) {
  const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

  const single = profile.gameLog.map((g) => {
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

function lastGame(profile: TeamProfile) {
  return profile.gameLog[profile.gameLog.length - 1];
}

function totals(profile: TeamProfile) {
  const log = profile.gameLog;
  const wins = log.filter((g) => g.result === 'S').length;
  const draws = log.filter((g) => g.result === 'U').length;
  const losses = log.filter((g) => g.result === 'N').length;
  return {
    played: log.length,
    wins,
    draws,
    losses,
    gf: sum(log.map((g) => g.gf)),
    ga: sum(log.map((g) => g.ga)),
    points: wins * 2 + draws,
  };
}

function discipline(profile: TeamProfile) {
  const yellow = sum(profile.squad.map((p) => p.yellowCards));
  const twoMin = sum(profile.squad.map((p) => p.twoMin));
  const red = sum(profile.squad.map((p) => p.redCards));
  return { yellow, twoMin, red };
}

function topScorers(profile: TeamProfile, limit = 3) {
  return [...profile.squad]
    .filter((p) => p.goals > 0)
    .sort((a, b) => b.goals - a.goals)
    .slice(0, limit);
}

function nextMatchLine(profile: TeamProfile) {
  const next = nextOf(profile);
  if (!next) return 'Aktuell ist kein kommendes Spiel hinterlegt.';
  const oppRow = oppRowOf(profile);
  const host = next.isHome
    ? `Heimspiel gegen ${next.awayTeam}`
    : `Auswärtsspiel bei ${next.homeTeam}`;
  const rank = oppRow ? `${oppRow.rank}. Tabellenplatz, ${oppRow.ptsPlus}:${oppRow.ptsMinus} Punkte` : '';
  return `**${next.dateStr}**, ${next.timeStr} – ${host}${rank ? ` (${rank})` : ''}\n${next.venue}${next.note ? `\n${next.note}` : ''}`;
}

/** Statusbericht, wie er im Live-Panel angezeigt wird. */
export function buildStatusReport(profile: TeamProfile = WB_PROFILE): string {
  const t = totals(profile);
  const jsg = jsgOf(profile);
  const last = lastGame(profile);
  const series = powerIndexTimeline('50-50', profile);
  const latest = series[series.length - 1];
  const peak = series.reduce((best, p) => (p.rss > best.rss ? p : best), series[0]);
  const diff = t.gf - t.ga;
  const md = t.played + 1;

  return `**Liga-Status (Stand: ${formatToday()}, ${profile.info.season}):**
Die **${profile.info.category}** der **${profile.info.name}** steht in der **${profile.info.league}** nach ${t.played} Spielen auf **Platz ${jsg?.rank ?? '–'}** mit **${t.points}:${t.played * 2 - t.points} Punkten** (${t.wins} Siege, ${t.draws} Remis, ${t.losses} Niederlagen) und **${t.gf}:${t.ga} Toren** (${diff > 0 ? '+' : ''}${diff}).

• **Letztes Ergebnis (${last.shortLabel}):** ${last.result === 'S' ? 'Sieg' : last.result === 'U' ? 'Remis' : 'Niederlage'} ${last.isHome ? 'zu Hause gegen' : 'auswärts bei'} ${last.opponent} (${homeScore(last)}, ${last.date}).
• **Relative Spielstärke:** ${de(latest.rss)} / 100 (Ligaschnitt 50). Saisonbestwert: ${de(peak.rss)} am ${peak.shortLabel}.
• **Form der letzten 5 Spiele:** ${(jsg?.form ?? []).join(' – ')} (${sum((jsg?.form ?? []).map(pointsOf))} von ${(jsg?.form ?? []).length * 2} möglichen Punkten).
• **Nächstes Spiel (Spieltag ${md}):** ${nextMatchLine(profile)}

Alle Werte werden direkt aus dem hinterlegten Datenmodell berechnet – ohne externe Dienste oder API-Schlüssel.`;
}

export function buildStatusSources(): Source[] {
  return PUBLIC_SOURCES.map((s) => ({ title: s.title, uri: s.url }));
}

const has = (text: string, ...words: string[]) => words.some((w) => text.includes(w));

/** Beantwortet Fragen ausschließlich aus den lokalen Daten der ausgewählten Mannschaft. */
export function answerQuestion(question: string, profile: TeamProfile = WB_PROFILE): Answer {
  const q = question.toLowerCase();
  const t = totals(profile);
  const jsg = jsgOf(profile);
  const next = nextOf(profile);
  const oppRow = oppRowOf(profile);
  const sources: Source[] = buildStatusSources();
  const cat = profile.info.category;

  if (!profile.hasTable) {
    return {
      text: `Für die **${cat}** führt der Verband keine Wertungstabelle – ich kann dir aber Spieltermine und Ergebnisse aus dem Snapshot nennen.`,
      sources,
    };
  }

  if (has(q, 'hallo', 'hi', 'moin', 'servus', 'help', 'hilfe')) {
    return {
      text: `Hallo! Ich beantworte Fragen zur **${cat}** der JSG Ilvesheim/Ladenburg direkt aus den hinterlegten Daten – ohne externe Dienste.

Frag mich zum Beispiel nach:
• Tabelle, Platz und Punkten
• Torschützinnen und 7-Meter-Quote
• Form, Relative Spielstärke und Tabellenverlauf
• nächstem Spiel, Halle und Anfahrt
• Trainingszeiten, Trainerteam und Strafen`,
      sources,
    };
  }

  if (has(q, 'trainer', 'trainier', 'coach', 'betreuung')) {
    const coaches = profile.info.coaches;
    return {
      text: coaches.length
        ? `**Trainerteam der ${cat}:** ${coaches.map((c) => `**${c}**`).join(', ')} (laut Mannschaftsseite des Stammvereins).`
        : `Für die **${cat}** ist auf der Vereinsseite aktuell kein Trainerteam hinterlegt.`,
      sources,
    };
  }

  if (has(q, '7m', '7-meter', 'siebenmeter', 'strafwurf', 'torwart', 'torhüter', 'tw ')) {
    const smGoals = sum(profile.squad.map((p) => p.sevenMGoals));
    const smAtt = sum(profile.squad.map((p) => p.sevenMAttempts));
    const pct = smAtt > 0 ? (smGoals / smAtt) * 100 : 0;
    return {
      text: `**Siebenmeter (${profile.info.season}, aus den offiziellen Spielberichten):**
• Angriff: **${smGoals}/${smAtt}** verwandelt (**${de(pct)} %**).
• Gehaltene 7-Meter der Torhüterinnen werden in den Spielberichten nicht ausgewiesen.`,
      sources,
    };
  }

  if (has(q, 'spielstärke', 'spielstaerke', 'power', 'form', 'index', 'stärke', 'staerke')) {
    const series = powerIndexTimeline('50-50', profile);
    const latest = series[series.length - 1];
    const prev = series[series.length - 2];
    const delta = latest.rss - (prev?.rss ?? latest.rss);
    return {
      text: `**Relative Spielstärke (Power-Index):** aktuell **${de(latest.rss)} / 100** (${latest.shortLabel}), Trend ${delta >= 0 ? '+' : ''}${de(delta)} gegenüber dem Vorspieltag. Ligaschnitt ist 50.

Form der letzten ${(jsg?.form ?? []).length} Spiele: **${(jsg?.form ?? []).join(' – ')}** → ${sum((jsg?.form ?? []).map(pointsOf))} von ${(jsg?.form ?? []).length * 2} Punkten.

Der Index kombiniert Tordifferenz, Sieg/Niederlage-Bonus und die Tabellenposition der Gegner; dadurch wird ein Sieg gegen ein schwaches Team schwächer gewertet als ein knappes Spiel gegen die Spitze.`,
      sources,
    };
  }

  if (has(q, 'nächst', 'naechst', 'termin', 'anpfiff', 'spiel', 'gegner', 'chance')) {
    if (!next) {
      return { text: 'Aktuell ist kein kommendes Spiel hinterlegt.', sources };
    }
    const ours = { gf: t.gf / Math.max(t.played, 1), ga: t.ga / Math.max(t.played, 1) };
    const theirs = oppRow
      ? { gf: oppRow.goalsFor / Math.max(oppRow.played, 1), ga: oppRow.goalsAgainst / Math.max(oppRow.played, 1) }
      : null;
    const prevMeeting = profile.gameLog.find(
      (g) => next && (g.opponent === next.homeTeam || g.opponent === next.awayTeam)
    );
    const md = t.played + 1;
    return {
      text: `**Nächstes Spiel – Spieltag ${md}:**\n${nextMatchLine(profile)}

**Formvergleich:**
• JSG: ${(jsg?.form ?? []).join(' – ')} · Ø ${de(ours.gf)} Tore / ${de(ours.ga)} Gegentore
${theirs && oppRow ? `• ${oppRow.team}: ${oppRow.form.join(' – ')} · Ø ${de(theirs.gf)} Tore / ${de(theirs.ga)} Gegentore` : ''}
${prevMeeting ? `\nDas Hinspiel (${prevMeeting.shortLabel}) endete ${homeScore(prevMeeting)} aus Heimsicht – ${prevMeeting.result === 'S' ? 'ein Sieg für uns' : 'eine Niederlage für uns'}.` : ''}`,
      sources,
    };
  }

  if (has(q, 'verlauf', 'verlief', 'entwicklung', 'tabellenposition', 'saisonverlauf', 'platzierung', 'korridor')) {
    const path = profile.gameLog.map((g) => `Platz ${g.jsgRankAfter}`).join(' → ');
    return {
      text: `**Tabellenplatz im Saisonverlauf (${profile.gameLog[0]?.shortLabel ?? 'ST 1'}–${profile.gameLog[profile.gameLog.length - 1]?.shortLabel ?? 'ST ' + t.played}):**\n${path}

Bester Wert: **Platz ${Math.min(...profile.gameLog.map((g) => g.jsgRankAfter))}**, aktuell **Platz ${jsg?.rank ?? '–'}**.`,
      sources,
    };
  }

  if (has(q, 'tabelle', 'platz', 'punkte', 'bilanz', 'rang')) {
    const opponents = profile.standings.filter((x) => !x.isJsg).sort((a, b) => a.rank - b.rank);
    const top = opponents.slice(0, 3).map((x) => `${x.rank}. ${x.team} (${x.ptsPlus}:${x.ptsMinus})`).join(', ');
    return {
      text: `**Tabelle (${profile.info.league}, ${t.played} Spiele):**
• **Platz ${jsg?.rank} von ${profile.standings.length}** – ${t.points}:${t.played * 2 - t.points} Punkte, ${t.gf}:${t.ga} Tore (${t.gf - t.ga > 0 ? '+' : ''}${t.gf - t.ga})
• Bilanz: ${t.wins} Siege, ${t.draws} Remis, ${t.losses} Niederlagen (Ø ${de(t.gf / Math.max(t.played, 1))} Tore, ${de(t.ga / Math.max(t.played, 1))} Gegentore)
• Spitze: ${top}

Form: ${(jsg?.form ?? []).join(' – ')}`,
      sources,
    };
  }

  if (has(q, 'tor', 'tore', 'torschütz', 'schützin', 'wer schießt', 'beste')) {
    const scorers = topScorers(profile, 5)
      .map((p, i) => `${i + 1}. **${p.name}** – ${p.goals} Tore (${p.fieldGoals} Feld, ${p.sevenMGoals} 7m) in ${p.games} Spielen, Ø ${de(p.goals / Math.max(p.games, 1))}`)
      .join('\n');
    return {
      text: `**Top-Torschützen der ${cat} (${profile.info.season}):**\n${scorers || '–'}\n\nTeam gesamt: **${t.gf} Tore** in ${t.played} Spielen (Ø ${de(t.gf / Math.max(t.played, 1))}) – davon ${sum(profile.squad.map((p) => p.sevenMGoals))} per Siebenmeter.`,
      sources,
    };
  }

  if (has(q, 'training', 'trainingszeit', 'halle', 'hallen', 'anfahrt', 'maps')) {
    const lines = profile.training.map(
      (s) => `• **${s.day}**, ${s.time} – ${s.venue} (${s.clubHost})\n  ${s.address}`
    ).join('\n');
    return {
      text: lines
        ? `**Trainingszeiten & Hallen der ${cat}:**\n${lines}\n\nDie Heimspiele finden in der Neckarhalle Ilvesheim bzw. der Lobdengauhalle Ladenburg statt; Anfahrtlinks stehen im Spielplan-Bereich.`
        : `Für die **${cat}** sind aktuell keine Trainingszeiten hinterlegt.`,
      sources,
    };
  }

  if (has(q, 'straf', 'karte', 'disziplin', 'fair', 'zeitstrafe')) {
    const d = discipline(profile);
    return {
      text: `**Disziplin (${profile.info.season}):**
• Gelbe Karten: **${d.yellow}** (Ø ${de(d.yellow / Math.max(t.played, 1))} / Spiel)
• Zeitstrafen: **${d.twoMin}** (Ø ${de(d.twoMin / Math.max(t.played, 1))} / Spiel)
• Rote Karten: **${d.red}**
`,
      sources,
    };
  }

  // Standard: kompakte Übersicht
  const series = powerIndexTimeline('50-50', profile);
  const latest = series[series.length - 1];
  return {
    text: `**${profile.info.name} – ${cat}, ${profile.info.season}:**
• Tabelle: **Platz ${jsg?.rank ?? '–'}** von ${profile.standings.length} mit ${t.points}:${t.played * 2 - t.points} Punkten (${t.wins}S / ${t.draws}U / ${t.losses}N)
• Tore: **${t.gf}:${t.ga}** (Ø ${de(t.gf / Math.max(t.played, 1))} : ${de(t.ga / Math.max(t.played, 1))})
• Relative Spielstärke: **${de(latest.rss)} / 100**
• Form: ${(jsg?.form ?? []).join(' – ')}
• Nächstes Spiel: ${next ? `${next.dateStr}, ${next.timeStr} – ${next.isHome ? 'gegen' : 'bei'} ${next.isHome ? next.awayTeam : next.homeTeam}` : '–'}

Frag gern konkreter, z. B. nach Torschützinnen, 7-Meter-Quote, Trainingszeiten oder dem Tabellenverlauf.`,
    sources,
  };
}
