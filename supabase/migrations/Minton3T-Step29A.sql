-- Step 29A. Public read API. Run after Step 28. All columns are already public
-- player/ranking fields; registered_id, registered_name, gender, birthday stay private.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE VIEW public.minton_player_directory WITH (security_barrier=true) AS
SELECT p.id,p.username,p.full_name,p.alternate_name,p.initials,p.division_id
FROM minton_sync.canonical_player_directory p;

CREATE OR REPLACE VIEW public.minton_leaderboard_feed WITH (security_barrier=true) AS
SELECT l.player_id AS original_player_id,p.id AS player_id,
 l.rating,l.tier,l.rank,p.username,p.full_name,p.initials,p.alternate_name
FROM public.leaderboard_stats l
JOIN minton_sync.canonical_player_lookup k ON k.original_player_id=l.player_id
JOIN public.minton_player_directory p ON p.id=k.canonical_player_id;

CREATE OR REPLACE VIEW public.minton_mvp_feed WITH (security_barrier=true) AS
SELECT m.id,m.period_id,m.rank,m.rating_gain,m.events_count,
 m.canonical_player_id AS player_id,p.full_name,p.alternate_name,p.initials,
 d.name AS division_name,d.color AS division_color
FROM minton_sync.canonical_mvp_entries m
JOIN public.minton_player_directory p ON p.id=m.canonical_player_id
JOIN public.players original ON original.id=m.original_player_id
LEFT JOIN public.divisions d ON d.id=coalesce(original.division_id,p.division_id);

REVOKE ALL ON public.minton_player_directory,public.minton_leaderboard_feed,
 public.minton_mvp_feed FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.minton_player_directory,public.minton_leaderboard_feed,
 public.minton_mvp_feed TO anon,authenticated;

DO $verify$
BEGIN
 IF (SELECT count(*) FROM public.minton_player_directory) <>
    (SELECT count(*) FROM minton_sync.canonical_player_directory)
 OR (SELECT count(*) FROM public.minton_leaderboard_feed) <>
    (SELECT count(*) FROM public.leaderboard_stats)
 OR (SELECT count(*) FROM public.minton_mvp_feed) <>
    (SELECT count(*) FROM public.mvp_entries)
 OR EXISTS (SELECT player_id FROM public.minton_leaderboard_feed
            GROUP BY player_id HAVING count(*)>1)
 THEN RAISE EXCEPTION 'Canonical feed has missing or duplicate rows.'; END IF;
END;
$verify$;
NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT
 (SELECT count(*) FROM public.minton_player_directory) AS directory_players,
 (SELECT count(*) FROM public.minton_leaderboard_feed) AS leaderboard_records,
 (SELECT count(*) FROM public.minton_mvp_feed) AS mvp_records;
-- END 29A
