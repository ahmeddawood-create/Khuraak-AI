import { useEffect, useRef, useState } from "react";
import { Camera, CheckCircle2, History, Loader2, Mic, RotateCcw, Square, Sparkles, Trash2, Utensils } from "lucide-react";
import { analyzeMeal, commitMeal, deleteMeal, fetchRecentMeals, uploadMealImage } from "../lib/api";
import type {
  ClarifierOption,
  InputMode,
  MealAnalyzeResponse,
  MealItemEstimate,
  MealType,
  RecentMeal,
} from "../lib/types";

interface Props {
  userId: string;
  onMealSaved: () => void;
}

export function MealLogger({ userId, onMealSaved }: Props) {
  const [mealType, setMealType] = useState<MealType>("lunch");
  const [textInput, setTextInput] = useState("");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [analysis, setAnalysis] = useState<MealAnalyzeResponse | null>(null);
  const [items, setItems] = useState<MealItemEstimate[]>([]);
  const [selectedClarifiers, setSelectedClarifiers] = useState<Record<string, ClarifierOption>>({});
  const [recentMeals, setRecentMeals] = useState<RecentMeal[]>([]);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadRecent = () => {
    fetchRecentMeals(userId, 6)
      .then(setRecentMeals)
      .catch(() => {});
  };

  useEffect(() => {
    loadRecent();
  }, [userId]);

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    setImageFile(file);
    setImagePreview(file ? URL.createObjectURL(file) : null);
  };

  const toggleRecording = async () => {
    if (recording) {
      mediaRecorderRef.current?.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      chunksRef.current = [];
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      mr.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: "audio/webm" });
        setAudioBlob(blob);
        stream.getTracks().forEach((t) => t.stop());
      };
      mr.start();
      mediaRecorderRef.current = mr;
      setRecording(true);
    } catch {
      setError("Microphone permission denied or unavailable.");
    }
  };

  const handleAnalyze = async () => {
    setError(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      const res = await analyzeMeal({
        text: textInput.trim() || undefined,
        image: imageFile,
        audio: audioBlob,
      });
      setAnalysis(res);
      setItems(res.items);
      setSelectedClarifiers({});
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to analyze meal");
    } finally {
      setLoading(false);
    }
  };

  const updateMultiplier = (idx: number, multiplier: number) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, multiplier } : it)));
  };

  const clarifierDeltas = Object.values(selectedClarifiers).reduce(
    (acc, opt) => ({
      cal: acc.cal + opt.calorie_delta,
      fat: acc.fat + opt.fat_delta_g,
      carbs: acc.carbs + opt.carbs_delta_g,
      pro: acc.pro + opt.protein_delta_g,
    }),
    { cal: 0, fat: 0, carbs: 0, pro: 0 }
  );

  const totals = items.reduce(
    (acc, it) => ({
      cal: acc.cal + it.calories * it.multiplier,
      pro: acc.pro + it.protein_g * it.multiplier,
      carbs: acc.carbs + it.carbs_g * it.multiplier,
      fat: acc.fat + it.fat_g * it.multiplier,
      iron: acc.iron + it.iron_mg * it.multiplier,
      fiber: acc.fiber + it.fiber_g * it.multiplier,
    }),
    {
      cal: clarifierDeltas.cal,
      pro: clarifierDeltas.pro,
      carbs: clarifierDeltas.carbs,
      fat: clarifierDeltas.fat,
      iron: 0,
      fiber: 0,
    }
  );

  const handleCommit = async () => {
    if (!items.length) return;
    setSaving(true);
    setError(null);
    try {
      const mode: InputMode = imageFile ? "photo" : audioBlob ? "voice" : "text";
      const finalItems = [...items];
      if (clarifierDeltas.cal !== 0 || clarifierDeltas.fat !== 0) {
        finalItems.push({
          item_name: "Oil / Portion Clarifier Adjustment",
          portion_label: Object.values(selectedClarifiers)
            .map((o) => o.label)
            .join(", "),
          multiplier: 1,
          calories: Math.max(0, clarifierDeltas.cal),
          protein_g: Math.max(0, clarifierDeltas.pro),
          carbs_g: Math.max(0, clarifierDeltas.carbs),
          fat_g: Math.max(0, clarifierDeltas.fat),
          fiber_g: 0,
          iron_mg: 0,
          calcium_mg: 0,
          vit_d_mcg: 0,
          confidence: 0.9,
        });
      }
      const answersMap: Record<string, string> = {};
      for (const [qid, opt] of Object.entries(selectedClarifiers)) {
        answersMap[qid] = opt.label;
      }
      let imageUrl: string | undefined;
      if (imageFile) {
        try {
          imageUrl = await uploadMealImage(userId, imageFile);
        } catch {
          // Proceed with commit even if Storage bucket isn't configured yet
        }
      }
      const res = await commitMeal({
        user_id: userId,
        meal_type: mealType,
        input_mode: mode,
        raw_input: textInput.trim() || analysis?.detected_summary || "Logged meal",
        image_url: imageUrl,
        clarifier_answers: answersMap,
        items: finalItems,
      });
      setSuccessMsg(
        res.offline
          ? "Meal saved offline in browser storage — will sync to Supabase when reconnected."
          : "Meal logged to Supabase!"
      );
      setAnalysis(null);
      setItems([]);
      setTextInput("");
      setImageFile(null);
      setImagePreview(null);
      setAudioBlob(null);
      loadRecent();
      onMealSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save meal");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRecent = async (mealId: string) => {
    setDeletingId(mealId);
    setError(null);
    setSuccessMsg(null);
    try {
      await deleteMeal(userId, mealId);
      setRecentMeals((prev) => prev.filter((m) => m.id !== mealId));
      setConfirmDeleteId(null);
      onMealSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete meal");
    } finally {
      setDeletingId(null);
    }
  };

  const handleQuickRelog = async (meal: RecentMeal) => {
    setSaving(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await commitMeal({
        user_id: userId,
        meal_type: mealType,
        input_mode: "quick_relog",
        raw_input: meal.raw_input || "Quick Re-log",
        clarifier_answers: {},
        items: [
          {
            item_name: meal.raw_input || "Repeated Meal",
            portion_label: "1 serving (re-logged)",
            multiplier: 1,
            calories: meal.total_calories,
            protein_g: meal.total_protein_g,
            carbs_g: meal.total_carbs_g,
            fat_g: meal.total_fat_g,
            fiber_g: meal.total_fiber_g,
            iron_mg: meal.total_iron_mg,
            calcium_mg: meal.total_calcium_mg,
            vit_d_mcg: meal.total_vit_d_mcg,
            confidence: 0.95,
          },
        ],
      });
      setSuccessMsg(
        res.offline
          ? `Saved "${meal.raw_input || "meal"}" offline — will sync to Supabase when reconnected.`
          : `Re-logged "${meal.raw_input || "meal"}"!`
      );
      loadRecent();
      onMealSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Quick re-log failed");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
    <div className="grid gap-6 lg:grid-cols-2">
      {/* Left: Input Card */}
      <div className="rounded-3xl border border-stone-200/90 bg-white p-6 shadow-sm">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-display flex items-center gap-2 text-xl font-bold text-stone-900">
            <Utensils className="h-5 w-5 text-orange-600" />
            Log Pakistani Meal
          </h2>
          <select
            value={mealType}
            onChange={(e) => setMealType(e.target.value as MealType)}
            className="rounded-xl border border-stone-300 bg-[#FCF9F4] px-3 py-1.5 text-sm font-medium text-stone-800 focus:border-orange-500 focus:outline-none"
          >
            <option value="breakfast">Breakfast (Nashta)</option>
            <option value="lunch">Lunch</option>
            <option value="dinner">Dinner</option>
            <option value="snack">Snack / Chai</option>
          </select>
        </div>

        <textarea
          rows={3}
          value={textInput}
          onChange={(e) => setTextInput(e.target.value)}
          placeholder='e.g. "1 plate chicken biryani, 2 shammi kabab, half cup raita" or Roman Urdu...'
          className="w-full rounded-2xl border border-stone-300 bg-[#FCF9F4] p-3.5 text-sm text-stone-900 placeholder-stone-400 focus:border-orange-500 focus:bg-white focus:outline-none"
        />

        <div className="mt-3 flex flex-wrap gap-2">
          <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-stone-300 bg-stone-50 px-3.5 py-2 text-xs font-semibold text-stone-700 transition hover:border-amber-300 hover:bg-amber-50">
            <Camera className="h-4 w-4 text-orange-600" />
            {imageFile ? imageFile.name.slice(0, 20) : "Upload Meal Photo"}
            <input type="file" accept="image/*" onChange={handleImageChange} className="hidden" />
          </label>

          <button
            type="button"
            onClick={toggleRecording}
            className={`flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
              recording
                ? "border-rose-300 bg-rose-50 text-rose-700"
                : "border-stone-300 bg-stone-50 text-stone-700 hover:border-amber-300 hover:bg-amber-50"
            }`}
          >
            {recording ? <Square className="h-4 w-4" /> : <Mic className="h-4 w-4 text-orange-600" />}
            {recording ? "Stop Recording" : audioBlob ? "Voice Ready (Re-record)" : "Urdu / Roman Urdu Voice"}
          </button>
        </div>

        {imagePreview && (
          <img
            src={imagePreview}
            alt="Meal preview"
            className="mt-4 max-h-48 w-full rounded-2xl border border-stone-200 object-cover"
          />
        )}

        <button
          type="button"
          onClick={handleAnalyze}
          disabled={loading || (!textInput.trim() && !imageFile && !audioBlob)}
          className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-orange-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-orange-500 disabled:opacity-50"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          {loading ? "Analyzing with Gemini..." : "Analyze Macros & Micros"}
        </button>

        {error && (
          <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-700">{error}</p>
        )}
        {successMsg && (
          <p className="mt-3 flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 p-2.5 text-xs font-medium text-emerald-700">
            <CheckCircle2 className="h-4 w-4" /> {successMsg}
          </p>
        )}
      </div>

      {/* Right: Clarifier & Editable Breakdown */}
      <div className="rounded-3xl border border-stone-200/90 bg-white p-6 shadow-sm">
        <h2 className="font-display mb-3 text-xl font-bold text-stone-900">AI Breakdown &amp; Oil/Portion Clarifier</h2>
        {!analysis ? (
          <div className="flex h-56 items-center justify-center rounded-2xl border border-dashed border-stone-300 bg-[#FCF9F4] px-6 text-center text-sm text-stone-500">
            Upload a meal photo, speak in Urdu, or type your dish to inspect itemized macros.
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-stone-700">{analysis.detected_summary}</p>

            {/* Clarifier Chips */}
            {analysis.clarifier_questions.map((q) => (
              <div key={q.id} className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5">
                <p className="mb-2 text-xs font-semibold text-amber-900">{q.question}</p>
                <div className="flex flex-wrap gap-2">
                  {q.options.map((opt) => {
                    const active = selectedClarifiers[q.id]?.label === opt.label;
                    return (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() =>
                          setSelectedClarifiers((prev) => ({ ...prev, [q.id]: opt }))
                        }
                        className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                          active
                            ? "bg-amber-600 text-white shadow-xs"
                            : "border border-amber-200 bg-white text-stone-700 hover:bg-amber-100"
                        }`}
                      >
                        {opt.label}{" "}
                        {opt.calorie_delta !== 0 &&
                          `(${opt.calorie_delta > 0 ? "+" : ""}${opt.calorie_delta} kcal)`}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}

            {/* Itemized Sliders */}
            <div className="space-y-2.5">
              {items.map((item, idx) => (
                <div key={`${item.item_name}-${idx}`} className="rounded-2xl border border-stone-200 bg-[#FCF9F4] p-3.5">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-semibold text-stone-900">
                      {item.item_name}{" "}
                      <span className="text-xs font-normal text-stone-500">({item.portion_label})</span>
                    </span>
                    <span className="font-bold text-orange-600">
                      {Math.round(item.calories * item.multiplier)} kcal
                    </span>
                  </div>
                  <div className="mt-2 flex items-center gap-3 text-xs text-stone-500">
                    <span>Portion: {item.multiplier.toFixed(1)}x</span>
                    <input
                      type="range"
                      min={0.5}
                      max={2.5}
                      step={0.25}
                      value={item.multiplier}
                      onChange={(e) => updateMultiplier(idx, parseFloat(e.target.value))}
                      className="flex-1 accent-orange-600"
                    />
                    <span>Conf {Math.round(item.confidence * 100)}%</span>
                  </div>
                </div>
              ))}
            </div>

            {/* Totals Bar */}
            <div className="grid grid-cols-4 gap-2 rounded-2xl border border-stone-200 bg-stone-50 p-3 text-center text-xs">
              <div>
                <div className="text-stone-500">Calories</div>
                <div className="font-bold text-stone-900">{Math.round(totals.cal)}</div>
              </div>
              <div>
                <div className="text-stone-500">Protein</div>
                <div className="font-bold text-emerald-700">{totals.pro.toFixed(1)}g</div>
              </div>
              <div>
                <div className="text-stone-500">Iron</div>
                <div className="font-bold text-amber-700">{totals.iron.toFixed(1)}mg</div>
              </div>
              <div>
                <div className="text-stone-500">Fiber</div>
                <div className="font-bold text-lime-700">{totals.fiber.toFixed(1)}g</div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleCommit}
              disabled={saving}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-emerald-500 disabled:opacity-50"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              Save Meal to Kitchen Diary
            </button>
          </div>
        )}
      </div>
    </div>

    {recentMeals.length > 0 && (
      <div className="rounded-3xl border border-stone-200/90 bg-white p-6 shadow-sm">
        <h3 className="font-display mb-3 flex items-center gap-2 text-base font-bold text-stone-900">
          <History className="h-4 w-4 text-orange-600" />
          1-Tap Quick Re-Log (Recent Meals)
        </h3>
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {recentMeals.map((m) => (
            <div
              key={m.id}
              className="flex items-center justify-between gap-2 rounded-2xl border border-stone-200 bg-[#FCF9F4] p-3 text-xs"
            >
              <div className="min-w-0">
                <div className="truncate font-semibold text-stone-900">{m.raw_input || "Logged Meal"}</div>
                <div className="text-stone-500">
                  {Math.round(m.total_calories)} kcal · {Math.round(m.total_protein_g)}g pro
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {confirmDeleteId === m.id ? (
                  <>
                    <button
                      type="button"
                      disabled={deletingId === m.id}
                      onClick={() => handleDeleteRecent(m.id)}
                      className="rounded-xl bg-rose-600 px-2.5 py-1.5 font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                    >
                      {deletingId === m.id ? "Deleting..." : "Delete"}
                    </button>
                    <button
                      type="button"
                      disabled={deletingId === m.id}
                      onClick={() => setConfirmDeleteId(null)}
                      className="rounded-xl border border-stone-200 bg-white px-2 py-1.5 font-medium text-stone-600 hover:bg-stone-100 disabled:opacity-50"
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => handleQuickRelog(m)}
                      disabled={saving || deletingId === m.id}
                      className="flex items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-1.5 font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                    >
                      <RotateCcw className="h-3 w-3" /> Re-log
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(m.id)}
                      disabled={saving || deletingId === m.id}
                      aria-label="Delete meal log"
                      title="Delete meal log"
                      className="rounded-xl border border-stone-200 bg-white p-1.5 text-stone-400 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    )}
    </div>
  );
}
