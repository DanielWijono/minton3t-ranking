"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import AdminAccess from "@/app/components/AdminAccess";
import TournamentPointsTable from "@/app/components/TournamentPointsTable";
import { fetchPlayerDirectory, resolvePlayers, type DirectoryPlayer } from "@/lib/mintonApi";
import { addPair, createPlayer, editPair, fetchEvents, fetchMatches, fetchPairs, fetchPoints, removeResult, saveMatch } from "@/lib/tournamentApi";
import { canEnterMatch, displayName, formatPoints, getPoints, isPairUsed, isSamePair, jktDate, MULTIPLIERS, reservedPlayerIds, ROUNDS, ROUND_LABELS, validateMatch, type EventRow, type Match, type MatchDraft, type Pair, type PointsRow } from "@/lib/tournament";
import styles from "../Tournament.module.css";

type Tab = "match" | "pairs" | "history" | "points";
type Data = { event: EventRow; events: EventRow[]; pairs: Pair[]; matches: Match[]; players: DirectoryPlayer[]; points: PointsRow[] };
type PairTarget = "a" | "b" | "participants";
const tabs: { id: Tab; title: string }[] = [{id:"match",title:"Input pertandingan"},{id:"pairs",title:"Peserta"},{id:"history",title:"Riwayat"},{id:"points",title:"Klasemen"}];

export default function EventPage() {
    const { eventCode } = useParams<{ eventCode: string }>();
    return <AdminAccess><EventContent key={eventCode} code={eventCode}/></AdminAccess>;
}
async function loadData(code: string): Promise<Data | null> {
    const events = await fetchEvents();
    const event = events.find(e => e.code === code.toUpperCase());
    if (!event) return null;
    const [pairs, matches, players, points] = await Promise.all([fetchPairs(event.id), fetchMatches(event.id), fetchPlayerDirectory(), fetchPoints()]);
    return { event, events, pairs, matches, players, points };
}
function normalize(s: string) { return s.toLowerCase().replace(/_/g, " ").trim().replace(/\s+/g, " "); }
function playerLabel(p: DirectoryPlayer) { return displayName(p) + (p.full_name && displayName(p) !== p.full_name ? " · " + p.full_name : "") + (p.username && p.username !== p.full_name && p.username !== displayName(p) ? " (" + p.username + ")" : ""); }

function PlayerPicker({ label, players, value, onChange, disabled }: { label: string; players: DirectoryPlayer[]; value: string; onChange: (v:string)=>void; disabled: boolean }) {
    const [search, setSearch] = useState("");
    const options = players.filter(p => p.id === value || [p.full_name,p.alternate_name,p.username].some(n => n && normalize(n).includes(normalize(search)))).sort((a,b) => playerLabel(a).localeCompare(playerLabel(b)));
    return <div className={styles.pairSearch}>
        <span className={styles.fieldLabel}>{label}</span>
        <input aria-label={"Cari " + label} className={styles.control} value={search} onChange={e => setSearch(e.target.value)} placeholder="Cari nama / nickname" disabled={disabled}/>
        <select aria-label={label} className={styles.control} value={value} onChange={e => onChange(e.target.value)} disabled={disabled}>
            <option value="">Pilih pemain ({options.length})</option>
            {options.map(p => <option key={p.id} value={p.id}>{playerLabel(p)}</option>)}
        </select>
    </div>;
}

function EventContent({ code }: { code: string }) {
    const [data,setData] = useState<Data | null>(null);
    const [loading,setLoading] = useState(true);
    const [loadError,setLoadError] = useState("");
    const [reload,setReload] = useState(0);
    const [tab,setTab] = useState<Tab>("match");
    const [draft,setDraft] = useState<MatchDraft>(()=>({round:"Prelim",date:jktDate(),a:"",b:"",sa:"",sb:"",bye:false}));
    const [edit,setEdit] = useState<string>();
    const [busy,setBusy] = useState(false);
    const [error,setError] = useState("");
    const [success,setSuccess] = useState("");
    const [target,setTarget] = useState<PairTarget | null>(null);
    const [editingPairId,setEditingPairId] = useState<string>();
    const [pa,setPa] = useState("");
    const [pb,setPb] = useState("");
    const [newPlayer,setNewPlayer] = useState<"a" | "b" | null>(null);
    const [name,setName] = useState("");
    const [nickname,setNickname] = useState("");
    const [candidates,setCandidates] = useState<{id:string;name:string}[]>([]);
    const [pairSearchA,setPairSearchA] = useState("");
    const [pairSearchB,setPairSearchB] = useState("");
    const [pointsEvent,setPointsEvent] = useState<string | null>(null);
    const [historyRound,setHistoryRound] = useState("");
    const requestRef = useRef<{ id:string; signature:string } | null>(null);
    const alive = useRef(false);

    useEffect(() => {
        alive.current = true;
        let active = true;
        loadData(code).then(rows => {
            if (!active) return;
            setData(rows);
            setLoadError("");
            if (rows) {
                try { localStorage.setItem("minton-last-tournament", rows.event.code); } catch { /* Resume is optional. */ }
                setDraft(v => ({...v,date:rows.event.event_date > jktDate() ? jktDate() : rows.event.event_date}));
            }
        }).catch(e => { if (active) setLoadError(e.message); }).finally(() => { if (active) setLoading(false); });
        return () => { active = false; alive.current = false; };
    }, [code,reload]);

    function update(patch: Partial<MatchDraft>) { setDraft(v => ({...v,...patch})); setError(""); setSuccess(""); }
    function closePair() { setTarget(null); setEditingPairId(undefined); setPa(""); setPb(""); setNewPlayer(null); setCandidates([]); }
    function changeTab(value:Tab) { setTab(value); closePair(); setError(""); setSuccess(""); }
    function openPair(value:PairTarget) { closePair(); setTarget(value); setError(""); setSuccess(""); }
    function openEditPair(pair:Pair) {
        if (!data || isPairUsed(pair.id,data.matches)) return;
        closePair();
        setTarget("participants"); setEditingPairId(pair.id);
        setPa(pair.player_a_id); setPb(pair.player_b_id);
        setError(""); setSuccess("");
    }
    function startNewPlayer(side:"a"|"b") { setNewPlayer(side); setName(""); setNickname(""); setCandidates([]); setError(""); }

    async function refresh() {
        const rows = await loadData(code);
        if (!rows) throw new Error("Event tidak ditemukan.");
        if (alive.current) setData(rows);
        return rows;
    }
    async function mutate(work:()=>Promise<string | void>, onSaved:(id:string | void)=>void, message:string) {
        setBusy(true); setError(""); setSuccess("");
        try {
            const result = await work();
            if (!alive.current) return;
            onSaved(result);
            setSuccess(message);
            try { await refresh(); } catch(e) { if (alive.current) setError("Perubahan tersimpan, tetapi data gagal dimuat ulang: " + (e instanceof Error ? e.message : String(e))); }
        } catch(e) { if (alive.current) setError(e instanceof Error ? e.message : String(e)); }
        finally { if (alive.current) setBusy(false); }
    }
    function addNewPlayer() {
        if (!name.trim() || !newPlayer) { setError("Isi nama lengkap pemain."); return; }
        const side = newPlayer;
        void mutate(async ()=>{
            const fullName = name.trim().replace(/\s+/g," ");
            const [identity] = await resolvePlayers([{
                raw_name:fullName, username:fullName.toLowerCase().replace(/ /g,"_"), full_name:fullName,
                alternate_name:nickname.trim() || null, initials:fullName.slice(0,2).toUpperCase(),
                rank:0,rating:0,division:""
            }]);
            if (identity.status!=="new") {
                const matches = new Map(identity.candidates.map(c=>[c.id,c]));
                if (identity.player_id) matches.set(identity.player_id,{id:identity.player_id,name:identity.player_name||fullName});
                setCandidates([...matches.values()]);
                throw new Error("Nama sudah terdaftar atau perlu review identitas. Pilih pemain yang benar, jangan buat duplikat.");
            }
            return createPlayer(fullName,nickname.trim());
        }, id=>{
            if (id) (side === "a" ? setPa : setPb)(id);
            setNewPlayer(null); setName(""); setNickname(""); setCandidates([]);
        }, "Pemain baru tersimpan di master pemain.");
    }
    function submitPair() {
        if (!data || !pa || !pb || pa === pb) { setError("Pilih dua pemain berbeda."); return; }
        const pairToEdit = editingPairId;
        const currentPair = pairToEdit ? data.pairs.find(pair=>pair.id===pairToEdit) : undefined;
        if (pairToEdit && (!currentPair || isPairUsed(pairToEdit,data.matches))) {
            setError("Pasangan tidak tersedia atau sudah memiliki hasil. Muat ulang event.");
            return;
        }
        if (currentPair && isSamePair(currentPair,pa,pb)) return;
        const reserved = reservedPlayerIds(data.pairs,pairToEdit);
        if (reserved.has(pa) || reserved.has(pb)) { setError("Pemain sudah terdaftar pada pasangan lain di event ini."); return; }
        const side = target;
        void mutate(()=>pairToEdit?editPair(data.event.id,pairToEdit,pa,pb):addPair(data.event.id,pa,pb), id=>{
            if (pairToEdit && id && id!==pairToEdit) {
                setDraft(v=>v.a===pairToEdit || v.b===pairToEdit ? {...v,a:v.a===pairToEdit?id:v.a,b:v.b===pairToEdit?id:v.b,sa:"",sb:""} : v);
                setPairSearchA(""); setPairSearchB(""); requestRef.current=null;
            } else if (id && (side === "a" || side === "b")) {
                setDraft(v => ({...v,[side]:id}));
            }
            closePair();
        }, pairToEdit?"Pasangan berhasil diperbarui.":"Pasangan berhasil didaftarkan.");
    }
    function submitMatch(e:FormEvent) {
        e.preventDefault();
        if (!data || busy || target || newPlayer || !canEnterMatch(data.pairs.length,draft.bye)) return;
        const invalid = validateMatch(draft,data.matches,edit);
        if (invalid) { setError(invalid); return; }
        const same = !draft.bye && data.matches.some(m => m.id !== edit && !m.is_bye && m.round===draft.round && m.played_at===draft.date && (
            (m.pair_a_id===draft.a && m.pair_b_id===draft.b && m.score_a===Number(draft.sa) && m.score_b===Number(draft.sb)) ||
            (m.pair_a_id===draft.b && m.pair_b_id===draft.a && m.score_a===Number(draft.sb) && m.score_b===Number(draft.sa))
        ));
        const signature = JSON.stringify(draft);
        const retry = !edit && requestRef.current?.signature === signature;
        if (same && !retry && !window.confirm("Hasil identik sudah ada di event, babak, dan tanggal yang sama. Simpan sebagai pertandingan terpisah?")) return;
        if (!edit && !retry) requestRef.current={id:crypto.randomUUID(),signature};
        const id = edit ?? requestRef.current!.id;
        void mutate(()=>saveMatch(data.event.id,id,draft,!!edit),()=>{
            requestRef.current=null;
            setDraft(v=>({...v,a:"",b:"",sa:"",sb:""}));
            setPairSearchA(""); setPairSearchB("");
            if (edit) { setEdit(undefined); setTab("history"); }
        }, edit?"Hasil diperbarui. Poin dihitung ulang.":"Hasil tersimpan. Poin klasemen diperbarui.");
    }
    function editMatch(match:Match) {
        setEdit(match.id); requestRef.current=null; setTarget(null);
        setDraft({round:match.round,date:match.played_at,a:match.pair_a_id,b:match.pair_b_id??"",sa:match.score_a?.toString()??"",sb:match.score_b?.toString()??"",bye:match.is_bye});
        setPairSearchA(""); setPairSearchB(""); changeTab("match");
    }
    function cancelEdit() {
        setEdit(undefined); requestRef.current=null; setDraft(v=>({...v,a:"",b:"",sa:"",sb:""})); changeTab("history");
    }
    function remove(id:string,kind:"match"|"pair") {
        if (!data || !window.confirm(kind==="match"?"Hapus hasil ini? Poin semua pemain terkait akan dihitung ulang.":"Hapus pasangan ini dari event?")) return;
        void mutate(()=>removeResult(data.event.id,id,kind),()=>{
            if (kind==="pair") {
                setDraft(v=>({...v,a:v.a===id?"":v.a,b:v.b===id?"":v.b}));
                if (id===editingPairId) closePair();
            }
            if (kind==="match" && id===edit) { setEdit(undefined); setDraft(v=>({...v,a:"",b:"",sa:"",sb:""})); }
        },kind==="match"?"Hasil dihapus. Poin dihitung ulang.":"Pasangan dihapus dari event.");
    }

    if (loading || loadError || !data) return <main className={styles.page}><Link className={styles.back} href="/dashboard/tournament">← Daftar event</Link><div className={styles.card}><h1>{code}</h1>{loading ? <p role="status" className={styles.muted}>Memuat event…</p> : <p role="alert" className={styles.error}>{loadError || "Event tidak ditemukan."}</p>}{loadError && <button className={styles.button} onClick={()=>{setLoading(true);setReload(v=>v+1);}}>Coba lagi</button>}</div></main>;

    const directory = new Map(data.players.map(player => [player.id,player]));
    const playerName = (id:string) => { const p=directory.get(id); return p?displayName(p):"Pemain tidak tersedia"; };
    const pairName = (id:string|null) => { const p=data.pairs.find(p=>p.id===id); return p?playerName(p.player_a_id)+" / "+playerName(p.player_b_id):"—"; };
    const editingPair = data.pairs.find(pair=>pair.id===editingPairId);
    const registered = reservedPlayerIds(data.pairs,editingPairId);
    const available = data.players.filter(p=>!registered.has(p.id));
    const editPairLocked = !!editingPairId && (!editingPair || isPairUsed(editingPairId,data.matches));
    const pairUnchanged = !!editingPair && isSamePair(editingPair,pa,pb);
    const sortedPairs=[...data.pairs].sort((a,b)=>pairName(a.id).localeCompare(pairName(b.id)));
    const matchReady = canEnterMatch(data.pairs.length,draft.bye);
    const needsPairRegistration = tab==="match" && !matchReady;
    const automaticPairForm = needsPairRegistration || (tab==="pairs" && !data.pairs.length);
    const invalid = validateMatch(draft,data.matches,edit);
    const aWins = !draft.bye && draft.sa!=="" && draft.sb!=="" && Number(draft.sa)!==Number(draft.sb) ? Number(draft.sa)>Number(draft.sb) : null;
    const preview = (won:boolean|null) => won===null?"—":(won?"Menang +":"Kalah +")+formatPoints(getPoints(draft.round,won))+" / pemain";
    const pairControl = (side:"a"|"b") => {
        const value=draft[side], search=side==="a"?pairSearchA:pairSearchB, setSearch=side==="a"?setPairSearchA:setPairSearchB;
        const options=sortedPairs.filter(p=>p.id===value || (p.id!==draft[side==="a"?"b":"a"] && normalize(pairName(p.id)).includes(normalize(search))));
        return <div className={styles.field}>
            <label htmlFor={"match-pair-"+side}>Pasangan {side==="a"?"1":"2"}</label>
            <input aria-label={"Cari pasangan "+(side==="a"?"1":"2")} placeholder="Cari pasangan…" value={search} onChange={e=>setSearch(e.target.value)} disabled={busy}/>
            <select id={"match-pair-"+side} value={value} onChange={e=>update({[side]:e.target.value})} disabled={busy}>
                <option value="">Pilih pasangan</option>{options.map(p=><option key={p.id} value={p.id}>{pairName(p.id)}</option>)}
            </select>
            <button type="button" className={styles.actionLink} onClick={()=>openPair(side)} disabled={busy}>+ Tambah pasangan</button>
        </div>;
    };
    const pairForm = (target || automaticPairForm) && <div className={styles.pairForm} key={editingPairId?"edit-"+editingPairId:automaticPairForm?"setup-"+data.pairs.length:target}>
        <div className={styles.between}><h3>{editingPairId?"Edit pasangan":needsPairRegistration?(data.pairs.length===0?"Pasangan pertama":"Pasangan kedua"):"Daftarkan pasangan"}</h3>{!automaticPairForm && <button type="button" className={styles.smallButton} onClick={closePair} disabled={busy}>{editingPairId?"Batal":"Tutup"}</button>}</div>
        <div className={styles.grid2}>
            <div><PlayerPicker label="Pemain 1" players={available.filter(p=>p.id!==pb)} value={pa} onChange={setPa} disabled={busy}/><button type="button" className={styles.actionLink} onClick={()=>startNewPlayer("a")} disabled={busy}>+ Pemain belum terdaftar</button></div>
            <div><PlayerPicker label="Pemain 2" players={available.filter(p=>p.id!==pa)} value={pb} onChange={setPb} disabled={busy}/><button type="button" className={styles.actionLink} onClick={()=>startNewPlayer("b")} disabled={busy}>+ Pemain belum terdaftar</button></div>
        </div>
        {newPlayer && <div className={styles.pairForm}>
            <h3>Pemain baru · Pemain {newPlayer==="a"?1:2}</h3>
            <p className={styles.caption}>Nama diperiksa terhadap master pemain dan alias yang sudah ada sebelum disimpan.</p>
            <div className={styles.grid2}>
                <div className={styles.field}><label htmlFor="new-name">Nama lengkap</label><input id="new-name" value={name} onChange={e=>{setName(e.target.value);setCandidates([]);setError("");}} maxLength={100} disabled={busy}/></div>
                <div className={styles.field}><label htmlFor="new-nick">Nickname (opsional)</label><input id="new-nick" value={nickname} onChange={e=>{setNickname(e.target.value);setCandidates([]);setError("");}} maxLength={100} disabled={busy}/></div>
            </div>
            {candidates.length>0 && <div className={styles.pairList}>{candidates.map(candidate=>{
                const player=directory.get(candidate.id);
                const unavailable=!player||registered.has(candidate.id)||candidate.id===(newPlayer==="a"?pb:pa);
                return <div className={styles.pairRow} key={candidate.id}><span>{player?playerLabel(player):candidate.name}{unavailable&&<span className={styles.caption}> · tidak tersedia untuk pasangan ini</span>}</span><button type="button" className={styles.smallButton} disabled={busy||unavailable} onClick={()=>{(newPlayer==="a"?setPa:setPb)(candidate.id);setNewPlayer(null);setCandidates([]);setError("");}}>Pilih pemain</button></div>;
            })}</div>}
            <div className={styles.row}><button type="button" className={styles.primary} onClick={addNewPlayer} disabled={busy||!name.trim()}>Simpan & pilih pemain</button><button type="button" className={styles.button} onClick={()=>setNewPlayer(null)} disabled={busy}>Batal</button></div>
        </div>}
        <p className={styles.caption}>{editPairLocked?"Pasangan sudah memiliki hasil atau tidak tersedia untuk diedit.":"Satu pemain hanya boleh bergabung dengan satu pasangan dalam event ini."}</p>
        <div><button type="button" className={styles.primary} onClick={submitPair} disabled={busy||!pa||!pb||pa===pb||!!newPlayer||editPairLocked||pairUnchanged}>{busy?"Memproses…":editingPairId?"Simpan perubahan":"Simpan pasangan"}</button></div>
    </div>;

    return <main className={styles.page}>
        <Link href="/dashboard/tournament" className={styles.back}>← Daftar event</Link>
        <header className={styles.header}>
            <div><p className={styles.kicker}>{data.event.code}</p><h1>{data.event.name}</h1><p className={styles.muted}>{data.event.event_date.split("-").reverse().join("/")} · {data.pairs.length} pasangan · {data.matches.filter(m=>!m.is_bye).length} pertandingan</p></div>
            <Link href="/points" className={styles.button}>Klasemen publik →</Link>
        </header>
        <div className={styles.tabs} role="tablist" aria-label="Kelola event">{tabs.map(t=><button key={t.id} id={"tab-"+t.id} role="tab" aria-selected={tab===t.id} aria-controls="event-panel" disabled={busy} onClick={()=>changeTab(t.id)}>{t.title}</button>)}</div>
        <div id="event-panel" role="tabpanel" aria-labelledby={"tab-"+tab}>
        {error && <div className={styles.error} role="alert">{error}</div>}
        {success && <div className={styles.success} role="status">{success}</div>}
        {needsPairRegistration && <section className={styles.card}>
            <div className={styles.registrationHeader}>
                <h2>Daftarkan pasangan</h2>
                <span className={styles.registrationCount}>{data.pairs.length}/2 pasangan terdaftar</span>
            </div>
            <p className={styles.muted}>Pilih dua pemain dari master pemain untuk setiap pasangan. Input skor akan tersedia setelah dua pasangan terdaftar.</p>
            {data.pairs.length===1 && <div className={styles.pairList}>
                <div className={styles.pairRow}>
                    <div><strong>{pairName(data.pairs[0].id)}</strong><p className={styles.caption}>Pasangan sudah terdaftar</p></div>
                    <button type="button" className={styles.smallButton} disabled={busy} onClick={()=>{
                        closePair();
                        update({round:"R32",bye:true,a:data.pairs[0].id,b:"",sa:"",sb:""});
                    }}>Catat BYE R32</button>
                </div>
            </div>}
            {pairForm}
        </section>}
        {tab==="match" && matchReady && <section className={styles.card}>
            <div className={styles.between}><h2>{edit?"Edit hasil pertandingan":"Hasil pertandingan ganda"}</h2>{edit&&<button className={styles.smallButton} onClick={cancelEdit} disabled={busy}>Batal edit</button>}</div>
            <form onSubmit={submitMatch}>
                <div className={styles.grid2} style={{marginBottom:20}}>
                    <div className={styles.field}><label htmlFor="match-event">Kode event</label><select id="match-event" value={data.event.code} disabled={busy} onChange={e=>{if (!edit||window.confirm("Tinggalkan edit hasil ini?")) window.location.assign("/dashboard/tournament/"+e.target.value);}}>{data.events.map(e=><option key={e.id} value={e.code}>{e.code}</option>)}</select></div>
                    <div className={styles.field}><label htmlFor="match-date">Tanggal pertandingan</label><input id="match-date" type="date" value={draft.date} max={jktDate()} onChange={e=>update({date:e.target.value})} required disabled={busy}/></div>
                </div>
                <div className={styles.between}><span className={styles.fieldLabel}>Babak</span><span className={styles.gold}>{ROUND_LABELS[draft.round]} · ×{formatPoints(MULTIPLIERS[draft.round])}</span></div>
                <div className={styles.rounds}>{ROUNDS.map(round=><button type="button" key={round} aria-pressed={draft.round===round} className={styles.round} onClick={()=>update({round,bye:round==="R32"&&draft.bye})} disabled={busy}><strong>{round}</strong><span>×{formatPoints(MULTIPLIERS[round])}</span></button>)}</div>
                {draft.round==="R32"&&<div className={styles.segment}><button type="button" aria-pressed={!draft.bye} onClick={()=>update({bye:false})} disabled={busy}>Pertandingan</button><button type="button" aria-pressed={draft.bye} onClick={()=>update({bye:true,b:"",sa:"",sb:""})} disabled={busy}>BYE ke R16</button></div>}
                <div className={styles.matchCard}>
                    {draft.bye ? <>{pairControl("a")}<p className={styles.notice}>BYE R32 → R16. Masing-masing pemain menerima +2 poin tanpa hasil pertandingan.</p></> : <div className={styles.matchGrid}>
                        {pairControl("a")}
                        <div className={`${styles.field} ${styles.score}`}><label htmlFor="score-a">Skor</label><input id="score-a" aria-label="Skor pasangan 1" inputMode="numeric" placeholder="–" value={draft.sa} onChange={e=>update({sa:e.target.value})} disabled={busy}/></div>
                        <span className={styles.versus}>VS</span>
                        <div className={`${styles.field} ${styles.score}`}><label htmlFor="score-b">Skor</label><input id="score-b" aria-label="Skor pasangan 2" inputMode="numeric" placeholder="–" value={draft.sb} onChange={e=>update({sb:e.target.value})} disabled={busy}/></div>
                        {pairControl("b")}
                    </div>}
                    {pairForm}
                    <div className={styles.pointPreview}><span>Pasangan 1 <span className={styles.gold}>{draft.bye?"+2 / pemain":preview(aWins)}</span></span>{!draft.bye&&<span>Pasangan 2 <span className={styles.gold}>{preview(aWins===null?null:!aWins)}</span></span>}</div>
                </div>
                <div className={styles.matchFooter}><span className={styles.muted}>Menang +{formatPoints(getPoints(draft.round,true))} · Kalah +{formatPoints(getPoints(draft.round,false))}</span><button className={styles.primary} type="submit" disabled={busy||!!target||!!invalid}>{busy?"Menyimpan…":edit?"Simpan perubahan":"Simpan pertandingan"}</button></div>
                {invalid && draft.a && (draft.bye||draft.b) && (draft.bye||draft.sa!==""&&draft.sb!=="") && <p className={styles.caption} style={{marginTop:12}}>{invalid}</p>}
            </form>
        </section>}
        {tab==="pairs" && <section className={styles.card}>
            <div className={styles.between}><h2>Pasangan terdaftar · {data.pairs.length}</h2>{data.pairs.length>0 && <button className={styles.primary} onClick={()=>openPair("participants")} disabled={busy}>+ Tambah pasangan</button>}</div>
            {!editingPairId && pairForm}
            {data.pairs.length>0 && <div className={styles.pairList}>{sortedPairs.map(p=>{
                const used=isPairUsed(p.id,data.matches);
                return <div key={p.id}>
                    <div className={styles.pairRow}>
                        <div><strong>{pairName(p.id)}</strong><p className={styles.caption}>{used?"Sudah memiliki hasil · Terkunci":"Belum memiliki hasil"}</p></div>
                        <div className={styles.pairActions}>
                            <button type="button" className={styles.smallButton} disabled={busy||used} aria-label={"Edit pasangan "+pairName(p.id)} onClick={()=>openEditPair(p)}>Edit</button>
                            <button type="button" className={styles.smallButton} disabled={busy||used} aria-label={"Hapus pasangan "+pairName(p.id)} onClick={()=>remove(p.id,"pair")}>Hapus</button>
                        </div>
                    </div>
                    {editingPairId===p.id && pairForm}
                </div>;
            })}</div>}
        </section>}
        {tab==="history" && <section className={styles.card}>
            <div className={styles.between}><h2>Riwayat · {data.matches.length}</h2><select aria-label="Filter babak" className={styles.control} style={{width:"auto",marginBottom:14}} value={historyRound} onChange={e=>setHistoryRound(e.target.value)}><option value="">Semua babak</option>{ROUNDS.map(r=><option key={r}>{r}</option>)}</select></div>
            {!data.matches.filter(m=>!historyRound||m.round===historyRound).length?<p className={styles.empty}>Belum ada hasil pertandingan.</p>:<div className={styles.history}>{[...data.matches].reverse().filter(m=>!historyRound||m.round===historyRound).map(m=><article className={styles.historyRow} key={m.id}>
                <div className={styles.between}><span className={styles.eventCode}>{m.round} · ×{formatPoints(MULTIPLIERS[m.round])}</span><span className={styles.caption}>{m.played_at.split("-").reverse().join("/")}</span></div>
                {m.is_bye?<strong>{pairName(m.pair_a_id)} · BYE ke R16 <span className={styles.gold}>+2 / pemain</span></strong>:<div className={styles.historyScore}><span>{pairName(m.pair_a_id)}<br/><small className={styles.gold}>+{formatPoints(getPoints(m.round,m.score_a!>m.score_b!))} / pemain</small></span><strong>{m.score_a} : {m.score_b}</strong><span>{pairName(m.pair_b_id)}<br/><small className={styles.gold}>+{formatPoints(getPoints(m.round,m.score_b!>m.score_a!))} / pemain</small></span></div>}
                <div className={styles.row}><button className={styles.smallButton} disabled={busy} onClick={()=>editMatch(m)}>Edit</button><button className={styles.smallButton} disabled={busy} onClick={()=>remove(m.id,"match")}>Hapus</button></div>
            </article>)}</div>}
        </section>}
        {(tab==="points"||(tab==="match"&&matchReady)) && <section className={styles.card}>
            <div className={styles.between}><h2>Klasemen</h2><select aria-label="Filter event klasemen" value={pointsEvent??data.event.id} onChange={e=>setPointsEvent(e.target.value)} className={styles.control} style={{width:"min(100%, 260px)",marginBottom:16}}><option value="">Semua event</option>{data.events.map(event=><option key={event.id} value={event.id}>{event.code}</option>)}</select></div>
            <TournamentPointsTable rows={(pointsEvent??data.event.id)?data.points.filter(row=>row.tournament_id===(pointsEvent??data.event.id)):data.points}/>
        </section>}
        </div>
    </main>;
}
