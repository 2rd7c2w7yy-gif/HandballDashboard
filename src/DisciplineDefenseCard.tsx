// Kennzahl "Disziplin & Abwehr": Zusammenhang zwischen eigenen 2-Minuten-Strafen
// und Gegentoren im selben Spiel – aus den offiziellen Spielberichten (echte Daten,
// keine Modellannahmen). Die echte "Unterzahl-Effektivität" (Tore während der
// Unterzahl) ist ohne zeitgestempelte Tor-Ereignisse nicht berechenbar.

import { Shield, AlertCircle, TrendingUp, Info } from 'lucide-react';
import {
  ResponsiveContainer,
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  Cell,
} from 'recharts';
import type { GameDiscipline } from './teamData';
import { disciplineMetrics } from './discipline';

type Props = {
  gameDiscipline: GameDiscipline[];
  teamLabel: string;
};

const fmt1 = (v: number) => v.toFixed(1).replace('.', ',');

export default function DisciplineDefenseCard({ gameDiscipline, teamLabel }: Props) {
  const m = disciplineMetrics(gameDiscipline);
  if (!m) return null;
  const { r, avgTwoMin, avgGa, calmGa, roughGa, strength, verdict } = m;
  const xs = gameDiscipline.map((g) => g.twoMin);

  const data = gameDiscipline.map((g) => ({
    twoMin: g.twoMin,
    ga: g.ga,
    date: g.date,
    opponent: g.opponent,
    gf: g.gf,
  }));

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
        <h2 className="text-lg sm:text-xl font-extrabold flex items-center gap-2">
          <Shield className="w-6 h-6 text-red-600" />
          Disziplin &amp; Abwehr – {teamLabel}
        </h2>
        <span className="text-xs text-slate-500 dark:text-slate-400">
          Eigene 2-Minuten-Strafen vs. Gegentore, je Spiel ({gameDiscipline.length} Spiele mit Spielbericht)
        </span>
      </div>
      <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mb-4">
        Zusammenhang zwischen eigener Disziplin und Gegentoren im selben Spiel – berechnet aus den
        offiziellen Spielberichten (kein Kausalitätsnachweis).
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
            Ø 2-Minuten-Strafen / Spiel
          </span>
          <span className="text-2xl font-black text-red-600 dark:text-red-400 tabular-nums">{fmt1(avgTwoMin)}</span>
        </div>
        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
            Korrelation Strafen ↔ Gegentore
          </span>
          <span className="text-2xl font-black text-slate-900 dark:text-white tabular-nums">
            r = {fmt1(r)}
          </span>
          <span className="text-[11px] text-slate-500 dark:text-slate-400 block">{strength} Zusammenhang</span>
        </div>
        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
            Sauber vs. strapaziös (Median-Split)
          </span>
          <span className="text-2xl font-black text-slate-900 dark:text-white tabular-nums">
            {fmt1(calmGa)} : {fmt1(roughGa)}
          </span>
          <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Ø Gegentore je Gruppe</span>
        </div>
      </div>

      <div className="mt-5 flex items-stretch gap-1">
        <span
          className="text-[11px] text-slate-400 dark:text-slate-500 whitespace-nowrap select-none self-center"
          style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}
          aria-label="Y-Achse: Gegentore"
        >
          Gegentore →
        </span>
        <div className="flex-1 h-64">
          <ResponsiveContainer width="100%" height="100%">
            <ScatterChart margin={{ top: 10, right: 20, left: -12, bottom: 20 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" />
              <XAxis
                type="number"
                dataKey="twoMin"
                name="2-Min-Strafen"
                domain={[0, 'dataMax + 1']}
                tickCount={Math.max(2, (Math.max(...xs) ?? 0) + 1)}
                label={{ value: 'Eigene 2-Minuten-Strafen', position: 'insideBottom', offset: -12, fontSize: 11 }}
                stroke="#94a3b8"
                tick={{ fontSize: 11 }}
              />
              <YAxis
                type="number"
                dataKey="ga"
                name="Gegentore"
                domain={[0, 'dataMax + 2']}
                stroke="#94a3b8"
                tick={{ fontSize: 11 }}
              />
            <Tooltip
              content={({ active, payload }: { active?: boolean; payload?: any[] }) => {
                if (!active || !payload?.length) return null;
                const g = payload[0].payload;
                return (
                  <div className="bg-slate-900/95 text-white p-3 rounded-xl border border-slate-700 shadow-xl text-xs">
                    <div className="font-bold text-red-400 mb-1">{g.opponent}</div>
                    <div>{g.date}</div>
                    <div className="mt-1">
                      {g.twoMin} × 2 Minuten · <strong>{g.ga} Gegentore</strong> · Ergebnis {g.gf}:{g.ga}
                    </div>
                  </div>
                );
              }}
            />
            <ReferenceLine
              x={avgTwoMin}
              stroke="#dc2626"
              strokeDasharray="4 4"
              label={{ value: 'Ø Strafen', position: 'top', fontSize: 10, fill: '#dc2626' }}
            />
            <ReferenceLine
              y={avgGa}
              stroke="#2563eb"
              strokeDasharray="4 4"
              label={{ value: 'Ø Gegentore', position: 'right', fontSize: 10, fill: '#2563eb' }}
            />
            <Scatter data={data}>
              {data.map((d, i) => (
                <Cell key={i} fill={d.ga > avgGa ? '#dc2626' : '#0e7490'} />
              ))}
            </Scatter>
            </ScatterChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="mt-4 flex flex-col sm:flex-row items-start sm:items-center gap-2 text-xs sm:text-sm">
        {r >= 0.25 ? (
          <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700 dark:text-amber-400">
            <TrendingUp className="w-4 h-4 flex-shrink-0" /> {verdict}.
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-600 dark:text-slate-300">
            <AlertCircle className="w-4 h-4 flex-shrink-0" /> {verdict}.
          </span>
        )}
        <span className="inline-flex items-center gap-1.5 text-slate-400 dark:text-slate-500 sm:ml-auto">
          <Info className="w-3.5 h-3.5 flex-shrink-0" /> Echte „Unterzahl-Effektivität“ bräuchte
          Tor-Zeitpunkte – nicht in den Spielberichten enthalten.
        </span>
      </div>
    </div>
  );
}
