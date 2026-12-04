import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, PlusCircle, Sparkles, Zap } from "lucide-react";
import { commitMeal, explainNutrientGap, fetchHeatmap, runFixMyDay } from "../lib/api";
import type { ExplainGapResponse, FixDayResponse, FixDaySuggestion, HeatmapResponse } from "../lib/types";

interface Props {
  userId: string;
  refreshKey: number;
  onMealLogged?: () => void;
}

const HEATMAP_METRICS = [
  { key: "calories", label: "Calories", unit: "kcal" },
  { key: "protein_g", label: "Protein", unit: "g" },
  { key: "fiber_g", label: "Fiber", unit: "g" },
  { key: "iron_mg", label: "Iron", unit: "mg" },
  { key: "calcium_mg", label: "Calcium", unit: "mg" },
  { key: "vit_d_mcg", label: "Vitamin D", unit: "mcg" },
] as const;

export function NutrientDashboard({ userId, refreshKey, onMealLogged }: Props) {
  const [heatmap, setHeatmap] = useState<HeatmapResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [fixDay, setFixDay] = useState<FixDayResponse | null>(null);
  const [fixLoading, setFixLoading] = useState(false);
  const [loggingFixIdx, setLoggingFixIdx] = useState<number | null>(null);
  const [loggedFixMsg, setLoggedFixMsg] = useState<string | null>(null);
  const [gapExplain, setGapExplain] = useState<ExplainGapResponse | null>(null);
  const [gapLoading, setGapLoading] = useState(false);
  const [gapError, setGapError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchHeatmap(userId)
      .then((res) => {
        if (active) setHeatmap(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load heatmap");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId, refreshKey]);

  const handleFixDay = async () => {
    setFixLoading(true);
    setLoggedFixMsg(null);
    setError(null);
    try {
      setFixDay(await runFixMyDay(userId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Fix My Day failed");
    } finally {
      setFixLoading(false);
    }
  };

  const handleLogFix = async (suggestion: FixDaySuggestion, idx: number) => {
    setLoggingFixIdx(idx);
    setError(null);
    setLoggedFixMsg(null);
    try {
      const estCarbs = Math.max(
        0,
        Math.round(((suggestion.adds_calories - suggestion.adds_protein_g * 4) * 0.55) / 4)
      );
      const estFat = Math.max(
        0,
        Math.round(((suggestion.adds_calories - suggestion.adds_protein_g * 4) * 0.45) / 9)
      );
      await commitMeal({
        user_id: userId,
        meal_type: suggestion.meal_type || "snack",
        input_mode: "quick_relog",
        raw_input: `${suggestion.title} (Fix-My-Day)`,
        clarifier_answers: { source: suggestion.source_type },
        items: [
          {
            item_name: suggestion.title,
            portion_label: "1 serving (Fix-My-Day)",
            multiplier: 1,
            calories: Math.max(0, suggestion.adds_calories),
            protein_g: Math.max(0, suggestion.adds_protein_g),
            carbs_g: estCarbs,
            fat_g: estFat,
            fiber_g: Math.max(0, suggestion.adds_fiber_g || 0),
            iron_mg: Math.max(0, suggestion.adds_iron_mg || 0),
            calcium_mg: Math.max(0, suggestion.adds_calcium_mg || 0),
            vit_d_mcg: Math.max(0, suggestion.adds_vit_d_mcg || 0),
            confidence: 0.9,
          },
        ],
      });
      setLoggedFixMsg(`Logged "${suggestion.title}" to today's diary!`);
      onMealLogged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to log suggestion");
    } finally {
      setLoggingFixIdx(null);
    }
  };

  const handleCellClick = async (nutrientLabel: string, date: string) => {
    setGapLoading(true);
    setGapError(null);
    setError(null);
    try {
      setGapExplain(await explainNutrientGap(userId, nutrientLabel, date));
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Gap analysis failed";
      setGapError(msg);
      setError(msg);
    } finally {
      setGapLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex h-48 items-center justify-center rounded-3xl border border-stone-200 bg-white text-stone-500 shadow-sm">
        <Loader2 className="mr-2 h-5 w-5 animate-spin text-orange-600" /> Loading 7-day nutrition data...
      </div>
    );
  }

  const todayRow = heatmap?.days[heatmap.days.length - 1];
  const targets = heatmap?.targets;

  const cellColor = (val: number, target: number) => {
    if (val === 0) return "bg-stone-100 text-stone-400 border border-stone-200/70";
    const ratio = val / target;
    if (ratio >= 0.85) return "bg-emerald-100 text-emerald-800 border border-emerald-300";
    if (ratio >= 0.55) return "bg-amber-100 text-amber-800 border border-amber-300";
    return "bg-rose-100 text-rose-800 border border-rose-300";
  };

  return (
    <div className="space-y-6">
      {error && (
        <p className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">{error}</p>
      )}

      {/* Top Row: Today Summary + Fix My Day */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="rounded-3xl border border-stone-200/90 bg-white p-6 shadow-sm lg:col-span-2">
          <h2 className="font-display mb-4 text-lg font-bold text-stone-900">Today&apos;s Plate Progress</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: "Calories", val: todayRow?.calories || 0, target: targets?.calories || 2000, unit: "kcal", bar: "bg-orange-500" },
              { label: "Protein", val: todayRow?.protein_g || 0, target: targets?.protein_g || 90, unit: "g", bar: "bg-emerald-600" },
              { label: "Iron", val: todayRow?.iron_mg || 0, target: targets?.iron_mg || 14, unit: "mg", bar: "bg-amber-500" },
              { label: "Fiber", val: todayRow?.fiber_g || 0, target: targets?.fiber_g || 28, unit: "g", bar: "bg-lime-600" },
            ].map((m) => (
              <div key={m.label} className="rounded-2xl border border-stone-200/70 bg-[#FCF9F4] p-3.5">
                <div className="text-xs font-medium text-stone-500">{m.label}</div>
                <div className="mt-1 text-lg font-bold text-stone-900">
                  {Math.round(m.val)} <span className="text-xs font-normal text-stone-500">/ {m.target} {m.unit}</span>
                </div>
                <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-stone-200/80">
                  <div
                    className={`h-full rounded-full ${m.bar}`}
                    style={{ width: `${Math.min(100, (m.val / m.target) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
          {heatmap && heatmap.low_nutrients.length > 0 && (
            <div className="mt-4 flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
              Weekly Desi Deficiency Radar: Low in{" "}
              <span className="font-semibold">{heatmap.low_nutrients.map((n) => n.trim()).join(", ")}</span>. Click any red cell below for local fixes.
            </div>
          )}
        </div>

        {/* Fix My Day Agent Card */}
        <div className="flex flex-col justify-between rounded-3xl border border-orange-200 bg-gradient-to-br from-orange-50 via-amber-50/70 to-white p-6 shadow-sm">
          <div>
            <h2 className="font-display flex items-center gap-2 text-lg font-bold text-stone-900">
              <Zap className="h-4 w-4 text-orange-600" />
              &ldquo;Fix My Day&rdquo; Rescue Agent
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-stone-600">
              Checks your remaining targets + Supabase meal history for a delicious tonight tweak.
            </p>
          </div>
          <button
            type="button"
            onClick={handleFixDay}
            disabled={fixLoading}
            className="mt-5 flex items-center justify-center gap-2 rounded-2xl bg-orange-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-orange-500 disabled:opacity-50"
          >
            {fixLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {fixLoading ? "Querying Kitchen History..." : "Fix My Remaining Macros"}
          </button>
        </div>
      </div>

      {fixDay && (
        <div className="rounded-3xl border border-emerald-200 bg-white p-6 shadow-sm">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium text-stone-700">{fixDay.summary}</p>
            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
              Remaining: {Math.round(fixDay.remaining_calories)} kcal · {Math.round(fixDay.remaining_protein_g)}g protein
            </span>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {fixDay.suggestions.map((s, idx) => (
              <div key={idx} className="flex flex-col justify-between rounded-2xl border border-stone-200 bg-[#FCF9F4] p-4">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-stone-900">{s.title}</span>
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-amber-800">
                      {s.meal_type}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-stone-600">{s.description}</p>
                </div>
                <div className="mt-3 space-y-2.5">
                  <div className="text-xs font-semibold text-emerald-700">
                    +{s.adds_protein_g}g protein · +{s.adds_calories} kcal · +{s.adds_iron_mg}mg iron
                  </div>
                  <button
                    type="button"
                    onClick={() => handleLogFix(s, idx)}
                    disabled={loggingFixIdx !== null}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
                  >
                    {loggingFixIdx === idx ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <PlusCircle className="h-3.5 w-3.5" />
                    )}
                    {loggingFixIdx === idx ? "Logging..." : "Log This Fix"}
                  </button>
                </div>
              </div>
            ))}
          </div>
          {loggedFixMsg && (
            <div className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              {loggedFixMsg}
            </div>
          )}
        </div>
      )}

      {/* 7-Day Nutrient Gap Heatmap */}
      <div className="overflow-x-auto rounded-3xl border border-stone-200/90 bg-white p-6 shadow-sm">
        <h2 className="font-display mb-3 text-lg font-bold text-stone-900">
          7-Day Nutrient Gap Heatmap <span className="font-sans text-xs font-normal text-stone-500">(Click any cell to ask the agent)</span>
        </h2>
        <table className="w-full min-w-[600px] border-separate border-spacing-1.5 text-xs">
          <thead>
            <tr className="text-stone-500">
              <th className="text-left font-semibold">Nutrient</th>
              {heatmap?.days.map((d) => (
                <th key={d.date} className="text-center font-semibold">
                  {d.date.slice(5)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {HEATMAP_METRICS.map((metric) => {
              const target = targets ? targets[metric.key] : 100;
              return (
                <tr key={metric.key}>
                  <td className="py-1 font-semibold text-stone-800">
                    {metric.label} <span className="font-normal text-stone-400">({target}{metric.unit})</span>
                  </td>
                  {heatmap?.days.map((d) => {
                    const val = d[metric.key];
                    return (
                      <td key={`${metric.key}-${d.date}`}>
                        <button
                          type="button"
                          onClick={() => handleCellClick(metric.label, d.date)}
                          className={`w-full rounded-xl py-2.5 text-center font-semibold transition hover:scale-[1.02] hover:shadow-xs ${cellColor(
                            val,
                            target
                          )}`}
                        >
                          {Math.round(val)}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {(gapLoading || gapError || gapExplain) && (
        <div className="rounded-3xl border border-amber-200 bg-white p-6 shadow-sm">
          {gapLoading ? (
            <div className="flex items-center gap-2 text-sm text-stone-600">
              <Loader2 className="h-4 w-4 animate-spin text-orange-600" /> Diagnosing gap from your past meals...
            </div>
          ) : gapError ? (
            <div className="flex items-center gap-2 text-sm text-red-700">
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" /> {gapError}
            </div>
          ) : (
            gapExplain && (
              <div className="space-y-2.5 text-sm">
                <h3 className="font-display text-base font-bold text-amber-800">
                  Why {gapExplain.nutrient} is low &amp; how to fix it
                </h3>
                <p className="text-stone-700">{gapExplain.diagnosis}</p>
                <div className="grid gap-4 pt-2 sm:grid-cols-2 text-xs">
                  <div className="rounded-2xl bg-emerald-50/70 p-3.5 border border-emerald-200/70">
                    <div className="font-semibold text-emerald-800">From your past meals:</div>
                    <ul className="mt-1.5 list-disc space-y-1 pl-4 text-stone-700">
                      {gapExplain.recommended_past_meals.map((m, i) => (
                        <li key={i}>{m}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="rounded-2xl bg-orange-50/70 p-3.5 border border-orange-200/70">
                    <div className="font-semibold text-orange-800">Cheap local fixes:</div>
                    <ul className="mt-1.5 list-disc space-y-1 pl-4 text-stone-700">
                      {gapExplain.local_budget_fixes.map((m, i) => (
                        <li key={i}>{m}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
}
