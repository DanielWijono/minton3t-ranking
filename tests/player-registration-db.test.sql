-- Run on a disposable database after the tournament fixture, Step 29B, and Step 40.
BEGIN;
INSERT INTO public.divisions (id, name) VALUES ('00000000-0000-0000-0000-000000000001', 'Silver Hawk');
INSERT INTO public.players (username, full_name, registered_id) VALUES
  ('legacy', 'Legacy Player', '1012401004'),
  ('guest', 'Raka Wijaya', NULL);
INSERT INTO minton_sync.registration_aliases VALUES ('1012401006', '1012401004', 'Legacy Alias');
INSERT INTO minton_sync.players_import VALUES ('1012401007', 'Staged Player');

DO $monthly$
BEGIN
  IF minton_sync.next_registered_player_id('2024-01-31 16:59:59+00') <> '1012401008' THEN
    RAISE EXCEPTION 'Allocator did not reserve existing, alias and staged IDs';
  END IF;
  IF minton_sync.next_registered_player_id('2024-01-31 17:00:00+00') <> '1012402001'
    OR minton_sync.next_registered_player_id('2024-02-01 01:00:00+00') <> '1012402002' THEN
    RAISE EXCEPTION 'Allocator did not reset at midnight in Jakarta';
  END IF;
  INSERT INTO minton_sync.players_import VALUES ('1012402998', 'Later Staged Player');
  IF minton_sync.next_registered_player_id('2024-02-03 01:00:00+00') <> '1012402999' THEN
    RAISE EXCEPTION 'Allocator did not account for a newly staged registration';
  END IF;
  BEGIN
    PERFORM minton_sync.next_registered_player_id('2024-02-03 01:00:00+00');
    RAISE EXCEPTION 'Allocator accepted a sequence after 999';
  EXCEPTION WHEN numeric_value_out_of_range THEN NULL;
  END;
  IF has_function_privilege('anon', 'public.minton_admin_register_player(text, text, uuid, uuid, boolean)', 'EXECUTE')
    OR has_function_privilege('authenticated', 'minton_sync.next_registered_player_id(timestamptz)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Registration privileges are too broad';
  END IF;
END;
$monthly$;

SET LOCAL ROLE authenticated;
SET LOCAL test.admin = 'no';
DO $non_admin$
BEGIN
  BEGIN
    PERFORM public.minton_admin_register_player('Unauthorized Player', p_check_only => true);
    RAISE EXCEPTION 'Non-admin can check player registration';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.minton_admin_register_player('Unauthorized Player');
    RAISE EXCEPTION 'Non-admin can register players';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$non_admin$;

SET LOCAL test.admin = 'yes';
DO $register$
DECLARE
  current_prefix text := '101' || to_char(clock_timestamp() AT TIME ZONE 'Asia/Jakarta', 'YYMM');
  result jsonb;
  player_id uuid;
  guest_id uuid;
BEGIN
  IF public.minton_admin_register_player('Dimas Pratama', p_check_only => true)->>'status' <> 'available' THEN
    RAISE EXCEPTION 'Available player was not found';
  END IF;
  IF public.minton_admin_register_player('Staged Player')->>'status' <> 'review' THEN
    RAISE EXCEPTION 'Staged player was registered as a new player';
  END IF;
  BEGIN
    PERFORM public.minton_admin_register_player('Invalid Division', p_division_id => gen_random_uuid());
    RAISE EXCEPTION 'Invalid division was accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  result := public.minton_admin_register_player(' Dimas   Pratama ', 'Dimas', '00000000-0000-0000-0000-000000000001');
  IF result->>'status' <> 'registered' OR result->>'registered_id' <> current_prefix || '001' THEN
    RAISE EXCEPTION 'New player did not receive the first ID: %', result;
  END IF;
  player_id := (result->>'player_id')::uuid;
  IF NOT EXISTS (SELECT 1 FROM public.minton_player_directory WHERE id = player_id AND full_name = 'Dimas Pratama'
    AND username = 'dimas_pratama' AND initials = 'DP' AND alternate_name = 'Dimas'
    AND division_id = '00000000-0000-0000-0000-000000000001') THEN
    RAISE EXCEPTION 'Registered player was not stored correctly';
  END IF;
  result := public.minton_admin_register_player('DIMAS_ PRATAMA');
  IF result->>'status' <> 'duplicate' OR (result->>'player_id')::uuid <> player_id
    OR result->>'can_register' <> 'false' OR result ? 'registered_id' THEN
    RAISE EXCEPTION 'A duplicate was accepted or its private ID exposed';
  END IF;
  IF public.minton_admin_register_player('Another Player', 'Dimas')->>'status' <> 'nickname_conflict' THEN
    RAISE EXCEPTION 'Existing nickname was accepted';
  END IF;

  SELECT id INTO STRICT guest_id FROM public.minton_player_directory WHERE username = 'guest';
  result := public.minton_admin_register_player('Raka Wijaya');
  IF result->>'status' <> 'duplicate' OR result->>'can_register' <> 'true' THEN
    RAISE EXCEPTION 'Existing unregistered player was not offered for registration';
  END IF;
  result := public.minton_admin_register_player('Raka Wijaya', p_existing_player_id => guest_id);
  IF result->>'registered_id' <> current_prefix || '002' OR (result->>'player_id')::uuid <> guest_id THEN
    RAISE EXCEPTION 'Registering an existing player changed the UUID or skipped a number';
  END IF;
  IF public.minton_admin_register_player('Raka Wijaya', p_existing_player_id => guest_id)->>'status' <> 'duplicate' THEN
    RAISE EXCEPTION 'A repeated registration was accepted';
  END IF;
END;
$register$;

RESET ROLE;
DO $stored$
BEGIN
  IF (SELECT registered_name FROM public.players WHERE username = 'dimas_pratama') IS DISTINCT FROM 'Dimas Pratama'
    OR (SELECT registered_name FROM public.players WHERE username = 'guest') IS DISTINCT FROM 'Raka Wijaya' THEN
    RAISE EXCEPTION 'Registered names were not stored correctly';
  END IF;
END;
$stored$;
ROLLBACK;
