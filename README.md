# HandballDashboard

Sport-Analytics-Webapp (React + Vite + TypeScript + Tailwind CSS + recharts + lucide-react) für die
**weibliche B-Jugend der JSG Ilvesheim/Ladenburg** (SpVgg Ilvesheim & LSV Ladenburg) –
Rhein-Neckar Bezirksoberliga, Saison 2026/27.

## Datenstand & Aktualisierung (mit API-Key)

**API-Key:** `spo.handball4all.de` verlangt HTTP Basic Auth (Realm „API Access“).
Der Key wird **nie im Client** verwendet, sondern nur server-seitig:
- lokal: `export HANDBALL4ALL_API_KEY=<base64(user:pass)>` (siehe `.env.example`)
- GitHub Actions: Repo-Secret `HANDBALL4ALL_API_KEY`

**Automatisch einmal am Tag:** Workflow `.github/workflows/update-data.yml`
läuft täglich 05:30 Uhr (Cron) + manuell per „Run workflow“, führt
`node scripts/fetch-teams.mjs` mit dem Secret aus und committed `leagues.json`
(Deploy auf GitHub Pages folgt automatisch).

**Beim Seitenaufruf / per Button:** Die App prüft beim Laden, ob der Snapshot
älter als 24 h ist (`isStale`), und lädt dann den neuesten Stand von
`raw.githubusercontent.com` (CORS-frei, ohne Key) – gecacht in localStorage.
Über die rote Schaltfläche **„Aktualisieren“** im Header wird derselbe Check
jederzeit manuell ausgelöst.

Alle angezeigten Daten stammen aus einem lokalen Snapshot (`src/data/leagues.json`,
Stand siehe `fetchedAt`). Spiele nach dem Snapshot-Tag werden als „anstehend“ geführt,
auch wenn sie inzwischen gespielt sind – die App zeigt diesen Datenstand transparent an
(gelber Hinweis auf der Übersicht und im Spielplan).

Aktualisierung: lokal `npm run fetch:data` ausführen (holt Liga-Daten von handball4all,
Kader/7m-Statistiken aus den PDF-Spielberichten, Trainingszeiten und Trainer:innen von
den Vereinsseiten), dann `npm run build` und deployen. Tests: `npm run test:ui` (inkl.
Plausibilitäts-Checks für alle 9 Mannschaften: Tabelle = Spiellog = Kader-Summe = Heim+Auswärts).

## Mannschaften

Oben in der App lässt sich zwischen den Mannschaften wechseln:
**Jugend** wA, wB, wC, mB, mC · **Erwachsene** Damen 1, Damen 2 (SG Ilvesheim/Ladenburg) sowie
Herren 1, Herren 2 (SpVgg Ilvesheim). Alle neun Teams haben eine geführte Tabelle, sodass
Tabelle, Spielplan, Ergebnisse, Halbzeiten und alle Analysen verfügbar sind. Kader- und
Einzelstatistiken (Tore, 7m, Karten, Zeitstrafen) werden für **alle** Mannschaften aus den
offiziellen Spielberichten (PDF) ausgewertet.

## Daten

- Tabellen, alle Saisonspiele inkl. Halbzeitstände, Hallen und Termine kommen aus dem
  handball4all-Snapshot `src/data/leagues.json` (`npm run fetch:data` →
  `scripts/fetch-teams.mjs`; Quelle
  `https://spo.handball4all.de/service/if_g_json.php?cmd=ps&og=216&cl=<lId>&ca=1`).
  Die App liest nur diese Datei – kein API-Key, kein Netzwerkzugriff zur Laufzeit.
- Kaderdaten je Mannschaft (`squad` in `leagues.json`) stammen aus den offiziellen
  Spielberichten (`sboPublicReports.php?sGID=…`, PDF). `scripts/report-parser.mjs` liest die
  Mannschaftslisten (Tore, 7m, Verwarnungen, Hinausstellungen) und aggregiert sie pro Saison.
  Reicht die Liga-API mal nicht (Rate-Limit), genügt `npm run fetch:data -- --squad-only`.
- `src/teamData.ts` rechnet daraus je Mannschaft Tabelle (inkl. Heim/Auswärts-Split, Form,
  Rangverlauf), Spiellog, Spielkarten und Kader.
- `src/data.ts` enthält nur noch kuratierte Zusatzdaten (Quellenlinks). Trainingszeiten und Trainer:innen je Mannschaft kommen von den Vereinsseiten (handball-ilvesheim.de) und liegen in `src/data/leagues.json`; der Team-Assistent beantwortet Fragen immer zur aktuell ausgewählten Mannschaft. Übersicht „Nächster Heimspieltag“: alle JSG-Mannschaften mit Uhrzeit, Gegner und Halle am frühesten Datum mit Heimspielen (buildHomeMatchday).

## Features

- Mannschafts-Auswahl für Jugend (wA–mC) und Erwachsene (Damen 1/2, Herren 1/2) inkl. Snapshot-Zeitstempel
- Übersicht: KPIs, Countdown zum nächsten Spiel, Tabellen-/Verlaufs-Charts, Heim-/Auswärts-Bilanz
- Statistiken & Analyse: Tabellenplatz-Verlauf, Relative Spielstärke (Power-Index),
  Spiel-für-Spiel-Torverlauf, Halbzeit-Analyse, Head-to-Head vs. nächster Gegner,
  7-Meter-/Torwart-Statistik, Liga-Benchmark (Offense vs. Defense)
- Tabelle & Liga: Gesamt-/Heim-/Auswärts-Tabelle mit Formkurve
- Spielplan & Ergebnisse inkl. Hallen und Google-Maps-Routen
- Kader: sortierbare Torschützen-Tabelle je Mannschaft (aus den Spielberichten), Trainingszeiten
- Status-Panel und Team-Assistent: berechnen Tabellenstand, Form, Torschützinnen und Termine
  direkt aus den hinterlegten Daten – ohne API-Key, ohne externe Dienste, vollständig offline
- Öffentliche Quellen (Vereins- und Verbandseiten) als Links zum Nachlesen

## Start

```bash
npm install
npm run dev         # http://localhost:5173
npm run build       # Produktion-Build nach dist/
npm run preview     # Build lokal ausliefern
npm run test:ui     # Selbsttest: Logik + UI (App.tsx in jsdom, 99 Prüfungen)
npm run fetch:data  # Ligen + Spielberichte neu holen (schreibt src/data/leagues.json)
npm run fetch:data -- --squad-only  # nur Kaderdaten aus den PDF-Spielberichten aktualisieren
```

Voraussetzung: Node.js 18+ (getestet mit Node 22).

## Tests

`npm run test:ui` bündelt `src/assistant.ts` und `src/App.tsx` mit esbuild und
prüft beides ohne Browser und ohne Netzwerk (109 Prüfungen, `fetch` wird im Test
hart blockiert):

- **Logik:** Power-Index-Zeitreihe (10 Spieltage, Wertebereich), Statusbericht,
  Quellenliste sowie alle Fragepfade des Assistenten (7m-Quote, Form, Tabelle,
  Torschützinnen, Training, Disziplin, Fallback inkl. Zahlenformat `51,0`).
- **UI (jsdom):** alle sechs Tabs, Suche, Sortierung, Spielplan-Filter,
  Status-Button, Assistenten-Chat und Dark Mode.

## Deployment

Bei jedem Push auf `main` baut `.github/workflows/deploy.yml` die App und
veröffentlicht sie als Pages-Artifact (Source: **GitHub Actions**):

https://2rd7c2w7yy-gif.github.io/HandballDashboard/

Der Produktion-Build läuft unter dem Unterpfad `/HandballDashboard/`
(siehe `base` in `vite.config.ts`); der Dev-Server bleibt unter `/`.
