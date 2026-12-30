"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import AdminAccess from "@/app/components/AdminAccess";
import { fetchPlayerDirectory, type DirectoryPage, type RegistrationStatus } from "@/lib/playerDirectory";
import styles from "./PlayerDirectory.module.css";

type DirectoryQuery = { search: string; status: RegistrationStatus; page: number };
type DirectoryResult = { query: DirectoryQuery } & ({ data: DirectoryPage } | { error: string });

const numberFormat = new Intl.NumberFormat("id-ID");

export default function PlayerDirectoryPage() {
    return <AdminAccess><PlayerDirectory /></AdminAccess>;
}

function PlayerDirectory() {
    const [query, setQuery] = useState<DirectoryQuery>({ search: "", status: "all", page: 1 });
    const [result, setResult] = useState<DirectoryResult | null>(null);

    useEffect(() => {
        const controller = new AbortController();
        const timer = setTimeout(async () => {
            try {
                const data = await fetchPlayerDirectory(query.search, query.status, query.page, controller.signal);
                if (!controller.signal.aborted) setResult({ query, data });
            } catch (error) {
                if (controller.signal.aborted) return;
                setResult({ query, error: error instanceof Error ? error.message : "Daftar player gagal dimuat. Coba lagi." });
            }
        }, 200);

        return () => {
            clearTimeout(timer);
            controller.abort();
        };
    }, [query]);

    const current = result?.query === query ? result : null;
    const data = current && "data" in current ? current.data : null;
    const error = current && "error" in current ? current.error : null;
    const filtersMatch = result?.query.search === query.search && result.query.status === query.status;
    const paginationData = filtersMatch && "data" in result ? result.data : null;
    const totalPages = paginationData ? Math.max(1, Math.ceil(paginationData.total / paginationData.page_size)) : 1;
    const canGoBack = query.page > 1;
    const canGoForward = query.page < totalPages;
    const hasFilters = query.search.trim() !== "" || query.status !== "all";

    function goToPage(page: number) {
        if (current && page >= 1 && page <= totalPages) setQuery({ ...query, page });
    }

    return (
        <main className={styles.page} lang="id">
            <Link href="/dashboard" className={styles.back}>← Admin Dashboard</Link>
            <header className={styles.header}>
                <h1>Daftar Player</h1>
                <Link href="/dashboard/players/new" className={styles.addPlayer}>+ Tambah Player</Link>
            </header>

            <section className={styles.directory} aria-label="Direktori player">
                <div className={styles.filters}>
                    <label>
                        Cari player
                        <input
                            type="search"
                            placeholder="Nama atau Registered ID"
                            autoComplete="off"
                            value={query.search}
                            onChange={event => setQuery({ ...query, search: event.target.value, page: 1 })}
                        />
                    </label>
                    <label>
                        Status registrasi
                        <span className={styles.selectWrap}>
                            <select
                                value={query.status}
                                onChange={event => setQuery({ ...query, status: event.target.value as RegistrationStatus, page: 1 })}
                            >
                                <option value="all">Semua</option>
                                <option value="registered">Terdaftar</option>
                                <option value="unregistered">Belum terdaftar</option>
                            </select>
                        </span>
                    </label>
                </div>

                <div className={styles.result} role="status">
                    {!current && "Memuat daftar player…"}
                    {data && `${numberFormat.format(data.total)} player`}
                </div>
                {error && (
                    <div className={styles.loadError}>
                        <p role="alert">{error}</p>
                        <button type="button" onClick={() => setQuery({ ...query })}>Coba lagi</button>
                    </div>
                )}
                {data && (
                    <table className={styles.table} aria-label="Daftar player">
                        <thead>
                            <tr>
                                <th scope="col" aria-sort="ascending">Nama</th>
                                <th scope="col">Registered ID</th>
                                <th scope="col">Divisi</th>
                            </tr>
                        </thead>
                        <tbody>
                            {data.players.map(player => (
                                <tr key={player.id}>
                                    <th scope="row">{player.full_name}</th>
                                    <td className={player.registered_id ? styles.registeredId : styles.muted}>
                                        {player.registered_id ?? "Belum terdaftar"}
                                    </td>
                                    <td className={player.division_name ? undefined : styles.muted}>
                                        {player.division_name ?? <span aria-label="Belum ada divisi">—</span>}
                                    </td>
                                </tr>
                            ))}
                            {data.players.length === 0 && (
                                <tr>
                                    <td colSpan={3} className={styles.empty}>
                                        {data.total > 0 ? "Tidak ada player di halaman ini." : hasFilters ? "Tidak ada player yang cocok." : "Belum ada player."}
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                )}
                {(canGoBack || totalPages > 1) && (
                    <nav className={styles.pagination} aria-label="Halaman daftar player">
                        <span>Halaman {numberFormat.format(query.page)} dari {numberFormat.format(totalPages)}</span>
                        <div className={styles.pageButtons}>
                            <button type="button" aria-disabled={!current || !canGoBack} onClick={() => goToPage(Math.min(query.page - 1, totalPages))}>
                                Sebelumnya
                            </button>
                            <button type="button" aria-disabled={!current || !canGoForward} onClick={() => goToPage(query.page + 1)}>
                                Berikutnya
                            </button>
                        </div>
                    </nav>
                )}
            </section>
        </main>
    );
}
