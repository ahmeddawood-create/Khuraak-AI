import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, Save, User } from "lucide-react";
import { fetchProfile, saveProfile } from "../lib/api";
import type { UserProfile } from "../lib/types";

interface Props {
  userId: string;
  onProfileSaved: () => void;
}

export function ProfileSettings({ userId, onProfileSaved }: Props) {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [constraintsText, setConstraintsText] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [savedOffline, setSavedOffline] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    fetchProfile(userId)
      .then((p) => {
        setProfile(p);
        setConstraintsText((p.dietary_constraints || []).join(", "));
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load profile"))
      .finally(() => setLoading(false));
  }, [userId]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const updated = await saveProfile({
        ...profile,
        dietary_constraints: constraintsText
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      });
      setProfile(updated);
      setSavedOffline(Boolean(updated._offline));
      setSaved(true);
      onProfileSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save profile");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex h-40 items-center justify-center rounded-3xl border border-stone-200 bg-white text-stone-500 shadow-sm">
        <Loader2 className="mr-2 h-5 w-5 animate-spin text-orange-600" /> Loading profile &amp; taste memory...
      </div>
    );
  }

  if (!profile) {
    return (
      <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
        {error || "Profile unavailable."}
      </p>
    );
  }

  return (
    <form
      onSubmit={handleSave}
      className="mx-auto max-w-3xl space-y-5 rounded-3xl border border-stone-200/90 bg-white p-6 shadow-sm"
    >
      <div className="font-display flex items-center gap-2 text-xl font-bold text-stone-900">
        <User className="h-5 w-5 text-orange-600" />
        Goals &amp; Long-Term Taste Memory
      </div>
      <p className="text-xs text-stone-500">
        Stored in Supabase so your Fix-My-Day and Weekly Planner agents never forget your targets or constraints.
      </p>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="block text-xs font-medium text-stone-600">Display Name</label>
          <input
            type="text"
            value={profile.display_name}
            onChange={(e) => setProfile({ ...profile, display_name: e.target.value })}
            className="mt-1 w-full rounded-xl border border-stone-300 bg-[#FCF9F4] px-3 py-2 text-sm text-stone-900 focus:border-orange-500 focus:bg-white focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-stone-600">Daily Calories (kcal)</label>
          <input
            type="number"
            value={profile.daily_calorie_target}
            onChange={(e) => setProfile({ ...profile, daily_calorie_target: Number(e.target.value) })}
            className="mt-1 w-full rounded-xl border border-stone-300 bg-[#FCF9F4] px-3 py-2 text-sm text-stone-900 focus:border-orange-500 focus:bg-white focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-stone-600">Protein Target (g)</label>
          <input
            type="number"
            value={profile.daily_protein_g}
            onChange={(e) => setProfile({ ...profile, daily_protein_g: Number(e.target.value) })}
            className="mt-1 w-full rounded-xl border border-stone-300 bg-[#FCF9F4] px-3 py-2 text-sm text-stone-900 focus:border-orange-500 focus:bg-white focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-stone-600">Iron Target (mg)</label>
          <input
            type="number"
            step="0.5"
            value={profile.daily_iron_mg}
            onChange={(e) => setProfile({ ...profile, daily_iron_mg: Number(e.target.value) })}
            className="mt-1 w-full rounded-xl border border-stone-300 bg-[#FCF9F4] px-3 py-2 text-sm text-stone-900 focus:border-orange-500 focus:bg-white focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-stone-600">Fiber Target (g)</label>
          <input
            type="number"
            value={profile.daily_fiber_g}
            onChange={(e) => setProfile({ ...profile, daily_fiber_g: Number(e.target.value) })}
            className="mt-1 w-full rounded-xl border border-stone-300 bg-[#FCF9F4] px-3 py-2 text-sm text-stone-900 focus:border-orange-500 focus:bg-white focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-stone-600">Vitamin D Target (mcg)</label>
          <input
            type="number"
            step="0.5"
            value={profile.daily_vit_d_mcg}
            onChange={(e) => setProfile({ ...profile, daily_vit_d_mcg: Number(e.target.value) })}
            className="mt-1 w-full rounded-xl border border-stone-300 bg-[#FCF9F4] px-3 py-2 text-sm text-stone-900 focus:border-orange-500 focus:bg-white focus:outline-none"
          />
        </div>
      </div>

      <div>
        <label className="block text-xs font-medium text-stone-600">
          Long-Term Constraints &amp; Preferences (comma separated)
        </label>
        <input
          type="text"
          value={constraintsText}
          onChange={(e) => setConstraintsText(e.target.value)}
          placeholder="e.g. No beef, Home-cooked preferred, Hostel student - limited stove"
          className="mt-1 w-full rounded-xl border border-stone-300 bg-[#FCF9F4] px-3 py-2 text-sm text-stone-900 focus:border-orange-500 focus:bg-white focus:outline-none"
        />
      </div>

      {error && (
        <p className="rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-700">{error}</p>
      )}
      {saved && (
        <p className="flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 p-2.5 text-xs font-medium text-emerald-700">
          <CheckCircle2 className="h-4 w-4" />{" "}
          {savedOffline
            ? "Profile saved offline in browser storage — will sync to Supabase when reconnected."
            : "Profile & taste memory saved!"}
        </p>
      )}

      <button
        type="submit"
        disabled={saving}
        className="flex items-center gap-2 rounded-2xl bg-orange-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-orange-500 disabled:opacity-50"
      >
        {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
        Save Profile
      </button>
    </form>
  );
}
