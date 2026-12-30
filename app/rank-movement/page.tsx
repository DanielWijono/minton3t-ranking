"use client";

import { useState, useEffect } from "react";
import { supabase } from "@/lib/supabaseClient";
import { fetchMvpFeed } from "@/lib/mintonApi";
import { PublicPage } from "@/app/components/PageVisibility";

// Removed dummy data - will show loading state instead

const getTierColor = (tier: string) => {
    switch (tier) {
        case "PLATINUM PHOENIX":
            return "#e5e4e2"; // Platinum
        case "GOLDEN FALCON":
            return "#ffd700"; // Gold
        case "SILVER HAWK":
            return "#c0c0c0"; // Silver
        case "BRONZE MERLIN":
            return "#cd7f32"; // Bronze
        case "EMERALD DOVE":
            return "#50c878"; // Emerald
        default:
            return "#ffffff";
    }
};

// Format rating gain with + prefix for positive values
const formatRatingGain = (rating: number) => {
    if (rating > 0) return `+${rating}`;
    return rating.toString();
};

// Generate a unique gradient for avatar based on initials
const getAvatarGradient = (initials: string) => {
    const gradients = [
        "linear-gradient(135deg, #667eea 0%, #764ba2 100%)",
        "linear-gradient(135deg, #f093fb 0%, #f5576c 100%)",
        "linear-gradient(135deg, #4facfe 0%, #00f2fe 100%)",
        "linear-gradient(135deg, #43e97b 0%, #38f9d7 100%)",
        "linear-gradient(135deg, #fa709a 0%, #fee140 100%)",
        "linear-gradient(135deg, #a8edea 0%, #fed6e3 100%)",
        "linear-gradient(135deg, #ff9a9e 0%, #fecfef 100%)",
    ];
    const index = initials.charCodeAt(0) % gradients.length;
    return gradients[index];
};

export default function RankMovement() {
    return <PublicPage setting="rank_movement_visible"><RankMovementLeaderboard /></PublicPage>;
}

function RankMovementLeaderboard() {
    const [topThreePlayers, setTopThree] = useState<any[]>([]);
    const [leaderboardData, setLeaderboardData] = useState<any[]>([]);
    const [isSearchActive, setIsSearchActive] = useState(false);
    const [searchQuery, setSearchQuery] = useState("");
    const [isLoading, setIsLoading] = useState(true);
    const [loadError, setLoadError] = useState("");
    const [periodTitle, setPeriodTitle] = useState("");

    const filteredLeaderboard = leaderboardData.filter((player) =>
        (player.name && player.name.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (player.tier && player.tier.toLowerCase().includes(searchQuery.toLowerCase()))
    );

    useEffect(() => {
        const fetchData = async () => {
            try {
                const currentDate = new Date();
                let targetYear = currentDate.getFullYear();
                let targetMonth = currentDate.getMonth(); // 0 is Jan, so currentMonth (0-indexed) happens to be the 1-based previous month
                
                if (targetMonth === 0) {
                    targetMonth = 12;
                    targetYear -= 1;
                }

                // Try to fetch the target period (1 month before current)
                const { data: targetPeriod, error: periodError } = await supabase
                    .from('mvp_periods')
                    .select('id, name, month, year')
                    .eq('year', targetYear)
                    .eq('month', targetMonth)
                    .maybeSingle();
                if (periodError) throw new Error(periodError.message);
                let latestPeriod = targetPeriod;

                // If not found, fallback to the latest existing period
                if (!latestPeriod) {
                    const { data: fallbackPeriods, error: fallbackError } = await supabase
                        .from('mvp_periods')
                        .select('id, name, month, year')
                        .order('year', { ascending: false })
                        .order('month', { ascending: false })
                        .limit(1);
                    if (fallbackError) throw new Error(fallbackError.message);

                    if (fallbackPeriods && fallbackPeriods.length > 0) {
                        latestPeriod = fallbackPeriods[0];
                    }
                }

                if (!latestPeriod) {
                    console.log("No MVP periods found");
                    setPeriodTitle("TIDAK ADA DATA");
                    setIsLoading(false);
                    return;
                }

                const indonesianMonths = [
                    "JANUARI", "FEBRUARI", "MARET", "APRIL", "MEI", "JUNI", 
                    "JULI", "AGUSTUS", "SEPTEMBER", "OKTOBER", "NOVEMBER", "DESEMBER"
                ];
                setPeriodTitle(`${indonesianMonths[latestPeriod.month - 1]} ${latestPeriod.year}`);

                // Use canonical UUIDs and names while retaining every original MVP entry.
                const data = await fetchMvpFeed(latestPeriod.id);
                const namedEntries = data.filter(item => item.full_name?.trim() || item.alternate_name?.trim());
                namedEntries.sort((a, b) => b.rating_gain - a.rating_gain || a.rank - b.rank);

                if (namedEntries.length > 0) {
                    // Transform data
                    const parsed = namedEntries.map((item, idx) => {
                        const name = item.full_name?.trim() || item.alternate_name?.trim() || "";
                        return {
                            rank: (idx + 1) as number | string,
                            name,
                            fullName: name,
                            initials: item.initials || name.split(/\s+/).map(part => part[0]).join("").slice(0, 2).toUpperCase() || "XX",
                            tier: item.division_name || "SILVER HAWK",
                            rating: item.rating_gain,
                            ratingChange: 0,
                            eventsCount: item.events_count
                        };
                    });

                    // Assign rank labels
                    parsed.forEach((p: any, idx: number) => {
                        if (idx === 0) p.rank = "1st";
                        else if (idx === 1) p.rank = "2nd";
                        else if (idx === 2) p.rank = "3rd";
                        else p.rank = idx + 1;
                    });

                    if (parsed.length >= 3) {
                        const top3 = [
                            { ...parsed[1], position: "2nd" },
                            { ...parsed[0], position: "1st" },
                            { ...parsed[2], position: "3rd" },
                        ];
                        setTopThree(top3);
                        setLeaderboardData(parsed.slice(3));
                    } else {
                        setLeaderboardData(parsed);
                    }
                }
            } catch (e) {
                console.error("Failed to fetch leaderboard data", e);
                setLoadError(e instanceof Error ? e.message : String(e));
            } finally {
                setIsLoading(false);
            }
        };

        fetchData();
    }, []);

    // Loading state UI
    if (isLoading) {
        return (
            <div
                className="min-h-screen w-full flex items-center justify-center"
                style={{
                    background: "linear-gradient(180deg, #0c1929 0%, #132238 40%, #0c1929 100%)",
                }}
            >
                <div className="flex flex-col items-center gap-4">
                    <div className="w-12 h-12 border-4 border-[#d4a853] border-t-transparent rounded-full animate-spin"></div>
                    <p className="text-white text-lg font-medium">Loading...</p>
                </div>
            </div>
        );
    }

    if (loadError) {
        return <div className="min-h-screen bg-[#0c1929] p-8 text-white text-center" role="alert">
            Unable to load rank movement. {loadError}
        </div>;
    }

    return (
        <div
            className="min-h-screen w-full"
            style={{
                background: "linear-gradient(180deg, #0c1929 0%, #132238 40%, #0c1929 100%)",
                minWidth: "100%",
                display: "flex",
                justifyContent: "center"
            }}
        >
            {/* Background city overlay effect */}
            <div
                className="fixed inset-0 opacity-25 pointer-events-none"
                style={{
                    background: "radial-gradient(ellipse at 50% 15%, rgba(40,70,100,0.5) 0%, transparent 55%)",
                }}
            />

            <div className="relative w-full max-w-[560px] mx-auto px-6" style={{ paddingTop: "140px", paddingBottom: "40px" }}>
                {/* Header Title */}
                <header className="text-center">
                    <h1
                        className="text-[22px] font-extrabold tracking-[0.2em] text-white uppercase"
                        style={{ fontFamily: "Inter, sans-serif", marginBottom: "30px" }}
                    >
                        RANK MOVEMENT
                        <br />
                        <span className="text-[22px] text-[#d4a853]">{periodTitle || "MEMUAT..."}</span>
                    </h1>
                </header>

                {/* Podium Section - Top 3 */}
                {topThreePlayers.length === 3 && <section className="relative" style={{ marginBottom: "30px" }}>
                    <div className="flex items-end justify-center gap-1 sm:gap-4 scale-90 sm:scale-100 origin-bottom">
                        {/* 2nd Place - Left */}
                        <div className="flex flex-col items-center w-[100px] sm:w-[130px]">
                            <span className="text-[#8a9bb3] text-[11px] sm:text-[13px] font-semibold mb-2 sm:mb-3 w-full text-center">2nd</span>
                            <div
                                className="relative mb-3 rounded-full flex items-center justify-center"
                                style={{
                                    width: "72px",
                                    height: "72px",
                                    border: "3px solid #6b7c93",
                                    background: getAvatarGradient(topThreePlayers[0].initials),
                                }}
                            >
                                <span className="text-white text-xl font-bold">{topThreePlayers[0].initials}</span>
                            </div>
                            <p className="text-white text-[13px] font-semibold text-center w-full leading-tight px-1 h-[32px] flex items-center justify-center">
                                {topThreePlayers[0].name}
                            </p>
                            <p className="text-white text-[16px] font-bold my-1">
                                {formatRatingGain(topThreePlayers[0].rating)}
                            </p>
                            <div className="text-center leading-tight">
                                <p className="text-[9px] font-bold tracking-wide" style={{ color: getTierColor(topThreePlayers[0].tier) }}>
                                    {topThreePlayers[0].tier?.split(' ')[0] || 'PLATINUM'}
                                </p>
                                <p className="text-[9px] font-bold tracking-wide" style={{ color: getTierColor(topThreePlayers[0].tier) }}>
                                    {topThreePlayers[0].tier?.split(' ')[1] || 'PHOENIX'}
                                </p>
                            </div>
                        </div>

                        {/* 1st Place - Center (elevated) */}
                        <div className="flex flex-col items-center relative w-[140px]" style={{ marginTop: "-10px" }}>
                            <span className="text-[#d4a853] text-[13px] font-semibold mb-3 w-full text-center">1st</span>
                            <div
                                className="relative mb-3 rounded-full flex items-center justify-center"
                                style={{
                                    width: "88px",
                                    height: "88px",
                                    border: "4px solid #d4a853",
                                    boxShadow: "0 0 24px rgba(212,168,83,0.35)",
                                    background: getAvatarGradient(topThreePlayers[1].initials),
                                }}
                            >
                                <span className="text-white text-2xl font-bold">{topThreePlayers[1].initials}</span>
                            </div>
                            <p className="text-white text-[15px] font-bold text-center w-full leading-tight px-1 h-[36px] flex items-center justify-center">
                                {topThreePlayers[1].name}
                            </p>
                            <p className="text-white text-[18px] font-bold my-1">
                                {formatRatingGain(topThreePlayers[1].rating)}
                            </p>
                            <div className="text-center leading-tight">
                                <p className="text-[9px] font-bold tracking-wide" style={{ color: getTierColor(topThreePlayers[1].tier) }}>
                                    {topThreePlayers[1].tier?.split(' ')[0] || 'PLATINUM'}
                                </p>
                                <p className="text-[9px] font-bold tracking-wide" style={{ color: getTierColor(topThreePlayers[1].tier) }}>
                                    {topThreePlayers[1].tier?.split(' ')[1] || 'PHOENIX'}
                                </p>
                            </div>
                        </div>

                        {/* 3rd Place - Right */}
                        <div className="flex flex-col items-center w-[100px] sm:w-[130px]">
                            <span className="text-[#cd7f32] text-[11px] sm:text-[13px] font-semibold mb-3 w-full text-center">3rd</span>
                            <div
                                className="relative mb-3 rounded-full flex items-center justify-center"
                                style={{
                                    width: "72px",
                                    height: "72px",
                                    border: "3px solid #cd7f32",
                                    background: getAvatarGradient(topThreePlayers[2].initials),
                                }}
                            >
                                <span className="text-white text-xl font-bold">{topThreePlayers[2].initials}</span>
                            </div>
                            <p className="text-white text-[13px] font-semibold text-center w-full leading-tight px-1 h-[32px] flex items-center justify-center">
                                {topThreePlayers[2].name}
                            </p>
                            <p className="text-white text-[16px] font-bold my-1">
                                {formatRatingGain(topThreePlayers[2].rating)}
                            </p>
                            <div className="text-center leading-tight">
                                <p className="text-[9px] font-bold tracking-wide" style={{ color: getTierColor(topThreePlayers[2].tier) }}>
                                    {topThreePlayers[2].tier?.split(' ')[0] || 'PLATINUM'}
                                </p>
                                <p className="text-[9px] font-bold tracking-wide" style={{ color: getTierColor(topThreePlayers[2].tier) }}>
                                    {topThreePlayers[2].tier?.split(' ')[1] || 'PHOENIX'}
                                </p>
                            </div>
                        </div>
                    </div>
                </section>}

                {/* Table Section */}
                <section
                    className="overflow-hidden"
                    style={{
                        background: "#162036",
                        borderRadius: "16px",
                        border: "1px solid #2a3f5f",
                        boxShadow: "0 4px 24px rgba(0,0,0,0.3)",
                    }}
                >
                    {/* Table Header */}
                    <div
                        className="sticky top-0 z-10"
                        style={{
                            background: "#1a2744",
                            borderBottom: "2px solid #d4a853",
                        }}
                    >
                        <div
                            className="grid items-center"
                            style={{
                                gridTemplateColumns: "50px 1fr 100px",
                                padding: "20px 16px"
                            }}
                        >
                            <span className="text-white text-[13px] font-bold">RANK</span>
                            <div className="flex items-center gap-2">
                                {isSearchActive ? (
                                    <input
                                        autoFocus
                                        type="text"
                                        className="bg-transparent border-b border-white text-white text-[13px] outline-none w-full placeholder-gray-400"
                                        placeholder="Search..."
                                        value={searchQuery}
                                        onChange={(e) => setSearchQuery(e.target.value)}
                                        onBlur={() => {
                                            if (!searchQuery) setIsSearchActive(false);
                                        }}
                                    />
                                ) : (
                                    <>
                                        <svg
                                            onClick={() => setIsSearchActive(true)}
                                            className="w-4 h-4 text-white opacity-80 cursor-pointer hover:opacity-100 transition-opacity"
                                            fill="none"
                                            stroke="currentColor"
                                            viewBox="0 0 24 24"
                                        >
                                            <path
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                                strokeWidth={2}
                                                d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                                            />
                                        </svg>
                                        <span
                                            onClick={() => setIsSearchActive(true)}
                                            className="text-white text-[13px] font-bold cursor-pointer hover:text-gray-300 transition-colors"
                                        >
                                            NAME / TIER
                                        </span>
                                    </>
                                )}
                            </div>
                            <span className="text-white text-[13px] font-bold text-right">RATING GAIN</span>
                        </div>
                    </div>

                    {/* Table Body */}
                    <div>
                        {topThreePlayers.length === 0 && leaderboardData.length === 0 && (
                            <p role="status" className="p-5 text-center text-sm text-gray-300">No rank movement entries yet.</p>
                        )}
                        {filteredLeaderboard.map((player, index) => (
                            <div
                                key={`${player.rank}-${index}`}
                                className="grid items-center transition-colors duration-150 hover:brightness-110"
                                style={{
                                    gridTemplateColumns: "50px 1fr 100px",
                                    padding: "20px 16px",
                                    background: index % 2 === 0 ? "#1a2744" : "#162036",
                                    borderBottom: index < filteredLeaderboard.length - 1 ? "1px solid rgba(42,63,95,0.5)" : "none",
                                }}
                            >
                                {/* Rank */}
                                <div className="flex items-center justify-center">
                                    <span className="text-white text-[15px] font-semibold">
                                        {player.rank}
                                    </span>
                                </div>

                                {/* Name & Tier with Avatar */}
                                <div className="flex items-center gap-3">
                                    {/* Avatar with initials */}
                                    <div
                                        className="flex-shrink-0 rounded-full flex items-center justify-center"
                                        style={{
                                            width: "40px",
                                            height: "40px",
                                            border: "2px solid #3a4f6f",
                                            background: getAvatarGradient(player.initials),
                                        }}
                                    >
                                        <span className="text-white text-xs font-bold">{player.initials}</span>
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-white text-[13px] font-medium leading-tight whitespace-pre-line">
                                            {player.name}
                                        </p>
                                        <p
                                            className="text-[11px] font-bold tracking-wide"
                                            style={{ color: getTierColor(player.tier) }}
                                        >
                                            {player.tier}
                                        </p>
                                    </div>
                                </div>

                                {/* Rating */}
                                <div className="text-right">
                                    <span className="text-white text-[20px] font-bold">
                                        {formatRatingGain(player.rating)}
                                    </span>
                                </div>
                            </div>
                        ))}
                    </div>
                </section>

                {/* Footer spacing */}
                <div className="h-12"></div>
            </div>
        </div>
    );
}

