"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import { canChangePageVisibility, isPageVisible, MIN_VISIBLE_PAGE_MESSAGE, publicHome, type Visibility, type VisibilitySetting } from "@/lib/pageVisibility";

const table = "minton_page_visibility";
const settingsId = 1;
let subscriptionId = 0;

const PageVisibilityContext = createContext<{
    visibility: Visibility | null;
    loadError: boolean;
    refresh: () => Promise<void>;
    save: (setting: VisibilitySetting, visible: boolean) => Promise<void>;
} | null>(null);

export function PageVisibilityProvider({ children }: { children: ReactNode }) {
    const [visibility, setVisibility] = useState<Visibility | null>(null);
    const [loadError, setLoadError] = useState(false);
    const request = useRef<AbortController | null>(null);

    const refresh = useCallback(async () => {
        request.current?.abort();
        const controller = new AbortController();
        request.current = controller;

        try {
            const { data, error } = await supabase.from(table)
                .select("leaderboard_visible,points_visible,rank_movement_visible")
                .eq("id", settingsId).abortSignal(controller.signal).single();
            if (controller.signal.aborted) return;
            // Preserve the original two controls until Step 38 is applied.
            if (error && (error.code === "42703" || error.code === "PGRST204") && error.message.includes("rank_movement_visible")) {
                const legacy = await supabase.from(table)
                    .select("leaderboard_visible,points_visible")
                    .eq("id", settingsId).abortSignal(controller.signal).single();
                if (controller.signal.aborted) return;
                if (legacy.error) throw legacy.error;
                setVisibility(legacy.data);
            } else {
                if (error) throw error;
                setVisibility(data);
            }
            setLoadError(false);
        } catch {
            if (!controller.signal.aborted) setLoadError(true);
        }
    }, []);

    useEffect(() => {
        let active = true;
        const refreshVisibility = () => {
            if (active) void refresh();
        };
        const channel = supabase.channel(`public-page-visibility-${++subscriptionId}`)
            .on("postgres_changes", { event: "UPDATE", schema: "public", table }, refreshVisibility)
            .subscribe(status => {
                if (status === "SUBSCRIBED") refreshVisibility();
            });

        refreshVisibility();
        window.addEventListener("focus", refreshVisibility);
        return () => {
            active = false;
            window.removeEventListener("focus", refreshVisibility);
            request.current?.abort();
            void supabase.removeChannel(channel);
        };
    }, [refresh]);

    async function save(setting: VisibilitySetting, visible: boolean) {
        if (!canChangePageVisibility(visibility,setting,visible)) {
            throw new Error(MIN_VISIBLE_PAGE_MESSAGE);
        }
        const { error } = await supabase.from(table)
            .update({ [setting]: visible }).eq("id", settingsId).select("id").single();
        await refresh();
        if (error?.code === "23514" && error.message.includes("minton_page_visibility_at_least_one")) {
            throw new Error(MIN_VISIBLE_PAGE_MESSAGE);
        }
        if (error) throw error;
    }

    return <PageVisibilityContext.Provider value={{ visibility, loadError, refresh, save }}>
        {children}
    </PageVisibilityContext.Provider>;
}

export function usePageVisibility() {
    const settings = useContext(PageVisibilityContext);
    if (!settings) throw new Error("PageVisibilityProvider is missing.");
    return settings;
}

export function PublicPage({ setting, children }: { setting: VisibilitySetting; children: ReactNode }) {
    const { visibility, loadError, refresh } = usePageVisibility();
    const router = useRouter();
    const visible = isPageVisible(visibility, setting);
    const destination = visibility && !visible ? publicHome(visibility) : null;

    useEffect(() => {
        if (destination) router.replace(destination);
    }, [destination, router]);

    if (visible) return children;

    return <main className="mx-auto max-w-4xl px-4 py-12 text-center text-sm text-gray-300">
        {visibility && !destination ? <p role="status">Belum ada halaman publik yang ditampilkan.</p> : !visibility && loadError ? <>
            <p role="alert">Halaman belum bisa dimuat.</p>
            <button type="button" onClick={() => void refresh()} className="mt-3 text-[#d4a853] underline">Coba lagi</button>
        </> : <p role="status">Memuat halaman…</p>}
    </main>;
}
