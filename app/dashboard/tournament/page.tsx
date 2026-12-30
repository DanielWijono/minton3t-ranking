"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import AdminAccess from "@/app/components/AdminAccess";
import { createEvent, fetchEvents } from "@/lib/tournamentApi";
import { jktDate, type EventRow } from "@/lib/tournament";
import styles from "./Tournament.module.css";

export default function TournamentPage() {
    return <AdminAccess><TournamentList /></AdminAccess>;
}

function TournamentList() {
    const [events, setEvents] = useState<EventRow[]>([]);
    const [last, setLast] = useState("");
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState("");
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const [showCreate, setShowCreate] = useState(false);
    const [code, setCode] = useState("");
    const [name, setName] = useState("");
    const [date, setDate] = useState(jktDate);
    const [search, setSearch] = useState("");
    const [reload, setReload] = useState(0);

    useEffect(() => {
        let active = true;
        fetchEvents().then(rows => {
            if (!active) return;
            setEvents(rows);
            try { setLast(localStorage.getItem("minton-last-tournament") || ""); } catch { /* Resume is optional. */ }
            setLoadError("");
        }).catch(e => { if (active) setLoadError(e.message); }).finally(() => { if (active) setLoading(false); });
        return () => { active = false; };
    }, [reload]);

    async function submit(e: FormEvent) {
        e.preventDefault();
        setBusy(true);
        setError("");
        try {
            await createEvent(code.trim(), name.trim(), date);
            // Navigate only after the server confirms the event.
            window.location.assign("/dashboard/tournament/" + encodeURIComponent(code.trim().toUpperCase()));
        } catch (e) {
            setError(e instanceof Error ? e.message : "Event gagal dibuat.");
            setBusy(false);
        }
    }

    const recent = events.find(event => event.code === last);
    const filtered = [...events].reverse().filter(e => (e.code + " " + e.name).toLowerCase().includes(search.toLowerCase()));
    return <main className={styles.page}>
        <Link href="/dashboard" className={styles.back}>← Admin Dashboard</Link>
        <header className={styles.header}>
            <div><p className={styles.kicker}>ADMIN / MINTON3T</p><h1>Tournament</h1><p className={styles.muted}>Kelola event, pasangan, hasil pertandingan dan poin.</p></div>
            <button className={styles.primary} onClick={() => setShowCreate(v => !v)} disabled={loading || !!loadError}>{showCreate ? "Tutup formulir" : "+ Buat event"}</button>
        </header>
        {loadError && <div role="alert" className={styles.error}>Event tidak dapat dimuat. Pastikan migration Tournament sudah diterapkan di Supabase. {loadError} <button className={styles.smallButton} onClick={() => { setLoading(true); setReload(v => v+1); }}>Coba lagi</button></div>}
        {showCreate && <form className={styles.card} onSubmit={submit}>
            <h2>Event baru</h2>
            <div className={styles.eventForm}>
                <div className={styles.field}><label htmlFor="event-code">Kode event</label><input id="event-code" placeholder="M3T-OPEN-01" value={code} onChange={e => setCode(e.target.value.toUpperCase())} required pattern="[A-Z0-9][A-Z0-9_\-]{0,31}" maxLength={32} disabled={busy}/></div>
                <div className={styles.field}><label htmlFor="event-name">Nama event</label><input id="event-name" placeholder="Minton3T Open" value={name} onChange={e => setName(e.target.value)} required maxLength={100} disabled={busy}/></div>
                <div className={styles.field}><label htmlFor="event-date">Tanggal event</label><input id="event-date" type="date" value={date} onChange={e => setDate(e.target.value)} required disabled={busy}/></div>
            </div>
            {error && <p role="alert" className={styles.error}>{error}</p>}
            <div className={styles.matchFooter}><span className={styles.caption}>Kode event harus unik.</span><button className={styles.primary} disabled={busy}>{busy ? "Menyimpan…" : "Buat event & kelola pertandingan"}</button></div>
        </form>}
        {recent && <section className={styles.card}><div className={styles.between}><div><p className={styles.kicker}>TERAKHIR DIBUKA</p><strong>{recent.name}</strong><p className={styles.muted}>{recent.code}</p></div><Link className={styles.primary} href={"/dashboard/tournament/" + recent.code}>Lanjutkan input →</Link></div></section>}
        <section className={styles.card}>
            <div className={styles.between}><h2>Daftar event</h2><input aria-label="Cari event" placeholder="Cari event…" className={styles.control} style={{width:"min(100%, 260px)", marginBottom:16}} value={search} onChange={e => setSearch(e.target.value)}/></div>
            {loading ? <p className={styles.muted} role="status">Memuat event…</p> : !loadError && (filtered.length ? <div className={styles.eventList}>{filtered.map(event => <Link className={styles.event} key={event.id} href={"/dashboard/tournament/" + event.code}><span className={styles.eventCode}>{event.code}</span><strong>{event.name}</strong><span className={styles.muted}>{event.event_date.split("-").reverse().join("/")}</span><span className={styles.link}>Kelola event →</span></Link>)}</div> : <p className={styles.empty}>{search ? "Tidak ada event yang sesuai." : "Belum ada event. Buat event untuk mulai mencatat hasil."}</p>)}
        </section>
    </main>;
}
