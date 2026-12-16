# HandballDashboard

Sport-Analytics-Webapp (React + Vite + TypeScript + Tailwind CSS + recharts + lucide-react) für die
**weibliche B-Jugend der JSG Ilvesheim/Ladenburg** (SpVgg Ilvesheim & LSV Ladenburg) –
Rhein-Neckar Bezirksoberliga, Saison 2026/27.

## Features

- Übersicht: KPIs, Countdown zum nächsten Spiel, Tabellen-/Verlaufs-Charts, Heim-/Auswärts-Bilanz
- Statistiken & Analyse: Tabellenplatz-Verlauf (ST 1–10), Relative Spielstärke (Power-Index),
  Spiel-für-Spiel-Torverlauf, Halbzeit-Analyse, Head-to-Head vs. nächster Gegner,
  7-Meter-/Torwart-Statistik, Liga-Benchmark (Offense vs. Defense)
- Tabelle & Liga: Gesamt-/Heim-/Auswärts-Tabelle mit Formkurve
- Spielplan & Ergebnisse inkl. Hallen und Google-Maps-Routen
- Kader: sortierbare Torschützinnen-Tabelle, Trainerinnen, Trainingszeiten
- Status-Panel und Team-Assistent: berechnen Tabellenstand, Form, Torschützinnen und Termine
  direkt aus den hinterlegten Daten – ohne API-Key, ohne externe Dienste, vollständig offline
- Öffentliche Quellen (Vereins- und Verbandseiten) als Links zum Nachlesen

## Start

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # Produktion-Build nach dist/
npm run preview  # Build lokal ausliefern
npm run test:ui  # Selbsttest: Logik (assistant.ts) + UI (App.tsx in jsdom)
```

Voraussetzung: Node.js 18+ (getestet mit Node 22).

## Tests

`npm run test:ui` bündelt `src/assistant.ts` und `src/App.tsx` mit esbuild und
prüft beides ohne Browser und ohne Netzwerk (81 Prüfungen, `fetch` wird im Test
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
