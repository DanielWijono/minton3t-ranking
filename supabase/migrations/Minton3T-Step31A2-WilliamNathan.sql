-- Step 31A.2: short, atomically verified exact-name resolver patch.
-- Run the DO block as one statement. No data changes; CREATE OR REPLACE preserves ACLs.
DO $fix$
DECLARE
 d text := pg_get_functiondef('public.minton_resolve_players(jsonb)'::regprocedure);
 o text := $old$nullif(value->>'selected_player_id','') AS chosen$old$;
 n text := $new$coalesce(nullif(value->>'selected_player_id',''), CASE
 WHEN minton_sync.normalize_player_name(value->>'raw_name')='william nathan'
 AND NOT EXISTS (SELECT 1 FROM jsonb_each_text(value) e
  WHERE e.key IN ('username','full_name','alternate_name')
  AND minton_sync.normalize_player_name(e.value)<>'william nathan')
 AND EXISTS (SELECT 1 FROM minton_sync.canonical_player_directory p
  WHERE p.id='311887c4-ff4f-45f8-9e66-afa0060aa97d'::uuid
  AND minton_sync.normalize_player_name(p.full_name)='william nathan')
 THEN '311887c4-ff4f-45f8-9e66-afa0060aa97d' END) AS chosen$new$;
 r jsonb;
BEGIN
 IF length(d)-length(replace(d,o,''))<>length(o) THEN
  RAISE EXCEPTION 'Resolver source differs; patch cancelled';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM public.leaderboard_stats
  WHERE player_id='311887c4-ff4f-45f8-9e66-afa0060aa97d'::uuid AND rating IS NOT NULL) THEN
  RAISE EXCEPTION 'Expected rated player not found';
 END IF;
 EXECUTE replace(d,o,n);
 r:=public.minton_resolve_players('[{"raw_name":"William Nathan","username":"William Nathan","full_name":"William Nathan"},{"raw_name":"Will (ym)"}]'::jsonb);
 IF r->0->>'status' IS DISTINCT FROM 'matched'
 OR r->0->>'player_id' IS DISTINCT FROM '311887c4-ff4f-45f8-9e66-afa0060aa97d'
 OR r->1->>'status' IS DISTINCT FROM 'review' THEN
  RAISE EXCEPTION 'Verification failed; patch rolled back';
 END IF;
END;
$fix$;

-- Run this validation separately.
SELECT public.minton_resolve_players('[{"raw_name":"William Nathan","username":"William Nathan","full_name":"William Nathan"}]'::jsonb);
