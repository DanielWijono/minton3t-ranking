"use client";

import { useState, useEffect } from "react";
import * as XLSX from "xlsx";
import { supabase } from "@/lib/supabaseClient";
import { fetchMvpFeed, importRankings } from "@/lib/mintonApi";
import { parseMvpRows, type MvpUploadRow } from "@/lib/rankingImport";
import { useIdentityReview } from "@/lib/useIdentityReview";
import ImportIdentityReview from "@/app/components/ImportIdentityReview";
import AdminAccess from "@/app/components/AdminAccess";

interface MVPEntry {
    rank: number;
    name: string;
    alternateName?: string;
    ratingGain: number;
    eventsCount: number;
    division: string;
}

interface MVPPeriod {
    id: string;
    name: string;
    month: number;
    year: number;
}

interface Division {
    id: string;
    name: string;
    color: string;
}

export default function MVPPage() {
    const [periods, setPeriods] = useState<MVPPeriod[]>([]);
    const [selectedPeriod, setSelectedPeriod] = useState<string>("");
    const [mvpData, setMvpData] = useState<MVPEntry[]>([]);
    const [divisions, setDivisions] = useState<Division[]>([]);
    const [feedError, setFeedError] = useState("");
    const [loading, setLoading] = useState(true);
    const [feedRevision, setFeedRevision] = useState(0);

    // Fetch divisions
    useEffect(() => {
        const fetchDivisions = async () => {
            const { data } = await supabase.from("divisions").select("*");
            if (data) setDivisions(data);
        };
        fetchDivisions();
    }, []);

    // Fetch MVP periods
    useEffect(() => {
        const fetchPeriods = async () => {
            const { data } = await supabase
                .from("mvp_periods")
                .select("*")
                .order("year", { ascending: false })
                .order("month", { ascending: false });
            if (data) {
                setPeriods(data);
                if (data.length > 0) {
                    setSelectedPeriod(data[0].id);
                }
            }
            setLoading(false);
        };
        fetchPeriods();
    }, []);

    // Fetch MVP data for selected period
    useEffect(() => {
        if (!selectedPeriod) return;
        let cancelled = false;
        fetchMvpFeed(selectedPeriod).then(data => {
            if (cancelled) return;
            setFeedError("");
            setMvpData(data.map(entry => ({
                rank: entry.rank,
                name: entry.full_name || "",
                alternateName: entry.alternate_name || undefined,
                ratingGain: entry.rating_gain,
                eventsCount: entry.events_count,
                division: entry.division_name || "",
            })));
        }).catch(error => {
            if (cancelled) return;
            setFeedError(error instanceof Error ? error.message : String(error));
            setMvpData([]);
        });
        return () => { cancelled = true; };
    }, [selectedPeriod, feedRevision]);

    const refreshAfterImport = async (periodId: string | null) => {
        const { data: updatedPeriods, error } = await supabase.from("mvp_periods")
            .select("*").order("year", { ascending: false }).order("month", { ascending: false });
        if (updatedPeriods) setPeriods(updatedPeriods);
        if (periodId) {
            if (selectedPeriod === periodId) setFeedRevision(value => value + 1);
            else setSelectedPeriod(periodId);
        }
        if (error) setFeedError("Import completed, but refreshing the periods failed: " + error.message);
    };

    const getDivisionColor = (divisionName: string): string => {
        const division = divisions.find(
            (d) => d.name.toUpperCase() === divisionName.toUpperCase()
        );
        return division?.color || "#6b7280";
    };

    if (loading) {
        return (
            <div className="min-h-screen bg-gradient-to-b from-[#0f1829] to-[#1a2744] flex items-center justify-center">
                <div className="text-white text-xl">Loading...</div>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-gradient-to-b from-[#0f1829] to-[#1a2744]">
            <div className="max-w-6xl mx-auto px-4 py-8">
                {/* Header */}
                <div className="text-center mb-8">
                    <h1 className="text-4xl font-bold text-white mb-2">MVP Rankings</h1>
                    <p className="text-gray-400">Most Valuable Players by Rating Gain</p>
                </div>

                <AdminAccess compact>
                    <MvpUploadPanel onImported={refreshAfterImport} getDivisionColor={getDivisionColor} />
                </AdminAccess>

                {/* Period Selector */}
                {periods.length > 0 && (
                    <div className="mb-6">
                        <label className="block text-sm text-gray-400 mb-2">Select Period</label>
                        <select
                            value={selectedPeriod}
                            onChange={(e) => setSelectedPeriod(e.target.value)}
                            className="bg-[#0f1829] text-white px-4 py-2 rounded-lg border border-[#2a3f5f] focus:border-[#d4a853] outline-none"
                        >
                            {periods.map((period) => (
                                <option key={period.id} value={period.id}>{period.name}</option>
                            ))}
                        </select>
                    </div>
                )}

                {/* MVP Table */}
                {feedError && <p role="alert" className="mb-4 rounded-lg border border-red-500/40 p-3 text-sm text-red-200">Unable to load ranking: {feedError}</p>}
                {mvpData.length > 0 ? (
                    <div className="bg-[#1a2744]/80 backdrop-blur-sm rounded-xl overflow-hidden border border-[#2a3f5f]">
                        <table className="w-full">
                            <thead>
                                <tr className="bg-[#0f1829] text-gray-400 text-sm">
                                    <th className="py-4 px-6 text-left">RANK</th>
                                    <th className="py-4 px-6 text-left">NAME</th>
                                    <th className="py-4 px-6 text-center">RATING GAIN</th>
                                    <th className="py-4 px-6 text-center">EVENTS</th>
                                    <th className="py-4 px-6 text-right">DIVISION</th>
                                </tr>
                            </thead>
                            <tbody>
                                {mvpData.map((entry, index) => (
                                    <tr
                                        key={index}
                                        className={`border-t border-[#2a3f5f]/50 ${index < 3 ? "bg-gradient-to-r from-[#d4a853]/10 to-transparent" : ""}`}
                                    >
                                        <td className="py-4 px-6">
                                            <span className={`font-bold ${index < 3 ? "text-[#d4a853] text-xl" : "text-white"}`}>
                                                {entry.rank}
                                            </span>
                                        </td>
                                        <td className="py-4 px-6">
                                            <div className="text-white font-semibold">{entry.name}</div>
                                            {entry.alternateName && (
                                                <div className="text-gray-400 text-sm">{entry.alternateName}</div>
                                            )}
                                        </td>
                                        <td className="py-4 px-6 text-center">
                                            <span className="text-green-400 font-bold">+{entry.ratingGain}</span>
                                        </td>
                                        <td className="py-4 px-6 text-center text-white">{entry.eventsCount}</td>
                                        <td className="py-4 px-6 text-right">
                                            <span
                                                className="px-3 py-1 rounded-full text-xs font-bold"
                                                style={{
                                                    backgroundColor: getDivisionColor(entry.division) + "30",
                                                    color: getDivisionColor(entry.division),
                                                }}
                                            >
                                                {entry.division}
                                            </span>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                ) : (
                    <div className="bg-[#1a2744]/80 backdrop-blur-sm rounded-xl p-12 text-center border border-[#2a3f5f]">
                        <p className="text-gray-400 text-lg">No MVP data available for this period.</p>
                        <p className="text-gray-500 text-sm mt-2">Upload an Excel file to get started.</p>
                    </div>
                )}
            </div>
        </div>
    );
}

function MvpUploadPanel({ onImported, getDivisionColor }: {
    onImported: (periodId: string | null) => Promise<void>;
    getDivisionColor: (divisionName: string) => string;
}) {
    const [isUploading, setIsUploading] = useState(false);
    const [uploadPreview, setUploadPreview] = useState<MvpUploadRow[]>([]);
    const identityReview = useIdentityReview();
    const [showPreview, setShowPreview] = useState(false);
    const [selectedMonth, setSelectedMonth] = useState<number>(new Date().getMonth() + 1);
    const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear());

    // Parse Excel file
    const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        e.target.value = "";
        identityReview.clear();
        setUploadPreview([]);
        try {
            const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
            const sheet = workbook.Sheets[workbook.SheetNames[0]];
            const rows = parseMvpRows(XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet));
            setUploadPreview(rows);
            setShowPreview(true);
            await identityReview.prepare(rows);
        } catch (error) {
            alert(error instanceof Error ? error.message : String(error));
        }
    };

    const handleImport = async () => {
        if (!identityReview.ready || isUploading) return;
        if (!window.confirm(`Replace MVP rankings for ${selectedMonth}/${selectedYear} with ${identityReview.payload.length} rows?`)) return;
        setIsUploading(true);
        try {
            const result = await importRankings("mvp", identityReview.payload, selectedYear, selectedMonth);
            setShowPreview(false);
            setUploadPreview([]);
            identityReview.clear();
            await onImported(result.period_id);
        } catch (error) {
            console.error("Import error:", error);
            alert("Import failed: " + (error instanceof Error ? error.message : String(error)));
        } finally {
            setIsUploading(false);
        }
    };

    return (
        <>
            {/* Upload Section */}
            <div className="bg-[#1a2744]/80 backdrop-blur-sm rounded-xl p-6 mb-8 border border-[#2a3f5f]">
                <h2 className="text-xl font-semibold text-white mb-4">Upload MVP Data</h2>
                <div className="flex flex-wrap gap-4 items-end">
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
                    <div>
                        <label className="block text-sm text-gray-400 mb-1">Excel/CSV File</label>
                        <input
                            type="file"
                            accept=".xlsx,.xls,.csv"
                            onChange={handleFileUpload}
                            disabled={isUploading}
                            className="bg-[#0f1829] text-white px-4 py-2 rounded-lg border border-[#2a3f5f] file:mr-4 file:py-1 file:px-4 file:rounded-lg file:border-0 file:bg-[#d4a853] file:text-black file:font-semibold file:cursor-pointer"
                        />
                    </div>
                </div>
            </div>

            {/* Upload Preview Modal */}
            {showPreview && (
                <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
                    <div className="bg-[#1a2744] rounded-xl p-6 max-w-4xl w-full max-h-[80vh] overflow-auto border border-[#2a3f5f]">
                        <h3 className="text-xl font-semibold text-white mb-4">
                            Preview Import - {["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][selectedMonth - 1]} {selectedYear}
                        </h3>
                        <ImportIdentityReview review={identityReview} disabled={isUploading} />
                        <div className="overflow-x-auto mb-4">
                            <table className="w-full text-sm">
                                <thead>
                                    <tr className="text-gray-400 border-b border-[#2a3f5f]">
                                        <th className="py-2 text-left">Rank</th>
                                        <th className="py-2 text-left">Name</th>
                                        <th className="py-2 text-left">Rating Gain</th>
                                        <th className="py-2 text-left">Events</th>
                                        <th className="py-2 text-left">Division</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {uploadPreview.slice(0, 20).map((entry, i) => (
                                        <tr key={i} className="text-white border-b border-[#2a3f5f]/50">
                                            <td className="py-2">{entry.rank}</td>
                                            <td className="py-2">
                                                {entry.name}
                                                {entry.alternateName && (
                                                    <span className="text-gray-400 text-xs ml-2">({entry.alternateName})</span>
                                                )}
                                            </td>
                                            <td className="py-2 text-green-400">+{entry.ratingGain}</td>
                                            <td className="py-2">{entry.eventsCount}</td>
                                            <td className="py-2">
                                                <span
                                                    className="px-2 py-1 rounded text-xs font-semibold"
                                                    style={{ backgroundColor: getDivisionColor(entry.division) + "20", color: getDivisionColor(entry.division) }}
                                                >
                                                    {entry.division}
                                                </span>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                            {uploadPreview.length > 20 && (
                                <p className="text-gray-400 text-sm mt-2">...and {uploadPreview.length - 20} more entries</p>
                            )}
                        </div>
                        <div className="flex gap-4 justify-end">
                            <button
                                disabled={isUploading}
                                onClick={() => { setShowPreview(false); setUploadPreview([]); identityReview.clear(); }}
                                className="px-6 py-2 rounded-lg border border-[#2a3f5f] text-gray-400 hover:text-white transition-colors"
                            >
                                Cancel
                            </button>
                            <button
                                onClick={handleImport}
                                disabled={isUploading || !identityReview.ready}
                                className="px-6 py-2 rounded-lg bg-[#d4a853] text-black font-semibold hover:bg-[#c49843] transition-colors disabled:opacity-50"
                            >
                                {isUploading ? "Importing..." : "Import Data"}
                            </button>
                        </div>
                    </div>
                </div>
            )}

        </>
    );
}
