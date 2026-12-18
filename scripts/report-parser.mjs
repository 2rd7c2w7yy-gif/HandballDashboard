/**
 * Parser für die offiziellen Spielberichte (PDF) von handball4all.
 * Liefert pro Spiel die Mannschaftsliste mit Toren, 7m, Verwarnungen und Hinausstellungen.
 */
import { PDFParse } from 'pdf-parse';

export const REPORT_API = 'https://spo.handball4all.de/misc/sboPublicReports.php?sGID=';

/**
 * API-Key für spo.handball4all.de (HTTP Basic Auth, realm "API Access").
 * Lokal: Umgebungsvariable HANDBALL4ALL_API_KEY=<base64(user:pass)>.
 * In GitHub Actions: Secret HANDBALL4ALL_API_KEY. Leer = ohne Auth (Fallback auf Snapshot).
 */
export const API_KEY = process.env.HANDBALL4ALL_API_KEY ?? '';
export const authHeaders = () => (API_KEY ? { Authorization: `Basic ${API_KEY}` } : {});

const STAT_TOKEN = /^(\d{1,3}|\d{1,2}:\d{2}|\d+\/\d+)$/;

export async function fetchReportText(sGID) {
  try {
    const res = await fetch(`${REPORT_API}${sGID}`, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (HandballDashboard Datenabgleich)',
        Referer: 'https://www.handball4all.de/',
        ...authHeaders(),
      },
    });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.subarray(0, 5).toString() !== '%PDF-') return null;
    const parser = new PDFParse({ data: buf });
    const out = await parser.getText();
    return out.text;
  } catch {
    return null;
  }
}

export function parsePlayerLine(line) {
  const m = /^(\d{1,3})\s+(.+)$/.exec(line.trim());
  if (!m) return null;
  const rest = m[2].trim().split(/\s+/);
  let i = 0;
  let year = '';
  if (/^(19|20)\d{2}$/.test(rest[0] ?? '')) {
    year = rest[0];
    i = 1;
  }
  const stats = [];
  let j = rest.length;
  while (j > i && STAT_TOKEN.test(rest[j - 1])) {
    stats.unshift(rest[j - 1]);
    j--;
  }
  const name = rest.slice(i, j).join(' ').trim();
  if (!name || name.length < 2) return null;

  let k = 0;
  let goals = 0;
  let smGoals = 0;
  let smAtt = 0;
  let yellow = 0;
  let red = 0;
  if (stats[k] && /^\d+$/.test(stats[k])) {
    goals = Number(stats[k]);
    k++;
  }
  if (stats[k] && /^\d+\/\d+$/.test(stats[k])) {
    // "a/b" = verwandelte/verfehlte Siebenmeter -> Versuche = a + b
    const [a, b] = stats[k].split('/').map(Number);
    smGoals = a;
    smAtt = a + b;
    k++;
  }
  if (stats[k] && /^\d+$/.test(stats[k])) {
    yellow = Number(stats[k]);
    k++;
  }
  const times = stats.slice(k).filter((t) => /^\d{1,2}:\d{2}$/.test(t));
  const twoMin = times.length;
  const nums = stats.slice(k).filter((t) => /^\d+$/.test(t));
  if (nums.length) red = Number(nums[nums.length - 1]);

  return { name, year, goals, smGoals, smAtt, yellow, twoMin, red };
}

/** Liest die Mannschaftsliste eines Teams (Heim/Gast) aus dem Berichtstext. */
export function parseRoster(text, label) {
  const start = text.indexOf(`${label}:`);
  if (start < 0) return [];
  const lines = text.slice(start + label.length + 1).split('\n');
  const out = [];
  let inList = false;
  for (const raw of lines) {
    const t = raw.trim();
    if (!t) continue;
    if (/^\d{1,3}\s+\S/.test(t)) {
      inList = true;
      const p = parsePlayerLine(t);
      if (p) out.push(p);
      continue;
    }
    if (inList && /^[A-E]\s+\S/.test(t)) continue; // Offizielle A–E
    if (inList) break;
  }
  return out;
}

/** Aggregiert die Spielbericht-Roster einer Mannschaft zur Saison-Kaderstatistik. */
export function aggregateSquad(entries) {
  const map = new Map();
  for (const r of entries) {
    const key = r.name.toLowerCase();
    const e = map.get(key) ?? {
      name: r.name,
      year: r.year,
      games: 0,
      goals: 0,
      smGoals: 0,
      smAtt: 0,
      yellow: 0,
      twoMin: 0,
      red: 0,
    };
    e.games += 1;
    e.goals += r.goals;
    e.smGoals += r.smGoals;
    e.smAtt += r.smAtt;
    e.yellow += r.yellow;
    e.twoMin += r.twoMin;
    e.red += r.red;
    map.set(key, e);
  }
  return [...map.values()]
    .sort((a, b) => b.goals - a.goals || a.name.localeCompare(b.name))
    .map((e, i) => ({
      id: i + 1,
      name: e.name,
      initials: e.name
        .split(/\s+/)
        .map((w) => w[0])
        .join('')
        .slice(0, 2)
        .toUpperCase(),
      year: e.year,
      position: '',
      games: e.games,
      goals: e.goals,
      fieldGoals: e.goals - e.smGoals,
      sevenMGoals: e.smGoals,
      sevenMAttempts: e.smAtt,
      yellowCards: e.yellow,
      twoMin: e.twoMin,
      redCards: e.red,
    }));
}

/** Ermittelt den Kurznamen der JSG in den Spielen einer Liga. */
export function pickJsgSide(games, teamName) {
  const sides = new Set();
  for (const g of games) {
    sides.add(g.home);
    sides.add(g.guest);
  }
  const candidates = [...sides].filter((s) => /ilves|ladb/i.test(s));
  if (!candidates.length) return null;
  if (candidates.length === 1) return candidates[0];
  const wantsSecond = /2\s*$/.test(teamName);
  return (
    candidates.find((c) => (wantsSecond ? / 2$/.test(c) : !/ 2$/.test(c))) ?? candidates[0]
  );
}


/**
 * Liest die "Trainingszeiten" von einer Mannschaftsseite des Vereins
 * (handball-ilvesheim.de/mannschaften/<slug>/). Format im Text:
 * "Mittwoch 18.30 – 20.00 Uhr (Neckarhalle Ilvesheim)"
 */
export function parseTrainingTimes(html) {
  const i = html.toLowerCase().indexOf('trainingszeit');
  if (i < 0) return [];
  const seg = html
    .slice(i, i + 4000)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&auml;/g, 'ä')
    .replace(/&ouml;/g, 'ö')
    .replace(/&uuml;/g, 'ü')
    .replace(/&szlig;/g, 'ß')
    .replace(/&#0?39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#8211;/g, '–')
    .replace(/\s+/g, ' ');
  const re = /([A-ZÄÖÜ][a-zäöüß]+)\s+(\d{1,2})[.:](\d{2})\s*[–—-]\s*(\d{1,2})[.:](\d{2})\s*Uhr\s*\(([^)]+)\)/g;
  const out = [];
  let m;
  while ((m = re.exec(seg))) {
    out.push({
      day: m[1],
      time: `${m[2]}:${m[3]} – ${m[4]}:${m[5]} Uhr`,
      venue: m[6].trim(),
    });
  }
  return out;
}

/**
 * Parst die Trainer:innen aus dem Abschnitt zwischen "Spielklasse" und "Trainingszeiten"
 * (z. B. "Trainer Lea Paeschke 0152/52006077 Chiara Wittmann Trainingszeiten").
 * Telefonnummern und E-Mails dienen dabei als Trenner zwischen den Namen.
 */
export function parseCoaches(html) {
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#8211;/g, '–')
    .replace(/\s+/g, ' ');
  const m = text.match(/Spielklasse\s+.{0,120}?Trainer\s+(.+?)\s+Trainingszeiten/i);
  if (!m) return [];
  return m[1]
    .replace(/\b0\d{3}\s*\/\s*\d+\b/g, '|')
    .replace(/\S+@\S+/g, '|')
    .split('|')
    .map((s) => s.replace(/^Trainer(in)?\s+/i, '').trim())
    .filter((s) => s.length > 1);
}
