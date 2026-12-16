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
- Live-Sync & KI-Assistent (Gemini mit Google Search Grounding) sowie öffentliche Quellen

## Start

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # Produktion-Build nach dist/
npm run preview  # Build lokal ausliefern
```

Voraussetzung: Node.js 18+ (getestet mit Node 22).

## Deployment

Der Workflow `.github/workflows/deploy.yml` baut die App bei jedem Push auf `main`
und schreibt das Ergebnis nach `docs/` (inkl. `.nojekyll`). GitHub Pages liefert
dieses Verzeichnis aus:

- Repo-Settings → Pages → Source: **Deploy from a branch**
- Branch: `main`, Folder: **`/docs`**

Veröffentlichte Adresse:

https://2rd7c2w7yy-gif.github.io/HandballDashboard/

Der Produktion-Build läuft unter dem Unterpfad `/HandballDashboard/`
(siehe `base` in `vite.config.ts`); der Dev-Server bleibt unter `/`.
