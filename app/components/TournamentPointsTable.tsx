"use client";

import { rankPoints, displayName, formatPoints, type PointsRow } from "@/lib/tournament";
import styles from "@/app/dashboard/tournament/Tournament.module.css";

export default function TournamentPointsTable({ rows, search = "" }: { rows: PointsRow[]; search?: string }) {
    const ranked = rankPoints(rows).filter(row => [row.full_name, row.alternate_name, row.username].some(name => name?.toLowerCase().includes(search.toLowerCase())));
    if (!ranked.length) return <p className={styles.empty}>Belum ada pemain yang sesuai.</p>;
    return <div className={styles.tableWrap}>
        <table className={styles.table}>
            <thead><tr>{["#", "Pemain", "Main", "Menang", "Kalah", "BYE", "Poin"].map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
            <tbody>{ranked.map(row => <tr key={row.player_id}><td>{row.rank}</td><td><strong>{displayName(row)}</strong>{row.full_name && row.full_name !== displayName(row) && <div className={styles.caption}>{row.full_name}</div>}</td><td>{row.played}</td><td>{row.wins}</td><td>{row.losses}</td><td>{row.byes}</td><td>{formatPoints(row.points)}</td></tr>)}</tbody>
        </table>
    </div>;
}
