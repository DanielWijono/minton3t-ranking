"use client";

import { useState, useEffect } from "react";
import * as XLSX from "xlsx";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import { importRankings } from "@/lib/mintonApi";
import { parseLeaderboardRows, parseMvpRows, type LeaderboardUploadRow, type MvpUploadRow } from "@/lib/rankingImport";
import { useIdentityReview } from "@/lib/useIdentityReview";
import ImportIdentityReview from "@/app/components/ImportIdentityReview";
import AdminAccess from "@/app/components/AdminAccess";
import PageVisibilitySettings from "./PageVisibilitySettings";

interface Division {
    id: string;
    name: string;
    color: string;
}

export default function Dashboard() {
    return <AdminAccess><DashboardContent /></AdminAccess>;
}

function DashboardContent() {
    const router = useRouter();
    // Dashboard Mode
    const [uploadType, setUploadType] = useState<"leaderboard" | "mvp">("leaderboard");

    // Leaderboard State
    const [parsedData, setParsedData] = useState<LeaderboardUploadRow[]>([]);
    const [fileName, setFileName] = useState("");
    const [isSyncing, setIsSyncing] = useState(false);
    const leaderboardReview = useIdentityReview();
    const mvpReview = useIdentityReview();

    // MVP State
    const [mvpPreviewData, setMvpPreviewData] = useState<MvpUploadRow[]>([]);
    const [mvpFileName, setMvpFileName] = useState("");
    const [selectedMonth, setSelectedMonth] = useState<number>(new Date().getMonth() + 1);
    const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear());
    const [divisions, setDivisions] = useState<Division[]>([]);

    // Fetch divisions for MVP
    useEffect(() => {
        const fetchDivisions = async () => {
            const { data } = await supabase.from("divisions").select("*");
            if (data) setDivisions(data);
        };
        fetchDivisions();
    }, []);

    // Drag and Drop State
    const [isDragging, setIsDragging] = useState(false);

    const onDragOver = (e: React.DragEvent) => {
        e.preventDefault();
        setIsDragging(true);
    };

    const onDragLeave = (e: React.DragEvent) => {
        e.preventDefault();
        setIsDragging(false);
    };

    const onDrop = (e: React.DragEvent) => {
        e.preventDefault();
        setIsDragging(false);
        const file = e.dataTransfer.files?.[0];
        if (file) processFile(file);
    };

    const processFile = async (file: File) => {
        setFileName(file.name);
        setParsedData([]);
        leaderboardReview.clear();
        try {
            const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
            const sheet = workbook.Sheets[workbook.SheetNames[0]];
            const rows = parseLeaderboardRows(XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet));
            setParsedData(rows);
            await leaderboardReview.prepare(rows);
        } catch (error) {
            alert(error instanceof Error ? error.message : String(error));
        }
    };

    const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) processFile(file);
    };

    // MVP Drag and Drop State
    const [isMVPDragging, setIsMVPDragging] = useState(false);

    const onMVPDragOver = (e: React.DragEvent) => {
        e.preventDefault();
        setIsMVPDragging(true);
    };

    const onMVPDragLeave = (e: React.DragEvent) => {
        e.preventDefault();
        setIsMVPDragging(false);
    };

    const onMVPDrop = (e: React.DragEvent) => {
        e.preventDefault();
        setIsMVPDragging(false);
        const file = e.dataTransfer.files?.[0];
        if (file) processMVPFile(file);
    };

    const processMVPFile = async (file: File) => {
        setMvpFileName(file.name);
        setMvpPreviewData([]);
        mvpReview.clear();
        try {
            const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
            const sheet = workbook.Sheets[workbook.SheetNames[0]];
            const rows = parseMvpRows(XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet));
            setMvpPreviewData(rows);
            await mvpReview.prepare(rows);
        } catch (error) {
            alert(error instanceof Error ? error.message : String(error));
        }
    };

    const handleMVPFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) processMVPFile(file);
    };

    const handleLeaderboardSync = async () => {
        if (!leaderboardReview.ready || isSyncing) return;
        if (!window.confirm(`Replace the entire leaderboard with ${leaderboardReview.payload.length} rows?`)) return;
        setIsSyncing(true);
        try {
            const result = await importRankings("leaderboard", leaderboardReview.payload);
            alert(`Leaderboard synced: ${result.imported} entries, ${result.new_players} new players.`);
            setParsedData([]);
            setFileName("");
            leaderboardReview.clear();
            router.push("/");
        } catch (error) {
            console.error("Leaderboard import error", error);
            alert("Sync failed: " + (error instanceof Error ? error.message : String(error)));
        } finally {
            setIsSyncing(false);
        }
    };

    const handleMVPSync = async () => {
        if (!mvpReview.ready || isSyncing) return;
        if (!window.confirm(`Replace MVP rankings for ${selectedMonth}/${selectedYear} with ${mvpReview.payload.length} rows?`)) return;
        setIsSyncing(true);
        try {
            const result = await importRankings("mvp", mvpReview.payload, selectedYear, selectedMonth);
            alert(`MVP synced: ${result.imported} entries, ${result.new_players} new players.`);
            setMvpPreviewData([]);
            setMvpFileName("");
            mvpReview.clear();
        } catch (error) {
            console.error("MVP import error", error);
            alert("Failed to sync MVP data: " + (error instanceof Error ? error.message : String(error)));
        } finally {
            setIsSyncing(false);
        }
    };

    const getDivisionColor = (divisionName: string): string => {
        const division = divisions.find(
            (d) => d.name.toUpperCase() === divisionName.toUpperCase()
        );
        return division?.color || "#6b7280";
    };

    return (
        <div
            className="min-h-screen w-full text-white p-8"
            style={{
                background: "linear-gradient(180deg, #0c1929 0%, #132238 40%, #0c1929 100%)",
                display: "flex",
                justifyContent: "center",
            }}
        >
            <div className="max-w-4xl w-full mx-auto">
                <h1
                    className="text-3xl font-bold text-center"
                    style={{ marginBottom: "64px" }}
                >
                    Admin Dashboard
                </h1>

                <PageVisibilitySettings />

                {/* Upload Type Selector */}
                <div className="flex flex-wrap justify-center gap-4" style={{ marginBottom: "20px" }}>
                    <button
                        onClick={() => setUploadType("leaderboard")}
                        className={`px-10 py-4 min-w-[240px] text-lg rounded-xl font-bold transition-all transform hover:scale-105 border-2 ${uploadType === "leaderboard"
                            ? "bg-[#d4a853] text-black border-[#d4a853] shadow-[0_0_20px_rgba(212,168,83,0.3)]"
                            : "bg-transparent text-gray-400 border-[#2a3f5f] hover:text-white hover:border-white"
                            }`}
                    >
                        League / Leaderboard
                    </button>
                    <button
                        onClick={() => setUploadType("mvp")}
                        className={`px-10 py-4 min-w-[240px] text-lg rounded-xl font-bold transition-all transform hover:scale-105 border-2 ${uploadType === "mvp"
                            ? "bg-[#d4a853] text-black border-[#d4a853] shadow-[0_0_20px_rgba(212,168,83,0.3)]"
                            : "bg-transparent text-gray-400 border-[#2a3f5f] hover:text-white hover:border-white"
                            }`}
                    >
                        MVP
                    </button>
                    <Link href="/dashboard/tournament" className="flex items-center justify-center px-10 py-4 min-w-[240px] text-lg rounded-xl font-bold transition-all border-2 border-[#2a3f5f] text-gray-400 hover:text-white hover:border-white">
                        Tournament
                    </Link>
                    <Link href="/dashboard/players" className="flex items-center justify-center px-10 py-4 min-w-[240px] text-lg rounded-xl font-bold transition-all border-2 border-[#2a3f5f] text-gray-400 hover:text-white hover:border-white">
                        Daftar Player
                    </Link>
                    <Link href="/dashboard/players/new" className="flex items-center justify-center px-10 py-4 min-w-[240px] text-lg rounded-xl font-bold transition-all border-2 border-[#2a3f5f] text-gray-400 hover:text-white hover:border-white">
                        Tambah Player
                    </Link>
                </div>

                {/* LEADERBOARD UPLOAD */}
                {uploadType === "leaderboard" && (
                    <>
                        <div
                            className="bg-[#162036] p-6! rounded-xl border border-[#2a3f5f]"
                            style={{ marginBottom: "48px" }}
                        >
                            <h2 className="text-xl font-semibold mb-4!">
                                Upload Leaderboard Excel
                            </h2>
                            <div className="flex items-center gap-4">
                                <label
                                    className={`flex flex-col items-center justify-center w-full h-32 border-2 border-dashed rounded-lg cursor-pointer transition-all duration-300 ${isDragging
                                        ? "border-[#d4a853] bg-[#d4a853]/10"
                                        : "border-[#2a3f5f] hover:bg-[#1a2744]"
                                        }`}
                                    onDragOver={onDragOver}
                                    onDragLeave={onDragLeave}
                                    onDrop={onDrop}
                                >
                                    <div className="flex flex-col items-center justify-center pt-5 pb-6">
                                        <svg className={`w-10 h-10 mb-4 transition-colors ${isDragging ? "text-[#d4a853]" : "text-gray-400"}`} aria-hidden="true" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 20 16">
                                            <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 13h3a3 3 0 0 0 0-6h-.025A5.56 5.56 0 0 0 16 6.5 5.5 5.5 0 0 0 5.207 5.021C5.137 5.017 5.071 5 5 5a4 4 0 0 0 0 8h2.167M10 15V6m0 0L8 8m2-2 2 2" />
                                        </svg>
                                        <p className={`text-sm mb-2 ${isDragging ? "text-[#d4a853]" : "text-gray-400"}`}>
                                            <span className="font-semibold">Click to upload</span> or drag and drop
                                        </p>
                                        <p className="text-xs text-gray-500">.XLSX or .CSV files</p>
                                    </div>
                                    <input type="file" className="hidden" accept=".xlsx, .csv" disabled={isSyncing} onChange={handleFileUpload} />
                                </label>
                            </div>
                            {fileName && <p className="mt-2 text-sm text-green-400">Selected: {fileName}</p>}
                        </div>

                        {/* Leaderboard Preview */}
                        {parsedData.length > 0 && (
                            <div className="bg-[#162036] p-6 rounded-xl border border-[#2a3f5f]">
                                <div className="flex justify-between items-center" style={{ marginBottom: "40px" }}>
                                    <h2 className="text-xl font-semibold">Preview Data ({parsedData.length} entries)</h2>
                                    <button
                                        className="bg-green-600 hover:bg-green-700 text-white px-4 py-2 rounded-lg font-bold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                        disabled={isSyncing || !leaderboardReview.ready}
                                        onClick={handleLeaderboardSync}
                                    >
                                        {isSyncing ? "Syncing..." : "Confirm Sync"}
                                    </button>
                                </div>

                                <ImportIdentityReview review={leaderboardReview} disabled={isSyncing} />

                                <div className="overflow-x-auto">
                                    <table className="w-full text-sm text-left text-gray-300">
                                        <thead className="text-xs text-gray-400 uppercase bg-[#1a2744]">
                                            <tr>
                                                <th scope="col" className="px-6 py-4">Rank</th>
                                                <th scope="col" className="px-6 py-4">Display Name</th>
                                                <th scope="col" className="px-6 py-4">Full Name</th>
                                                <th scope="col" className="px-6 py-4">Rating</th>
                                                <th scope="col" className="px-6 py-4">Tier</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {parsedData.map((row, idx) => (
                                                <tr key={idx} className="border-b border-[#2a3f5f] hover:bg-[#1a2744]">
                                                    <td className="px-6 py-5 font-medium text-white">{row.rank}</td>
                                                    <td className="px-6 py-5 text-white">{row.username}</td>
                                                    <td className="px-6 py-5 text-gray-400">{row.fullName}</td>
                                                    <td className="px-6 py-5 font-bold text-white">{row.rating}</td>
                                                    <td className="px-6 py-5">{row.tier}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        )}
                    </>
                )}

                {/* MVP UPLOAD */}
                {uploadType === "mvp" && (
                    <>
                        <div
                            className="bg-[#162036] p-6! rounded-xl border border-[#2a3f5f]"
                            style={{ marginBottom: "48px" }}
                        >
                            <h2 className="text-xl font-semibold mb-4!">
                                Upload MVP Excel
                            </h2>

                            {/* Date Selectors */}
                            <div className="flex gap-4 mb-4!">
                                <div>
                                    <label className="block text-sm text-gray-400 mb-1">Month</label>
                                    <select
                                        value={selectedMonth}
                                        onChange={(e) => setSelectedMonth(Number(e.target.value))}
                                        className="bg-[#0f1829] text-white px-4 py-2 rounded-lg border border-[#2a3f5f] focus:border-[#d4a853] outline-none"
                                    >
                                        {["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"].map((m, i) => (
                                            <option key={m} value={i + 1}>{m}</option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-sm text-gray-400 mb-1">Year</label>
                                    <select
                                        value={selectedYear}
                                        onChange={(e) => setSelectedYear(Number(e.target.value))}
                                        className="bg-[#0f1829] text-white px-4 py-2 rounded-lg border border-[#2a3f5f] focus:border-[#d4a853] outline-none"
                                    >
                                        {[2024, 2025, 2026, 2027].map((y) => (
                                            <option key={y} value={y}>{y}</option>
                                        ))}
                                    </select>
                                </div>
                            </div>

                            <div className="flex items-center gap-4">
                                <label
                                    className={`flex flex-col items-center justify-center w-full h-32 border-2 border-dashed rounded-lg cursor-pointer transition-all duration-300 ${isMVPDragging
                                        ? "border-[#d4a853] bg-[#d4a853]/10"
                                        : "border-[#2a3f5f] hover:bg-[#1a2744]"
                                        }`}
                                    onDragOver={onMVPDragOver}
                                    onDragLeave={onMVPDragLeave}
                                    onDrop={onMVPDrop}
                                >
                                    <div className="flex flex-col items-center justify-center pt-5 pb-6">
                                        <svg className={`w-10 h-10 mb-4 transition-colors ${isMVPDragging ? "text-[#d4a853]" : "text-gray-400"}`} aria-hidden="true" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 20 16">
                                            <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 13h3a3 3 0 0 0 0-6h-.025A5.56 5.56 0 0 0 16 6.5 5.5 5.5 0 0 0 5.207 5.021C5.137 5.017 5.071 5 5 5a4 4 0 0 0 0 8h2.167M10 15V6m0 0L8 8m2-2 2 2" />
                                        </svg>
                                        <p className={`text-sm mb-2 ${isMVPDragging ? "text-[#d4a853]" : "text-gray-400"}`}>
                                            <span className="font-semibold">Click to upload</span> or drag and drop
                                        </p>
                                        <p className="text-xs text-gray-500">.XLSX or .CSV files (Structure: No, Name, Rating Gain, Event, Division)</p>
                                    </div>
                                    <input type="file" className="hidden" accept=".xlsx, .csv" disabled={isSyncing} onChange={handleMVPFileUpload} />
                                </label>
                            </div>
                            {mvpFileName && <p className="mt-2 text-sm text-green-400">Selected: {mvpFileName}</p>}
                        </div>

                        {/* MVP Preview */}
                        {mvpPreviewData.length > 0 && (
                            <div className="bg-[#162036] p-6 rounded-xl border border-[#2a3f5f]">
                                <div className="flex justify-between items-center" style={{ marginBottom: "40px" }}>
                                    <h2 className="text-xl font-semibold">
                                        Preview MVP Data for {["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][selectedMonth - 1]} {selectedYear}
                                    </h2>
                                    <button
                                        className="bg-green-600 hover:bg-green-700 text-white px-4 py-2 rounded-lg font-bold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                        disabled={isSyncing || !mvpReview.ready}
                                        onClick={handleMVPSync}
                                    >
                                        {isSyncing ? "Syncing..." : "Confirm Sync"}
                                    </button>
                                </div>

                                <ImportIdentityReview review={mvpReview} disabled={isSyncing} />

                                <div className="overflow-x-auto">
                                    <table className="w-full text-sm text-left text-gray-300">
                                        <thead className="text-xs text-gray-400 uppercase bg-[#1a2744]">
                                            <tr>
                                                <th scope="col" className="px-6 py-4">Rank</th>
                                                <th scope="col" className="px-6 py-4">Name</th>
                                                <th scope="col" className="px-6 py-4">Rating Gain</th>
                                                <th scope="col" className="px-6 py-4">Events</th>
                                                <th scope="col" className="px-6 py-4">Division</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {mvpPreviewData.map((row, idx) => (
                                                <tr key={idx} className="border-b border-[#2a3f5f] hover:bg-[#1a2744]">
                                                    <td className="px-6 py-5 font-medium text-white">{row.rank}</td>
                                                    <td className="px-6 py-5 text-white">
                                                        {row.name}
                                                        {row.alternateName && (
                                                            <span className="text-gray-400 text-xs ml-2">({row.alternateName})</span>
                                                        )}
                                                    </td>
                                                    <td className="px-6 py-5 font-bold text-green-400">+{row.ratingGain}</td>
                                                    <td className="px-6 py-5">{row.eventsCount}</td>
                                                    <td className="px-6 py-5">
                                                        <span
                                                            className="px-2 py-1 rounded text-xs font-semibold"
                                                            style={{ backgroundColor: getDivisionColor(row.division) + "20", color: getDivisionColor(row.division) }}
                                                        >
                                                            {row.division}
                                                        </span>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        )}
                    </>
                )}

            </div>
        </div>
    );
}
