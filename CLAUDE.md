# Minton3T Ranking

Badminton player leaderboard and ranking system for the Minton3T community.

## Tech Stack

- **Framework**: Next.js 16 + React 19 (TypeScript)
- **Styling**: Tailwind CSS 4 + custom CSS variables
- **Database**: Supabase (PostgreSQL)
- **File Parsing**: XLSX library (browser-side Excel/CSV parsing)
- **Deployment**: Netlify

## Project Structure

```
app/
  page.tsx              # Main leaderboard
  layout.tsx            # Root layout + navbar
  globals.css           # Global styles + CSS variables
  rank-movement/        # MVP rating gains (previous month)
  mvp/                  # MVP rankings + Excel upload
  dashboard/            # Admin: leaderboard + MVP data upload
  components/
    Navbar.tsx
lib/
  supabaseClient.ts     # Supabase client init
```

## Database Schema

| Table | Key Columns |
|---|---|
| `players` | id, username, full_name, initials, alternate_name, division_id |
| `leaderboard_stats` | player_id, rating, tier, rank |
| `mvp_entries` | period_id, player_id, rank, rating_gain, events_count |
| `mvp_periods` | id, name, month, year |
| `divisions` | id, name, color |

## Features

1. **Leaderboard** — Top 3 podium + full table, search by name/tier, color-coded tiers
2. **Rank Movement** — MVP rating gains for previous month (fallback: latest period)
3. **MVP Rankings** — Monthly MVP data, period filter
4. **Admin Dashboard** — Dual-mode: leaderboard + MVP Excel upload, preview before sync

## Tier System

Platinum Phoenix → Golden Falcon → Silver Hawk → Bronze Merlin → Emerald Dove

## Data Import Logic

**Leaderboard sync**: Delete all stats → upsert players → insert new stats

**MVP sync**: Find/create period → find/create players → insert MVP entries

**Name parsing**: Split on `/` for alternate names (e.g., `"HerKu (rovo) / HERRY KUHUELA"`)
- Left side → `alternate_name` (display priority)
- Right side → `full_name`
- `initials`: first letters of names, uppercased
- `username`: lowercased full_name, spaces → underscores

## Display Rules

- Player display: `alternate_name` if present, else `full_name`
- Rank movement: fetches previous calendar month, falls back to latest available period
- Indonesian month names used in period display

## Environment Variables

```
NEXT_PUBLIC_SUPABASE_URL=...
NEXT_PUBLIC_SUPABASE_ANON_KEY=...
```

## Architecture Notes

- All pages are `"use client"` components — direct Supabase queries from frontend
- No global state management (useState/useEffect only)
- Excel files parsed in browser before any DB write
- Navy/dark theme with gold accent `#d4a853`
