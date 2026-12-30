-- Requires the canonical player views, identity resolver, and admin check from Steps 28–30B.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Legacy IDs can have a different format. Protect the IDs in the new monthly format.
CREATE UNIQUE INDEX IF NOT EXISTS players_monthly_registered_id_uidx
  ON public.players (registered_id)
  WHERE registered_id ~ '^101[0-9]{2}(0[1-9]|1[0-2])[0-9]{3}$';

CREATE TABLE IF NOT EXISTS minton_sync.player_registration_counters (
  month_start date PRIMARY KEY,
  last_number integer NOT NULL CHECK (last_number BETWEEN 1 AND 999)
);
ALTER TABLE minton_sync.player_registration_counters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON minton_sync.player_registration_counters FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION minton_sync.next_registered_player_id(p_at timestamptz)
RETURNS text LANGUAGE plpgsql VOLATILE SET search_path = '' AS $allocate$
DECLARE
  local_time timestamp := p_at AT TIME ZONE 'Asia/Jakarta';
  registration_month date := date_trunc('month', local_time)::date;
  month_prefix text := '101' || to_char(local_time, 'YYMM');
  highest_existing integer;
  next_number integer;
BEGIN
  -- Reserve numbers from the source data, including IDs not yet linked to a player.
  SELECT coalesce(max(right(ids.registration_id, 3)::integer), 0) INTO highest_existing
  FROM (
    SELECT registered_id FROM public.players
    UNION ALL SELECT registered_id FROM minton_sync.players_import
    UNION ALL SELECT registered_id_alias FROM minton_sync.registration_aliases
    UNION ALL SELECT registered_id_primary FROM minton_sync.registration_aliases
  ) AS ids(registration_id)
  WHERE ids.registration_id ~ ('^' || month_prefix || '[0-9]{3}$');

  IF highest_existing < 999 THEN
    INSERT INTO minton_sync.player_registration_counters AS counter (month_start, last_number)
    VALUES (registration_month, highest_existing + 1)
    ON CONFLICT (month_start) DO UPDATE
      SET last_number = greatest(counter.last_number + 1, excluded.last_number)
      WHERE counter.last_number < 999
    RETURNING last_number INTO next_number;
  END IF;

  IF next_number IS NULL THEN
    RAISE EXCEPTION 'Nomor registrasi bulan ini sudah mencapai 999.' USING ERRCODE = '22003';
  END IF;
  RETURN month_prefix || lpad(next_number::text, 3, '0');
END;
$allocate$;
REVOKE ALL ON FUNCTION minton_sync.next_registered_player_id(timestamptz) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.minton_admin_register_player(
  p_name text,
  p_nickname text DEFAULT NULL,
  p_division_id uuid DEFAULT NULL,
  p_existing_player_id uuid DEFAULT NULL,
  p_check_only boolean DEFAULT false
)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $register$
DECLARE
  player_name text;
  nickname text;
  login_name text;
  resolution jsonb;
  match_id uuid;
  player_row public.players%ROWTYPE;
  registration_id text;
BEGIN
  IF NOT public.minton_is_admin() THEN
    RAISE EXCEPTION 'Minton3T admin access required.' USING ERRCODE = '42501';
  END IF;

  player_name := nullif(btrim(regexp_replace(replace(p_name, chr(160), ' '), '[[:space:]]+', ' ', 'g')), '');
  nickname := nullif(btrim(regexp_replace(replace(p_nickname, chr(160), ' '), '[[:space:]]+', ' ', 'g')), '');
  IF minton_sync.normalize_player_name(player_name) IS NULL OR length(player_name) > 100 OR length(nickname) > 100 THEN
    RAISE EXCEPTION 'Masukkan nama player yang valid, maksimal 100 karakter.' USING ERRCODE = '22023';
  END IF;

  IF NOT coalesce(p_check_only, false) THEN
    -- Use the same identity lock as ranking imports and tournament player creation.
    PERFORM pg_advisory_xact_lock(182901, 29);
  END IF;

  login_name := lower(replace(player_name, ' ', '_'));
  resolution := public.minton_resolve_players(jsonb_build_array(jsonb_build_object(
    'raw_name', player_name, 'full_name', player_name, 'username', login_name
  )))->0;

  IF resolution->>'status' = 'matched' THEN
    match_id := (resolution->>'player_id')::uuid;
    SELECT * INTO STRICT player_row FROM public.players WHERE id = match_id;

    IF coalesce(p_check_only, false)
      OR p_existing_player_id IS DISTINCT FROM match_id
      OR nullif(btrim(player_row.registered_id), '') IS NOT NULL THEN
      RETURN jsonb_build_object(
        'status', 'duplicate', 'player_id', match_id,
        'full_name', coalesce(player_row.full_name, player_row.username),
        'can_register', nullif(btrim(player_row.registered_id), '') IS NULL
      );
    END IF;
  ELSIF resolution->>'status' IS DISTINCT FROM 'new' OR p_existing_player_id IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'review');
  END IF;

  IF coalesce(p_check_only, false) THEN
    RETURN jsonb_build_object('status', 'available');
  END IF;

  IF match_id IS NULL THEN
    IF nickname IS NOT NULL
      AND minton_sync.normalize_player_name(nickname) IS DISTINCT FROM minton_sync.normalize_player_name(player_name)
      AND (public.minton_resolve_players(jsonb_build_array(jsonb_build_object('raw_name', nickname)))->0->>'status')
        IS DISTINCT FROM 'new' THEN
      RETURN jsonb_build_object('status', 'nickname_conflict');
    END IF;
    IF p_division_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.divisions WHERE id = p_division_id) THEN
      RAISE EXCEPTION 'Divisi yang dipilih tidak tersedia.' USING ERRCODE = '22023';
    END IF;
  END IF;

  registration_id := minton_sync.next_registered_player_id(clock_timestamp());
  IF match_id IS NULL THEN
    INSERT INTO public.players (username, full_name, alternate_name, initials, division_id, registered_id, registered_name)
    VALUES (
      login_name, player_name, nickname,
      upper(left(player_name, 1) || coalesce(left(nullif(split_part(player_name, ' ', 2), ''), 1), substr(player_name, 2, 1))),
      p_division_id, registration_id, player_name
    )
    RETURNING * INTO player_row;
  ELSE
    UPDATE public.players
      SET registered_id = registration_id,
          registered_name = coalesce(nullif(btrim(registered_name), ''), nullif(btrim(full_name), ''), player_name)
      WHERE id = match_id AND nullif(btrim(registered_id), '') IS NULL
      RETURNING * INTO player_row;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Profil ini baru saja didaftarkan. Cek lagi nama player.' USING ERRCODE = '40001';
    END IF;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.minton_player_directory WHERE id = player_row.id) THEN
    RAISE EXCEPTION 'Player tidak muncul di direktori. Cek kembali identitas player.';
  END IF;

  RETURN jsonb_build_object(
    'status', 'registered', 'player_id', player_row.id,
    'full_name', coalesce(player_row.full_name, player_row.username), 'registered_id', registration_id
  );
END;
$register$;

REVOKE ALL ON FUNCTION public.minton_admin_register_player(text, text, uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.minton_admin_register_player(text, text, uuid, uuid, boolean) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
