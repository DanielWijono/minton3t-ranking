-- Apply after Step 38. Require at least one visible public page.
DO $step39$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='minton_page_visibility'
      AND column_name='rank_movement_visible'
  ) THEN
    RAISE EXCEPTION 'Install Step 38 Rank Movement visibility first.';
  END IF;
  SET LOCAL lock_timeout = '5s';

  IF EXISTS (
    SELECT 1 FROM public.minton_page_visibility
    WHERE NOT (leaderboard_visible OR points_visible OR rank_movement_visible)
  ) THEN
    RAISE EXCEPTION 'Enable at least one public page in the dashboard before applying Step 39.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid='public.minton_page_visibility'::regclass
      AND conname='minton_page_visibility_at_least_one'
  ) THEN
    ALTER TABLE public.minton_page_visibility
      ADD CONSTRAINT minton_page_visibility_at_least_one
      CHECK (leaderboard_visible OR points_visible OR rank_movement_visible);
  END IF;
END;
$step39$;
