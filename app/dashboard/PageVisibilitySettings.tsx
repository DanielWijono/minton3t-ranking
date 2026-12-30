"use client";

import { useState } from "react";
import { usePageVisibility } from "@/app/components/PageVisibility";
import { canChangePageVisibility, isPageVisible, MIN_VISIBLE_PAGE_MESSAGE } from "@/lib/pageVisibility";

const pages = [
    { label: "Leaderboard", setting: "leaderboard_visible" },
    { label: "Points", setting: "points_visible" },
    { label: "Rank Movement", setting: "rank_movement_visible" },
] as const;

export default function PageVisibilitySettings() {
    const { visibility, loadError, refresh, save } = usePageVisibility();
    const [saving, setSaving] = useState(false);
    const [status, setStatus] = useState("");
    const [error, setError] = useState("");

    async function change(setting: (typeof pages)[number]["setting"], visible: boolean) {
        setSaving(true);
        setStatus("Saving…");
        setError("");
        try {
            await save(setting, visible);
            setStatus("Saved.");
        } catch (cause) {
            setStatus("");
            setError(cause instanceof Error && cause.message === MIN_VISIBLE_PAGE_MESSAGE ? MIN_VISIBLE_PAGE_MESSAGE : "Could not save page visibility. Try again.");
        } finally {
            setSaving(false);
        }
    }

    return <section aria-labelledby="page-visibility-heading" className="mb-10! rounded-xl border border-[#2a3f5f] bg-[#162036] p-5!">
        <h2 id="page-visibility-heading" className="text-lg font-semibold">Public page visibility</h2>
        <fieldset disabled={!visibility || loadError || saving} aria-labelledby="page-visibility-heading" aria-describedby="visibility-rule" className="mt-2 flex flex-wrap gap-x-6">
            {pages.map(({ label, setting }) => {
                const checked = isPageVisible(visibility,setting);
                const unavailable = setting === "rank_movement_visible" && visibility?.rank_movement_visible === undefined;
                const canToggle = canChangePageVisibility(visibility,setting,!checked);
                return <label key={setting} className="flex min-h-11 items-center gap-3 text-sm">
                    <input type="checkbox" checked={checked} disabled={unavailable || !canToggle} onChange={event => void change(setting, event.target.checked)} className="size-4 accent-[#d4a853] disabled:cursor-not-allowed" />
                    Show {label}
                </label>;
            })}
        </fieldset>
        <p id="visibility-rule" className="mt-1 text-xs text-gray-400">{MIN_VISIBLE_PAGE_MESSAGE}</p>
        <p role="status" className="text-sm text-gray-300">{!visibility && !loadError ? "Loading settings…" : status}</p>
        {visibility && visibility.rank_movement_visible === undefined && <p className="mt-2 text-sm text-amber-300">Apply Step 38 to enable the Rank Movement setting.</p>}
        {loadError && <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
            <p role="alert" className="text-amber-300">Could not load page visibility.</p>
            <button type="button" onClick={() => void refresh()} className="text-[#d4a853] underline">Retry</button>
        </div>}
        {error && <p role="alert" className="mt-2 text-sm text-red-300">{error}</p>}
    </section>;
}
