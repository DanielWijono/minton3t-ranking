-- Apply after Step 36. Preserve the saved Leaderboard and Points settings.
DO $step38$
BEGIN
  IF to_regclass('public.minton_page_visibility') IS NULL THEN
    RAISE EXCEPTION 'Install Step 36 public page visibility first.';
  END IF;
  SET LOCAL lock_timeout = '5s';

  ALTER TABLE public.minton_page_visibility
    ADD COLUMN IF NOT EXISTS rank_movement_visible boolean NOT NULL DEFAULT true;

  -- The existing admin-only RLS policy also applies to the new column.
  GRANT UPDATE (rank_movement_visible) ON public.minton_page_visibility TO authenticated;

  IF NOT has_column_privilege('anon','public.minton_page_visibility','rank_movement_visible','SELECT')
     OR NOT has_column_privilege('authenticated','public.minton_page_visibility','rank_movement_visible','UPDATE')
     OR has_column_privilege('anon','public.minton_page_visibility','rank_movement_visible','UPDATE') THEN
    RAISE EXCEPTION 'Unexpected Rank Movement visibility permissions.';
  END IF;
  PERFORM pg_notify('pgrst','reload schema');
END;
$step38$;
