export const ROUNDS = ["Prelim", "R32", "R16", "R8", "SF", "F"] as const;
export type Round = typeof ROUNDS[number];
export const ROUND_LABELS: Record<Round, string> = { Prelim: "Penyisihan", R32: "32 besar", R16: "16 besar", R8: "Perempat final", SF: "Semifinal", F: "Final" };
export const MULTIPLIERS: Record<Round, number> = { Prelim: 1, R32: 1, R16: 1, R8: 1, SF: 1.5, F: 3 };
export type EventRow = { id: string; code: string; name: string; event_date: string; created_at: string };
export type Pair = { id: string; tournament_id: string; player_a_id: string; player_b_id: string };
export type Match = { id: string; tournament_id: string; round: Round; played_at: string; pair_a_id: string; pair_b_id: string | null; score_a: number | null; score_b: number | null; is_bye: boolean; created_at: string };
export type PointsRow = { tournament_id: string; player_id: string; full_name: string | null; alternate_name: string | null; username: string; played: number; wins: number; losses: number; byes: number; points: number };
export type PointHistoryRow = { tournament_id: string; player_id: string; match_id: string; side: "A" | "B"; round: Round; played_at: string; created_at: string; score_for: number | null; score_against: number | null; result: "win" | "loss" | "bye"; points: number };
export type MatchDraft = { round: Round; date: string; a: string; b: string; sa: string; sb: string; bye: boolean };

export function jktDate() {
    return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Jakarta" }).format(new Date());
}
export function getPoints(round: Round, won: boolean) {
    return MULTIPLIERS[round] * (won ? 2 : 1);
}
export function formatPoints(points: number) {
    return new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 }).format(points);
}
export function displayName(player: { alternate_name: string | null; full_name: string | null; username: string }) {
    return player.alternate_name || player.full_name || player.username;
}
export function canEnterMatch(pairCount: number, bye = false) {
    return pairCount >= (bye ? 1 : 2);
}
export function isPairUsed(pairId: string, matches: Match[]) {
    return matches.some(match => match.pair_a_id===pairId || match.pair_b_id===pairId);
}
export function isSamePair(pair: Pair, a: string, b: string) {
    return (pair.player_a_id===a && pair.player_b_id===b) || (pair.player_a_id===b && pair.player_b_id===a);
}
export function reservedPlayerIds(pairs: Pair[], exceptPairId?: string) {
    return new Set(pairs.filter(pair => pair.id!==exceptPairId).flatMap(pair => [pair.player_a_id,pair.player_b_id]));
}
export function validateMatch(draft: MatchDraft, existing: Match[], editingId?: string) {
    if (!draft.date || draft.date > jktDate()) return "Pilih tanggal pertandingan yang sudah berlangsung.";
    if (!draft.a || (!draft.bye && !draft.b)) return "Pilih pasangan peserta.";
    if (draft.bye && draft.round !== "R32") return "BYE hanya untuk R32.";
    if (!draft.bye && draft.a === draft.b) return "Pilih dua pasangan berbeda.";
    if (draft.round === "R32" && existing.some(m => m.id !== editingId && m.round === "R32" &&
        (draft.bye || m.is_bye) && [draft.a, ...(draft.bye ? [] : [draft.b])].some(id => id === m.pair_a_id || id === m.pair_b_id))) {
        return "Pasangan sudah memiliki BYE atau hasil R32 yang tidak kompatibel.";
    }
    if (draft.bye) return "";
    if (![draft.sa, draft.sb].every(s => /^\d{1,3}$/.test(s))) return "Isi kedua skor dengan bilangan bulat (0–999).";
    if (Number(draft.sa) === Number(draft.sb)) return "Skor akhir tidak boleh seri.";
    return "";
}
export function rankPoints(rows: PointsRow[]) {
    const totals = new Map<string, PointsRow>();
    for (const row of rows) {
        const prior = totals.get(row.player_id);
        if (!prior) totals.set(row.player_id, { ...row, points: Number(row.points), played: Number(row.played), wins: Number(row.wins), losses: Number(row.losses), byes: Number(row.byes) });
        else {
            prior.points += Number(row.points); prior.played += Number(row.played); prior.wins += Number(row.wins);
            prior.losses += Number(row.losses); prior.byes += Number(row.byes);
        }
    }
    const sorted = [...totals.values()].sort((a,b) => b.points-a.points || b.wins-a.wins || displayName(a).localeCompare(displayName(b)) || a.player_id.localeCompare(b.player_id));
    let rank = 0;
    return sorted.map((row,i) => {
        if (!i || sorted[i-1].points !== row.points || sorted[i-1].wins !== row.wins) rank=i+1;
        return { ...row, rank };
    });
}

// Test events stay available to admins, but never contribute to the public ranking.
export function isPublicPointEvent(event: Pick<EventRow, "code">) {
    return !event.code.toUpperCase().startsWith("TEST-");
}

export function rankPublicPoints(events: EventRow[], rows: PointsRow[], eventId = "") {
    const eventIds = new Set(events.filter(event => isPublicPointEvent(event) && (!eventId || event.id===eventId)).map(event=>event.id));
    return rankPoints(rows.filter(row=>eventIds.has(row.tournament_id))).filter(row=>row.points>0);
}

export type RankedPointPlayer = ReturnType<typeof rankPoints>[number];

export function getPointPodium(players: RankedPointPlayer[]) {
    // Shared ranks stay in the table instead of assigning an arbitrary podium.
    if (players.length<3 || players[0].rank!==1 || players[1].rank!==2 || players[2].rank!==3
        || players[2].points<=0 || players[3]?.rank===3) return [];
    return [players[1],players[0],players[2]];
}

export function accumulatePointHistory(events: EventRow[], rows: PointHistoryRow[], playerId: string, eventId = "") {
    const eligible = new Map(events.filter(event=>isPublicPointEvent(event) && (!eventId || event.id===eventId)).map(event=>[event.id,event]));
    let total = 0;
    const entries = rows.filter(row=>row.player_id===playerId && eligible.has(row.tournament_id))
        .sort((a,b)=>a.played_at.localeCompare(b.played_at) || a.created_at.localeCompare(b.created_at) || a.match_id.localeCompare(b.match_id) || a.side.localeCompare(b.side))
        .map(row=>{
            const points = Number(row.points);
            total += points;
            return {...row,points,event:eligible.get(row.tournament_id)!,runningTotal:total};
        });
    return {total,entries:entries.reverse()};
}
