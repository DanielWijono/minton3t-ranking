"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import AdminAccess from "@/app/components/AdminAccess";
import {
    fetchPlayerDivisions,
    registerPlayer,
    type ExistingPlayer,
    type PlayerDivision,
    type RegisteredPlayer,
} from "@/lib/playerRegistration";
import styles from "./PlayerRegistration.module.css";

const REVIEW_MESSAGE = "Nama perlu dicek di direktori player sebelum bisa didaftarkan.";
const NICKNAME_MESSAGE = "Nama panggilan ini sudah dipakai atau perlu dicek. Ubah nama panggilan atau kosongkan.";

export default function AddPlayerPage() {
    return <AdminAccess><AddPlayerForm /></AdminAccess>;
}

function AddPlayerForm() {
    const [name, setName] = useState("");
    const [nickname, setNickname] = useState("");
    const [divisionId, setDivisionId] = useState("");
    const [divisions, setDivisions] = useState<PlayerDivision[]>([]);
    const [divisionStatus, setDivisionStatus] = useState<"loading" | "ready" | "unavailable">("loading");
    const [existing, setExisting] = useState<ExistingPlayer | null>(null);
    const [nameError, setNameError] = useState("");
    const [nicknameError, setNicknameError] = useState("");
    const [error, setError] = useState("");
    const [registered, setRegistered] = useState<RegisteredPlayer | null>(null);
    const [saving, setSaving] = useState(false);
    const nameCheck = useRef(0);
    const savingRef = useRef(false);

    useEffect(() => {
        let active = true;
        fetchPlayerDivisions().then(rows => {
            if (!active) return;
            setDivisions(rows);
            setDivisionStatus("ready");
        }).catch(() => {
            if (active) setDivisionStatus("unavailable");
        });
        return () => {
            active = false;
            nameCheck.current += 1;
        };
    }, []);

    async function checkName() {
        if (!name.trim() || existing || savingRef.current) return;
        const check = ++nameCheck.current;
        try {
            const result = await registerPlayer({ name, checkOnly: true });
            if (check !== nameCheck.current) return;
            if (result.status === "duplicate") setExisting(result);
            if (result.status === "review") setNameError(REVIEW_MESSAGE);
        } catch {
            // The save operation checks the name again and reports any errors.
        }
    }

    function updateName(value: string) {
        nameCheck.current += 1;
        setName(value);
        setExisting(null);
        setNameError("");
        setError("");
    }

    async function savePlayer(existingPlayerId?: string) {
        if (savingRef.current) return;
        if (!name.trim()) {
            setNameError("Masukkan nama lengkap player.");
            return;
        }
        nameCheck.current += 1;
        savingRef.current = true;
        setSaving(true);
        setRegistered(null);
        setError("");
        setNameError("");
        setNicknameError("");
        try {
            const result = await registerPlayer({ name, nickname, divisionId, existingPlayerId });
            switch (result.status) {
                case "registered":
                    setRegistered(result);
                    setExisting(null);
                    setName("");
                    setNickname("");
                    setDivisionId("");
                    break;
                case "duplicate":
                    setExisting(result);
                    break;
                case "review":
                    setExisting(null);
                    setNameError(REVIEW_MESSAGE);
                    break;
                case "nickname_conflict":
                    setNicknameError(NICKNAME_MESSAGE);
                    break;
                default:
                    setError("Database belum mengonfirmasi penyimpanan player.");
            }
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : "Player gagal disimpan. Coba lagi.");
        } finally {
            savingRef.current = false;
            setSaving(false);
        }
    }

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!existing) void savePlayer();
    }

    return (
        <main className={styles.page} lang="id">
            <Link href="/dashboard" className={styles.back}>← Admin Dashboard</Link>
            <h1 className={styles.title}>Tambah Player</h1>

            <form className={styles.form} onSubmit={submit}>
                <div className={styles.fields}>
                    <div className={`${styles.field} ${styles.fullName}`}>
                        <label htmlFor="player-name">Nama lengkap <span className={styles.required}>Wajib</span></label>
                        <input
                            id="player-name"
                            name="name"
                            autoComplete="off"
                            placeholder="Contoh: Dimas Pratama"
                            required
                            maxLength={100}
                            value={name}
                            onChange={event => updateName(event.target.value)}
                            onBlur={() => void checkName()}
                            disabled={saving}
                            aria-invalid={Boolean(existing || nameError)}
                            aria-describedby={existing || nameError ? "player-name-message" : undefined}
                        />
                        {existing && (
                            <div className={styles.duplicate}>
                                <div id="player-name-message" role="alert">
                                    <strong>Nama player sudah ada</strong>
                                    <p>{existing.full_name} · {existing.can_register ? "Belum punya nomor registrasi" : "Sudah terdaftar"}</p>
                                </div>
                                {existing.can_register && (
                                    <button className={styles.secondary} type="button" disabled={saving} onClick={() => void savePlayer(existing.player_id)}>
                                        {saving ? "Menyimpan…" : "Daftarkan profil ini"}
                                    </button>
                                )}
                            </div>
                        )}
                        {nameError && <p id="player-name-message" role="alert" className={styles.error}>{nameError}</p>}
                    </div>

                    <div className={styles.field}>
                        <label htmlFor="player-nickname">Nama panggilan <span>Opsional</span></label>
                        <input
                            id="player-nickname"
                            name="nickname"
                            autoComplete="off"
                            placeholder="Contoh: Dimas"
                            maxLength={100}
                            value={nickname}
                            onChange={event => { setNickname(event.target.value); setNicknameError(""); }}
                            disabled={saving}
                            aria-invalid={Boolean(nicknameError)}
                            aria-describedby={nicknameError ? "player-nickname-message" : undefined}
                        />
                        {nicknameError && <p id="player-nickname-message" role="alert" className={styles.error}>{nicknameError}</p>}
                    </div>

                    <div className={styles.field}>
                        <label htmlFor="player-division">Divisi <span>Opsional</span></label>
                        <div className={styles.selectWrap}>
                            <select
                                id="player-division"
                                name="division"
                                value={divisionId}
                                onChange={event => setDivisionId(event.target.value)}
                                disabled={saving || divisionStatus !== "ready"}
                            >
                                <option value="">{divisionStatus === "loading" ? "Memuat divisi…" : "Pilih divisi"}</option>
                                {divisions.map(division => <option key={division.id} value={division.id}>{division.name}</option>)}
                            </select>
                        </div>
                        {divisionStatus === "unavailable" && <p role="status" className={styles.hint}>Divisi tidak dapat dimuat. Player tetap bisa disimpan.</p>}
                    </div>
                </div>

                <div className={styles.registry} role="status">
                    <span className={styles.registryIcon} aria-hidden="true">#</span>
                    <div className={styles.registryLabel}>
                        <strong>Nomor registrasi</strong>
                        <span>{registered ? `${registered.full_name} berhasil didaftarkan` : "Otomatis setelah disimpan"}</span>
                    </div>
                    <span className={registered ? styles.registeredNumber : styles.pendingNumber} aria-hidden={!registered || undefined}>
                        {registered?.registered_id ?? "—"}
                    </span>
                </div>
                {error && <p role="alert" className={styles.saveError}>{error}</p>}
                <div className={styles.actions}>
                    {registered && <Link href="/dashboard/players" className={styles.directoryLink}>Lihat Daftar Player</Link>}
                    <button className={styles.save} type="submit" disabled={saving || Boolean(existing || nameError || nicknameError)}>
                        {saving && !existing ? "Menyimpan…" : "Simpan Player"}
                    </button>
                </div>
            </form>
        </main>
    );
}
