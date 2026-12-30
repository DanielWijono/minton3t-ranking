"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { PublicPage } from "@/app/components/PageVisibility";
import { fetchEvents, fetchPointHistory, fetchPoints } from "@/lib/tournamentApi";
import { accumulatePointHistory, displayName, formatPoints, getPointPodium, getPoints, isPublicPointEvent, rankPublicPoints, ROUNDS, type EventRow, type PointHistoryRow, type PointsRow, type RankedPointPlayer } from "@/lib/tournament";
import styles from "./Points.module.css";

const avatarGradients = [
    "linear-gradient(135deg, #667eea 0%, #764ba2 100%)",
    "linear-gradient(135deg, #f093fb 0%, #f5576c 100%)",
    "linear-gradient(135deg, #4facfe 0%, #00f2fe 100%)",
    "linear-gradient(135deg, #43e97b 0%, #38f9d7 100%)",
    "linear-gradient(135deg, #fa709a 0%, #fee140 100%)",
    "linear-gradient(135deg, #a8edea 0%, #fed6e3 100%)",
    "linear-gradient(135deg, #ff9a9e 0%, #fecfef 100%)",
];

function PlayerAvatar({ player, podium = false }: { player: RankedPointPlayer; podium?: boolean }) {
    const words = (player.full_name || displayName(player)).trim().split(/\s+/).filter(Boolean);
    const initials = (words.length>1 ? words[0].charAt(0)+words[1].charAt(0) : words[0]?.slice(0,2) || "XX").toUpperCase();
    return <span aria-hidden="true" className={podium?styles.podiumAvatar:styles.avatar} style={{background:avatarGradients[initials.charCodeAt(0)%avatarGradients.length]}}>{initials}</span>;
}

const matchDate = new Intl.DateTimeFormat("id-ID", {day:"numeric",month:"short",year:"numeric",timeZone:"UTC"});

function PlayerHistory({ player, events, eventId, preview, onClose }: {player:RankedPointPlayer;events:EventRow[];eventId:string;preview:PointHistoryRow[]|null;onClose:()=>void}) {
    const dialog = useRef<HTMLDialogElement>(null);
    const [rows,setRows] = useState<PointHistoryRow[]>([]);
    const [loading,setLoading] = useState(true);
    const [error,setError] = useState("");

    useEffect(()=>{
        const modal=dialog.current;
        if(modal && !modal.open) modal.showModal();
    },[]);
    useEffect(()=>{
        let active=true;
        const request=preview ? Promise.resolve(preview) : fetchPointHistory(player.player_id);
        request.then(rows=>{if(active)setRows(rows);})
            .catch(e=>{if(active)setError(e instanceof Error?e.message:String(e));})
            .finally(()=>{if(active)setLoading(false);});
        return ()=>{active=false;};
    },[player.player_id,preview]);

    const {total,entries}=accumulatePointHistory(events,rows,player.player_id,eventId);
    const scope=eventId?events.find(event=>event.id===eventId)?.code:"Semua event";
    return <dialog ref={dialog} className={styles.historyDialog} onClose={onClose} aria-labelledby="history-title">
        <header className={styles.historyHeader}>
            <PlayerAvatar player={player}/>
            <div className={styles.historyIdentity}>
                <span>Riwayat poin{preview?" · Simulasi":""}</span>
                <h2 id="history-title">{displayName(player)}</h2>
                <span>{scope}</span>
            </div>
            <button type="button" className={styles.closeButton} onClick={()=>dialog.current?.close()} aria-label="Tutup riwayat">×</button>
        </header>
        <div className={styles.historySummary}>
            <div><span>TOTAL POIN</span><strong>{formatPoints(player.points)}</strong></div>
            <div><span>MAIN</span><strong>{player.played}</strong></div>
            <div><span>MENANG</span><strong>{player.wins}</strong></div>
            <div><span>KALAH</span><strong>{player.losses}</strong></div>
        </div>
        <div className={styles.historyBody}>
            {loading ? <p className={styles.historyStatus} role="status">Memuat riwayat poin…</p> : error ? <p className={styles.historyStatus} role="alert">Riwayat poin belum tersedia. {error.includes("minton_tournament_point_history")?"View riwayat turnamen belum tersedia.":"Coba muat ulang halaman."}</p> : entries.length===0 ? <p className={styles.historyStatus}>Belum ada riwayat pertandingan.</p> : <>
                <div className={styles.historyListHeading}><h3>Riwayat pertandingan</h3><span>Terbaru dulu</span></div>
                {total!==player.points && <p className={styles.historyStatus} role="status">Total riwayat berbeda dari klasemen. Muat ulang halaman untuk memperbarui data.</p>}
                <ol className={styles.historyList}>
                    {entries.map(entry=><li key={`${entry.match_id}-${entry.side}`} className={styles.historyEntry}>
                        <div className={styles.entryDetails}>
                            <span className={styles.entryDate}>{matchDate.format(new Date(`${entry.played_at}T00:00:00Z`))} · {entry.event.code}</span>
                            <div className={styles.entryResult}><strong>{entry.round}</strong><span className={styles.resultBadge} data-result={entry.result}>{entry.result==="bye"?"BYE":entry.result==="win"?"Menang":"Kalah"}</span>{entry.result!=="bye" && <span className={styles.entryScore}>{entry.score_for}–{entry.score_against}</span>}</div>
                            <div className={styles.entryTeams}>
                                <span className={styles.entryTeamLabel}>Partner</span>
                                <strong>{entry.partner_name || "—"}</strong>
                                {entry.result!=="bye" && <>
                                    <span className={styles.entryTeamLabel}>Lawan</span>
                                    <strong>{entry.opponent_a_name || "—"} &amp; {entry.opponent_b_name || "—"}</strong>
                                </>}
                            </div>
                            {entry.result==="bye" && <span className={styles.entryFormula}>Lolos otomatis ke R16</span>}
                        </div>
                        <div className={styles.entryPoints}><strong>+{formatPoints(entry.points)}</strong><span>Total {formatPoints(entry.runningTotal)}</span></div>
                    </li>)}
                </ol>
            </>}
        </div>
    </dialog>;
}

export default function PointsPage() {
    if (process.env.NODE_ENV === "development") {
        return <Suspense fallback={<main role="status" className="p-8 text-center text-gray-300">Memuat halaman…</main>}>
            <DevelopmentPointsPage />
        </Suspense>;
    }
    return <PublicPage setting="points_visible"><PointsLeaderboard /></PublicPage>;
}

function DevelopmentPointsPage() {
    const searchParams = useSearchParams();
    if (searchParams.get("preview")==="1") return <PointsLeaderboard demo key="preview" />;
    return <PublicPage setting="points_visible"><PointsLeaderboard key="live" /></PublicPage>;
}

function PointsLeaderboard({demo = false}: {demo?: boolean}) {
    const [events, setEvents] = useState<EventRow[]>([]);
    const [rows, setRows] = useState<PointsRow[]>([]);
    const [event, setEvent] = useState("");
    const [search, setSearch] = useState("");
    const [searchActive, setSearchActive] = useState(false);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(true);
    const [preview, setPreview] = useState<PointHistoryRow[]|null>(null);
    const [selected, setSelected] = useState<RankedPointPlayer|null>(null);

    useEffect(() => {
        let active = true;
        const request = process.env.NODE_ENV === "development" && demo ? import("./previewData").then(module=>module.previewData) : Promise.all([fetchEvents(), fetchPoints()]).then(([events,rows])=>({events,rows,history:null}));
        request
            .then(({events, rows, history}) => { if (active) { setEvents(events); setRows(rows); setPreview(history); } })
            .catch(e => { if (active) setError(e instanceof Error?e.message:String(e)); })
            .finally(() => { if (active) setLoading(false); });
        return () => { active = false; };
    }, [demo]);

    const publicEvents = events.filter(isPublicPointEvent).reverse();
    const ranked = rankPublicPoints(events,rows,event);
    const query = search.trim().toLowerCase();
    const visiblePlayers = ranked.filter(player=>!query || [player.full_name,player.alternate_name,player.username].some(name=>name?.toLowerCase().includes(query)));
    const podium = !query ? getPointPodium(ranked) : [];

    return <main className={styles.page}>
        <div className={styles.glow} aria-hidden="true" />
        <div className={styles.content}>
            <header className={styles.heading}>
                <h1>POINTS LEADERBOARD</h1>
                {preview && <p className={styles.previewNotice}>Simulasi lokal · Data contoh, bukan klasemen resmi</p>}
            </header>

            <div className={styles.filters}>
                <label htmlFor="points-event">Event</label>
                <div className={styles.selectWrap}>
                    <select id="points-event" value={event} onChange={e=>setEvent(e.target.value)} disabled={loading || !!error}>
                        <option value="">Semua event</option>
                        {publicEvents.map(e=><option key={e.id} value={e.id}>{e.code} · {e.name}</option>)}
                    </select>
                </div>
            </div>

            {!loading && !error && podium.length>0 && <section className={styles.podium} aria-label="Top 3 pemain">
                {podium.map(player=><button type="button" key={player.player_id} className={styles.podiumPlayer} data-rank={player.rank} onClick={()=>setSelected(player)} aria-label={`Riwayat poin ${displayName(player)}`}>
                    <span className={styles.podiumRank}>{player.rank===1?"1st":player.rank===2?"2nd":"3rd"}</span>
                    <PlayerAvatar player={player} podium/>
                    <span className={styles.podiumName}>{displayName(player)}</span>
                    <strong className={styles.podiumPoints}>{formatPoints(player.points)}</strong>
                    <span className={styles.podiumUnit}>POINTS</span>
                </button>)}
            </section>}

            <section className={styles.leaderboard} aria-label="Klasemen poin individu">
                <table className={styles.table}>
                    <thead>
                        <tr>
                            <th scope="col" className={styles.rank}>RANK</th>
                            <th scope="col" className={styles.nameColumn}>
                                {searchActive ? <input autoFocus aria-label="Cari pemain" placeholder="Cari pemain…" value={search} onChange={e=>setSearch(e.target.value)} onBlur={()=>{if (!search.trim()) setSearchActive(false);}} className={styles.searchInput}/> :
                                    <button type="button" className={styles.searchButton} onClick={()=>setSearchActive(true)} aria-label="Cari pemain">
                                        <span className={styles.searchIcon} aria-hidden="true"/>
                                        NAME
                                    </button>
                                }
                            </th>
                            <th scope="col" className={styles.points}>POINTS</th>
                        </tr>
                    </thead>
                    <tbody>
                        {loading ? <tr><td colSpan={3} className={styles.statusCell}><span className={styles.spinner} aria-hidden="true"/><span role="status">Memuat leaderboard…</span></td></tr> :
                        error ? <tr><td colSpan={3} className={styles.statusCell}><p role="alert">Leaderboard belum tersedia. {error}</p></td></tr> :
                        ranked.length===0 ? <tr><td colSpan={3} className={styles.statusCell}>
                            <strong>Belum ada poin</strong>
                            <p>Peringkat akan muncul setelah hasil turnamen dicatat.</p>
                        </td></tr> :
                        visiblePlayers.length===0 ? <tr><td colSpan={3} className={styles.statusCell}><p>Tidak ada pemain yang sesuai dengan pencarian.</p><button type="button" className={styles.clearSearch} onClick={()=>{setSearch("");setSearchActive(false);}}>Hapus pencarian</button></td></tr> :
                        visiblePlayers.map(player=><tr key={player.player_id} className={styles.playerRow}>
                            <td className={styles.rank}>{player.rank}</td>
                            <td className={styles.nameColumn}>
                                <button type="button" className={styles.player} onClick={()=>setSelected(player)} aria-label={`Riwayat poin ${displayName(player)}`}>
                                    <PlayerAvatar player={player}/>
                                    <div className={styles.playerInfo}>
                                        <strong>{displayName(player)}</strong>
                                        <span>{player.played} main · {player.wins} menang · {player.losses} kalah{player.byes>0?` · ${player.byes} BYE`:""}</span>
                                    </div>
                                    <span className={styles.playerChevron} aria-hidden="true"/>
                                </button>
                            </td>
                            <td className={styles.points}>{formatPoints(player.points)}</td>
                        </tr>)}
                    </tbody>
                </table>
            </section>

            <details className={styles.rules}>
                <summary>Aturan poin</summary>
                <table><thead><tr><th>Babak</th><th>Menang</th><th>Kalah</th></tr></thead><tbody>
                    {ROUNDS.map(round=><tr key={round}><td>{round}</td><td>+{formatPoints(getPoints(true))}</td><td>+{formatPoints(getPoints(false))}</td></tr>)}
                </tbody></table>
                <p>BYE R32: +2 per pemain, tanpa tambahan jumlah main atau menang. Peringkat diurutkan berdasarkan poin, lalu jumlah menang.</p>
            </details>
            {selected && <PlayerHistory player={selected} events={events} eventId={event} preview={preview} onClose={()=>setSelected(null)}/>}
        </div>
    </main>;
}
