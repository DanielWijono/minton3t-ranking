import { supabase } from "./supabaseClient";

export type RegistrationStatus = "all" | "registered" | "unregistered";

type DirectoryPlayer = {
    id: string;
    full_name: string;
    registered_id: string | null;
    division_name: string | null;
};

export type DirectoryPage = {
    players: DirectoryPlayer[];
    total: number;
    page_size: number;
};

export async function fetchPlayerDirectory(
    search: string,
    status: RegistrationStatus,
    page: number,
    signal: AbortSignal,
): Promise<DirectoryPage> {
    const { data, error } = await supabase.rpc("minton_admin_list_players", {
        p_search: search,
        p_status: status,
        p_page: page,
    }).abortSignal(signal);

    if (error?.code === "42501") throw new Error("Akses admin diperlukan.");
    if (error?.code === "PGRST202") throw new Error("Migrasi Daftar Player perlu diterapkan di Supabase.");
    if (error || !data) throw new Error("Daftar player gagal dimuat. Coba lagi.");
    return data as DirectoryPage;
}
