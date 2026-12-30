export type PlayerName = {
    rawName: string;
    username: string;
    fullName: string;
    alternateName?: string;
    initials: string;
};

export type LeaderboardUploadRow = PlayerName & {
    rank: number;
    rating: number;
    tier: string;
};

export type MvpUploadRow = PlayerName & {
    rank: number;
    name: string;
    ratingGain: number;
    eventsCount: number;
    division: string;
};

export type UploadRow = LeaderboardUploadRow | MvpUploadRow;

export type ImportPayload = {
    raw_name: string;
    username: string;
    full_name: string;
    alternate_name: string | null;
    initials: string;
    rank: number;
    rating: number;
    division: string;
    events_count?: number;
    selected_player_id?: string;
    create_new?: boolean;
};

export type IdentityResult = {
    row_index: number;
    status: "matched" | "ambiguous" | "new" | "review" | "invalid";
    player_id: string | null;
    player_name: string | null;
    candidates: { id: string; name: string }[];
};

export type IdentityChoice = { playerId: string; playerName: string } | { createNew: true };
export type IdentityChoices = Record<number, IdentityChoice>;

export function normalizeName(name: string) {
    return name.replace(/[\s_\u00a0]+/g, " ").trim().toLowerCase();
}

export function parsePlayerName(value: unknown): PlayerName {
    const rawName = String(value ?? "").trim();
    if (!rawName) throw new Error("Player name is missing.");

    // Split only on slashes outside parentheses, e.g. Juan (rovo/robot).
    const names: string[] = [];
    let depth = 0;
    let part = "";
    for (const char of rawName) {
        if (char === "/" && depth === 0) {
            if (part.trim()) names.push(part.trim());
            part = "";
            continue;
        }
        if (char === "(") depth++;
        if (char === ")" && depth > 0) depth--;
        part += char;
    }
    if (part.trim()) names.push(part.trim());

    if (names.length === 0) throw new Error("Player name is missing.");
    const username = names[0];
    const fullName = names[names.length - 1];
    const base = username.split("(")[0].trim() || fullName;
    const words = base.split(/\s+/).filter(Boolean);
    const initials = (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? "XX").slice(0, 2)).toUpperCase();
    return {
        rawName,
        username,
        fullName,
        alternateName: username !== fullName ? username : undefined,
        initials,
    };
}

function numberField(value: unknown, label: string, integer = false, minimum?: number): number {
    if (value === null || value === undefined || String(value).trim() === "") throw new Error(label + " is missing.");
    const n = Number(value);
    if (!Number.isFinite(n) || (integer && !Number.isInteger(n)) || (minimum !== undefined && n < minimum)) {
        throw new Error(label + " is invalid.");
    }
    return n;
}

function divisionField(value: unknown) {
    const division = String(value ?? "").trim().toUpperCase();
    if (!division) throw new Error("Division is missing.");
    return division;
}

function parseRows<T>(rows: Record<string, unknown>[], parse: (row: Record<string, unknown>) => T): T[] {
    if (rows.length === 0) throw new Error("The file contains no player rows.");
    if (rows.length > 2000) throw new Error("The file exceeds 2,000 rows.");
    return rows.map((row, i) => {
        try {
            return parse(row);
        } catch (error) {
            throw new Error(`Row ${i + 1}: ${error instanceof Error ? error.message : String(error)}`);
        }
    });
}

export function parseLeaderboardRows(rows: Record<string, unknown>[]): LeaderboardUploadRow[] {
    return parseRows(rows, row => ({
        ...parsePlayerName(row.NAME),
        rank: numberField(row.RANK, "Rank", true, 1),
        rating: numberField(row.RATING, "Rating"),
        tier: divisionField(row.DIVISION),
    }));
}

export function parseMvpRows(rows: Record<string, unknown>[]): MvpUploadRow[] {
    return parseRows(rows, row => {
        const names = parsePlayerName(row.NAME);
        return {
            ...names,
            name: names.fullName,
            rank: numberField(row.NO ?? row.RANK, "Rank", true, 1),
            ratingGain: numberField(row["RATING GAIN"], "Rating gain"),
            eventsCount: numberField(row.EVENT, "Events", true, 0),
            division: divisionField(row.DIVISION),
        };
    });
}

export function toImportPayload(rows: UploadRow[]): ImportPayload[] {
    return rows.map(row => ({
        raw_name: row.rawName, username: row.username, full_name: row.fullName,
        alternate_name: row.alternateName ?? null, initials: row.initials, rank: row.rank,
        rating: "rating" in row ? row.rating : row.ratingGain,
        division: "tier" in row ? row.tier : row.division,
        ...("eventsCount" in row ? { events_count: row.eventsCount } : {}),
    }));
}

export function resolveImportChoices(payload: ImportPayload[], results: IdentityResult[], choices: IdentityChoices) {
    const resultByIndex = new Map(results.map(r => [r.row_index, r]));
    const seen = new Map<string, number>();
    const seenNew = new Map<string, number>();
    const duplicated = new Set<number>();
    const unresolved = new Set<number>();
    let matched = 0;
    let newPlayers = 0;

    const resolved = payload.map((row, index) => {
        const result = resultByIndex.get(index);
        const choice = choices[index];
        if (choice && "playerId" in choice || result?.status === "matched" && result.player_id && !choice) {
            const id = choice && "playerId" in choice ? choice.playerId : result!.player_id!;
            const previous = seen.get(id);
            if (previous !== undefined) {
                duplicated.add(previous);
                duplicated.add(index);
            }
            seen.set(id, index);
            matched++;
            return { ...row, selected_player_id: id, create_new: false };
        }
        if (choice && "createNew" in choice && result?.status === "new") {
            // The DB repeats this check against newly inserted rows in the same transaction.
            for (const key of new Set([row.username, row.full_name, row.alternate_name ?? ""].map(normalizeName).filter(Boolean))) {
                const previous = seenNew.get(key);
                if (previous !== undefined) {
                    duplicated.add(previous);
                    duplicated.add(index);
                }
                seenNew.set(key, index);
            }
            newPlayers++;
            return { ...row, create_new: true };
        }
        unresolved.add(index);
        return row;
    });
    return {
        payload: resolved, matched, newPlayers, unresolved, duplicated,
        ready: payload.length > 0 && results.length === payload.length && unresolved.size === 0 && duplicated.size === 0,
    };
}
