// Nur noch kuratierte Zusatzdaten: Quellenlinks.
// Tabellen, Spielpläne, Ergebnisse, Kader- und Trainingsdaten kommen aus
// src/data/leagues.json (npm run fetch:data, Trainingszeiten von den Vereinsseiten).

// Kader- und Sonderstatistiken kommen aus den offiziellen Spielberichten (PDF), siehe
// scripts/report-parser.mjs und src/data/leagues.json (Feld "squad" je Mannschaft).

export const PUBLIC_SOURCES = [
  {
    title: 'SpVgg Ilvesheim Handball – wB-Jugend',
    subtitle: 'Offizielle Mannschaftsseite, Kader & Trainingszeiten in Ilvesheim',
    url: 'https://www.handball-ilvesheim.de/mannschaften/wb-jugend/',
    badge: 'Stammverein'
  },
  {
    title: 'LSV Ladenburg Handball – wB-Jugend',
    subtitle: 'Offizielle Teamseite der Spielgemeinschaft beim LSV Ladenburg',
    url: 'https://handball-ladenburg.de/teams/jugend_wb/',
    badge: 'Stammverein'
  },
  {
    title: 'LSV Ladenburg – Spielberichte & News-Blog',
    subtitle: 'Aktuelle Wochenend-Berichte aller JSG-Jugendmannschaften',
    url: 'https://handball-ladenburg.de/blog/',
    badge: 'Spielberichte'
  },
  {
    title: 'Handball.net / Handball4all Baden-Württemberg',
    subtitle: 'Offizielles Liga-Portal: Rhein-Neckar Bezirksoberliga wJB 2026/27',
    url: 'https://www.handball.net/',
    badge: 'Verband / Tabelle'
  }
];
