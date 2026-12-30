import { supabase } from "./supabaseClient";

export type PlayerDivision = { id: string; name: string };

export type ExistingPlayer = {
    status: "duplicate";
    player_id: string;
    full_name: string;
    can_register: boolean;
};

export type RegisteredPlayer = {
    status: "registered";
    player_id: string;
    full_name: string;
    registered_id: string;
};

type RegistrationResult = ExistingPlayer | RegisteredPlayer | {
    status: "available" | "review" | "nickname_conflict";
};

export async function fetchPlayerDivisions(): Promise<PlayerDivision[]> {
    const { data, error } = await supabase.from("divisions").select("id,name").order("name");
    if (error) throw error;
    return data;
}

export async function registerPlayer(input: {
    name: string;
    nickname?: string;
    divisionId?: string;
    existingPlayerId?: string;
    checkOnly?: boolean;
}): Promise<RegistrationResult> {
    const { data, error } = await supabase.rpc("minton_admin_register_player", {
        p_name: input.name,
        p_nickname: input.nickname || null,
        p_division_id: input.divisionId || null,
        p_existing_player_id: input.existingPlayerId ?? null,
        p_check_only: input.checkOnly ?? false,
    });
    if (error) {
        switch (error.code) {
            case "42501": throw new Error("Akses admin diperlukan.");
            case "22003":
            case "22023":
            case "40001": throw new Error(error.message);
            case "PGRST202": throw new Error("Form belum dapat menyimpan. Migration registrasi player perlu diterapkan di Supabase.");
            default: throw new Error("Player gagal disimpan. Coba lagi.");
        }
    }
    if (!data) throw new Error("Database belum mengonfirmasi hasil. Cek kembali nama player sebelum mencoba lagi.");
    return data as RegistrationResult;
}
