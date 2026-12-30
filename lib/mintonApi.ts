import { supabase } from "./supabaseClient";
import type { IdentityResult, ImportPayload } from "./rankingImport";

export type DirectoryPlayer = {
    id: string;
    full_name: string | null;
    username: string;
    alternate_name: string | null;
    initials: string | null;
    division_id: string | null;
};

export type LeaderboardFeedRow = {
    player_id: string;
    rating: number;
    tier: string;
    rank: number;
    username: string;
    full_name: string | null;
    initials: string | null;
    alternate_name: string | null;
};

export type MvpFeedRow = {
    id: string;
    player_id: string;
    rank: number;
    rating_gain: number;
    events_count: number;
    full_name: string | null;
    alternate_name: string | null;
    initials: string | null;
    division_name: string | null;
    division_color: string | null;
};

export type ImportResult = { imported: number; new_players: number; period_id: string | null };

function fail(error: { message: string } | null) {
    if (error) throw new Error(error.message);
}

export async function fetchPlayerDirectory(): Promise<DirectoryPlayer[]> {
    const rows: DirectoryPlayer[] = [];
    const pageSize = 500;
    for (let offset = 0; ; offset += pageSize) {
        const { data, error } = await supabase.from("minton_player_directory")
            .select("id,username,full_name,alternate_name,initials,division_id")
            .order("id").range(offset, offset + pageSize - 1);
        fail(error);
        const page = (data ?? []) as DirectoryPlayer[];
        rows.push(...page);
        if (page.length < pageSize) return rows;
    }
}

export async function fetchLeaderboardFeed(): Promise<LeaderboardFeedRow[]> {
    const rows: LeaderboardFeedRow[] = [];
    const pageSize = 500;
    for (let offset = 0; ; offset += pageSize) {
        const { data, error } = await supabase.from("minton_leaderboard_feed")
            .select("player_id,rating,tier,rank,username,full_name,initials,alternate_name")
            .order("rating", { ascending: false }).order("player_id").range(offset, offset + pageSize - 1);
        fail(error);
        const page = (data ?? []) as LeaderboardFeedRow[];
        rows.push(...page);
        if (page.length < pageSize) return rows;
    }
}

export async function fetchMvpFeed(periodId: string): Promise<MvpFeedRow[]> {
    const rows: MvpFeedRow[] = [];
    const pageSize = 500;
    for (let offset = 0; ; offset += pageSize) {
        const { data, error } = await supabase.from("minton_mvp_feed")
            .select("id,player_id,rank,rating_gain,events_count,full_name,alternate_name,initials,division_name,division_color")
            .eq("period_id", periodId).order("rank").order("id").range(offset, offset + pageSize - 1);
        fail(error);
        const page = (data ?? []) as MvpFeedRow[];
        rows.push(...page);
        if (page.length < pageSize) return rows;
    }
}

export async function resolvePlayers(rows: ImportPayload[]): Promise<IdentityResult[]> {
    const { data, error } = await supabase.rpc("minton_admin_resolve_players", { p_rows: rows });
    fail(error);
    if (!Array.isArray(data) || data.length !== rows.length) throw new Error("Player matching returned an incomplete response.");
    const ids = new Set(data.map(r => r.row_index));
    if (ids.size !== rows.length || data.some(r => !Number.isInteger(r.row_index) || r.row_index < 0 || r.row_index >= rows.length)) {
        throw new Error("Player matching returned invalid row indexes.");
    }
    return data as IdentityResult[];
}

export async function importRankings(kind: "leaderboard" | "mvp", rows: ImportPayload[], year?: number, month?: number): Promise<ImportResult> {
    const { data, error } = await supabase.rpc("minton_admin_import_rankings", {
        p_kind: kind, p_rows: rows, p_year: year ?? null, p_month: month ?? null,
    });
    fail(error);
    if (!data || data.imported !== rows.length) throw new Error("Import response did not confirm every row. Check the database before retrying.");
    return data as ImportResult;
}
