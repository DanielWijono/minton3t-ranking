-- Run after Step32 (or Step32A + Step32B).
-- One atomic statement. Does not modify players, ratings, or match history.
DO $step33$
BEGIN
  CREATE OR REPLACE FUNCTION public.minton_tournament_edit_pair(
    p_event uuid, p_pair uuid, p_player_a uuid, p_player_b uuid
  ) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
  DECLARE
    old_pair public.tournament_pairs%ROWTYPE;
    result uuid;
  BEGIN
    IF NOT public.minton_is_admin() THEN
      RAISE EXCEPTION 'Minton3T admin access required.' USING ERRCODE='42501';
    END IF;

    -- Serialize with registration, match creation, and removal for this event.
    PERFORM 1 FROM public.tournaments WHERE id=p_event FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Event tidak ditemukan.'; END IF;

    SELECT * INTO old_pair FROM public.tournament_pairs
      WHERE tournament_id=p_event AND id=p_pair;
    IF NOT FOUND THEN RAISE EXCEPTION 'Pasangan sudah berubah atau tidak ditemukan. Muat ulang event.'; END IF;

    IF EXISTS (
      SELECT 1 FROM public.tournament_matches
      WHERE tournament_id=p_event AND (pair_a_id=p_pair OR pair_b_id=p_pair)
    ) THEN
      RAISE EXCEPTION 'Pasangan sudah memiliki pertandingan atau BYE dan tidak dapat diedit.';
    END IF;

    IF p_player_a IS NULL OR p_player_b IS NULL OR p_player_a=p_player_b THEN
      RAISE EXCEPTION 'Pilih dua pemain berbeda.';
    END IF;
    IF (SELECT count(*) FROM public.minton_player_directory WHERE id IN (p_player_a,p_player_b))<>2 THEN
      RAISE EXCEPTION 'Pilih pemain yang valid dari master pemain.';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.tournament_pairs
      WHERE tournament_id=p_event AND id<>p_pair
        AND (player_a_id IN (p_player_a,p_player_b) OR player_b_id IN (p_player_a,p_player_b))
    ) THEN
      RAISE EXCEPTION 'Pemain sudah terdaftar pada pasangan lain di event ini.';
    END IF;

    IF old_pair.player_a_id=least(p_player_a,p_player_b)
      AND old_pair.player_b_id=greatest(p_player_a,p_player_b) THEN
      RETURN p_pair;
    END IF;

    -- Replace unused pair atomically; a fresh ID prevents a stale score form
    -- from submitting a match for the previous pair membership.
    DELETE FROM public.tournament_pairs WHERE tournament_id=p_event AND id=p_pair;
    INSERT INTO public.tournament_pairs(tournament_id,player_a_id,player_b_id)
      VALUES(p_event,least(p_player_a,p_player_b),greatest(p_player_a,p_player_b))
      RETURNING id INTO result;
    RETURN result;
  END;
  $fn$;

  REVOKE ALL ON FUNCTION public.minton_tournament_edit_pair(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
  GRANT EXECUTE ON FUNCTION public.minton_tournament_edit_pair(uuid,uuid,uuid,uuid) TO authenticated;
  PERFORM pg_notify('pgrst','reload schema');
END;
$step33$;
