// Nur noch kuratierte Zusatzdaten: Trainingszeiten und Quellenlinks.
// Tabellen, Spielpläne, Ergebnisse und Kaderdaten kommen aus src/data/leagues.json (npm run fetch:data).

// Kader- und Sonderstatistiken kommen aus den offiziellen Spielberichten (PDF), siehe
// scripts/report-parser.mjs und src/data/leagues.json (Feld "squad" je Mannschaft).

export const TRAINING_SCHEDULE = [
  {
    day: 'Mittwoch',
    time: '18:30 – 20:00 Uhr',
    venue: 'Neckarhalle Ilvesheim',
    address: 'Schloßstraße / Kanalstraße, 68549 Ilvesheim',
    clubHost: 'SpVgg Ilvesheim',
    mapsUrl: 'https://www.google.com/maps/search/?api=1&query=Neckarhalle+Ilvesheim'
  },
  {
    day: 'Donnerstag',
    time: '18:45 – 20:15 Uhr',
    venue: 'Lobdengauhalle Ladenburg',
    address: 'Realschulstraße, 68526 Ladenburg',
    clubHost: 'LSV Ladenburg',
    mapsUrl: 'https://www.google.com/maps/search/?api=1&query=Lobdengauhalle+Ladenburg'
  }
];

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
