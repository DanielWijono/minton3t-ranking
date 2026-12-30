"use client";

import { useState } from "react";
import { fetchPlayerDirectory, type DirectoryPlayer } from "@/lib/mintonApi";
import { normalizeName } from "@/lib/rankingImport";
import type { IdentityReview } from "@/lib/useIdentityReview";

const statusText = {
    matched: "Matched", ambiguous: "Multiple matches", new: "New name",
    review: "Identity review required", invalid: "Invalid identity",
};

export default function ImportIdentityReview({ review, disabled = false }: { review: IdentityReview; disabled?: boolean }) {
    const [showMatched, setShowMatched] = useState(false);
    const [activeRow, setActiveRow] = useState<number | null>(null);
    const [query, setQuery] = useState("");
    const [directory, setDirectory] = useState<DirectoryPlayer[] | null>(null);
    const [directoryLoading, setDirectoryLoading] = useState(false);
    const [directoryError, setDirectoryError] = useState("");

    async function openDirectory(index: number) {
        setActiveRow(index);
        setQuery("");
        if (directory || directoryLoading) return;
        setDirectoryLoading(true);
        setDirectoryError("");
        try { setDirectory(await fetchPlayerDirectory()); }
        catch (err) { setDirectoryError(err instanceof Error ? err.message : String(err)); }
        finally { setDirectoryLoading(false); }
    }

    if (review.loading) return <p className="text-sm text-gray-300 my-4" role="status">Matching players to the registered directory…</p>;
    if (review.error) return (
        <div role="alert" className="my-4 rounded-lg border border-red-500/40 bg-red-900/20 p-4 text-sm text-red-200">
            Identity check failed. No data has been imported. {review.error}
        </div>
    );
    if (!review.rows.length || !review.results.length) return null;

    const search = normalizeName(query);
    const matches = search && directory ? directory.filter(p =>
        [p.username, p.full_name, p.alternate_name, p.id].some(n => n && normalizeName(n).includes(search))
    ).slice(0, 12) : [];

    const results = [...review.results].sort((a, b) => a.row_index - b.row_index);
    const visible = results.filter(r => showMatched || r.status !== "matched" || review.duplicated.has(r.row_index) || review.choices[r.row_index]);

    return (
        <section className="my-5 rounded-lg border border-[#2a3f5f] bg-[#0f1829] p-4 text-white">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="font-semibold">Player identity check</h3>
                <button type="button" onClick={() => setShowMatched(!showMatched)} className="text-sm text-[#d4a853] hover:underline">
                    {showMatched ? "Hide automatic matches" : "View all matches"}
                </button>
            </div>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm">
                <span className="text-green-300">{review.matched} existing</span>
                <span className="text-blue-300">{review.newPlayers} approved new</span>
                <span className={review.unresolved.size ? "text-amber-300" : "text-gray-400"}>{review.unresolved.size} unresolved</span>
                {review.duplicated.size > 0 && <span className="text-red-300">{review.duplicated.size} duplicate rows</span>}
            </div>
            {review.duplicated.size > 0 && <p role="alert" className="mt-2 text-sm text-red-300">Duplicate players in this upload must be corrected before import.</p>}
            {visible.length === 0 && <p className="mt-3 text-sm text-gray-400">All rows matched a single player. Existing UUIDs will be reused.</p>}
            {visible.length > 0 && (
                <div className="mt-4 max-h-[420px] overflow-auto space-y-3">
                    {visible.map(result => {
                        const index = result.row_index;
                        const row = review.rows[index];
                        const choice = review.choices[index];
                        const chosenPlayer = choice && "playerId" in choice ? choice.playerName : !choice && result.status === "matched" ? result.player_name : null;
                        const createNew = !!(choice && "createNew" in choice);
                        return (
                            <div key={index} className="rounded-md border border-[#2a3f5f] p-3">
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                    <div>
                                        <p className="text-sm font-medium">{index + 1}. {row.raw_name}</p>
                                        <p className={review.duplicated.has(index) ? "text-xs mt-1 text-red-300" : chosenPlayer || createNew ? "text-xs mt-1 text-green-300" : "text-xs mt-1 text-amber-300"}>
                                            {review.duplicated.has(index) ? "Duplicate canonical identity" : chosenPlayer ? `Use ${chosenPlayer}` : createNew ? "Create new player (approved)" : statusText[result.status]}
                                        </p>
                                    </div>
                                    <div className="flex flex-wrap gap-2">
                                        {result.status === "new" && !createNew && !chosenPlayer && (
                                            <button disabled={disabled} type="button" onClick={() => { review.choose(index, { createNew: true }); setActiveRow(null); }}
                                                className="rounded border border-green-500/50 px-3 py-1.5 text-xs text-green-300 disabled:opacity-50">Create new player</button>
                                        )}
                                        <button disabled={disabled} type="button" onClick={() => activeRow === index ? setActiveRow(null) : void openDirectory(index)}
                                            className="rounded border border-[#d4a853]/60 px-3 py-1.5 text-xs text-[#d4a853] disabled:opacity-50">
                                            {activeRow === index ? "Close search" : chosenPlayer || createNew ? "Change" : "Choose existing"}
                                        </button>
                                        {choice && <button disabled={disabled} type="button" onClick={() => review.choose(index)} className="text-xs px-2 text-gray-400 disabled:opacity-50">Reset</button>}
                                    </div>
                                </div>
                                {!chosenPlayer && !createNew && result.candidates.length > 0 && (
                                    <div className="mt-2 flex flex-wrap gap-2">
                                        {result.candidates.map(p => (
                                            <button disabled={disabled} key={p.id} type="button" onClick={() => { review.choose(index, { playerId: p.id, playerName: p.name }); setActiveRow(null); }}
                                                className="rounded bg-[#1a2744] border border-[#2a3f5f] px-3 py-1.5 text-xs text-white hover:border-[#d4a853] disabled:opacity-50">
                                                {p.name}
                                            </button>
                                        ))}
                                    </div>
                                )}
                                {activeRow === index && (
                                    <div className="mt-3">
                                        <label className="block text-xs text-gray-400 mb-1" htmlFor={`player-search-${index}`}>Search canonical directory</label>
                                        <input id={`player-search-${index}`} autoFocus value={query} onChange={e => setQuery(e.target.value)} placeholder="Name or username" disabled={disabled}
                                            className="w-full rounded border border-[#2a3f5f] bg-[#162036] px-3 py-2 text-sm focus:border-[#d4a853] outline-none" />
                                        {directoryLoading && <p className="text-xs text-gray-400 mt-2">Loading players…</p>}
                                        {directoryError && <p role="alert" className="text-xs text-red-300 mt-2">{directoryError}</p>}
                                        {search && directory && matches.length === 0 && <p className="text-xs text-gray-400 mt-2">No players found.</p>}
                                        {matches.length > 0 && <ul className="mt-2 space-y-1">
                                            {matches.map(p => (
                                                <li key={p.id}>
                                                    <button type="button" disabled={disabled} onClick={() => { review.choose(index, { playerId: p.id, playerName: p.full_name || p.username }); setActiveRow(null); }}
                                                        className="w-full rounded border border-[#2a3f5f] bg-[#162036] px-3 py-2 text-left text-sm hover:border-[#d4a853] disabled:opacity-50">
                                                        {p.full_name || p.username}
                                                        {p.username !== p.full_name && <span className="ml-2 text-xs text-gray-400">{p.username}</span>}
                                                    </button>
                                                </li>
                                            ))}
                                        </ul>}
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}
        </section>
    );
}
