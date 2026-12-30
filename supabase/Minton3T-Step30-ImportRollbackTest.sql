-- Run as the database owner in SQL Editor. One DO statement contains all
-- write tests inside an exception subtransaction; it ALWAYS rolls them back.
-- A failure raises an error, also rolling back. No test data is committed.
-- Do not run during an active ranking upload: the test takes normal write locks.
DO $qa$
DECLARE
    known_id uuid := '63894c73-0309-4e2d-a6b3-1157909f64f8';
    fake_name text := 'Minton QA ' || gen_random_uuid()::text;
    fake_id uuid;
    known_row jsonb;
    new_row jsonb;
    result jsonb;
    test_period uuid;
    tier_name text;
    before_state text[];
    after_state text[];
BEGIN
    -- A rollback cannot undo outbound side effects in user-defined triggers.
    IF EXISTS (SELECT 1 FROM pg_trigger t
        WHERE NOT t.tgisinternal AND t.tgenabled <> 'D' AND t.tgrelid IN (
            'public.players'::regclass, 'public.leaderboard_stats'::regclass,
            'public.mvp_entries'::regclass, 'public.mvp_periods'::regclass)) THEN
        RAISE EXCEPTION 'An enabled custom trigger needs review before the rollback test.';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_attribute a LEFT JOIN pg_attrdef d
        ON a.attrelid = d.adrelid AND a.attnum = d.adnum
        WHERE a.attrelid IN ('public.players'::regclass,'public.leaderboard_stats'::regclass,
            'public.mvp_entries'::regclass,'public.mvp_periods'::regclass)
          AND (a.attidentity <> '' OR pg_get_expr(d.adbin,d.adrelid) LIKE '%nextval(%')) THEN
        RAISE EXCEPTION 'A sequence-backed column needs review before the rollback test.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.minton_player_directory WHERE id = known_id) THEN
        RAISE EXCEPTION 'The known canonical player is missing. Test cancelled.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.mvp_periods WHERE year = 2099 AND month = 12) THEN
        RAISE EXCEPTION 'The dedicated test period is already occupied. Test cancelled.';
    END IF;
    SELECT name INTO STRICT tier_name FROM public.divisions WHERE upper(name) = 'EMERALD DOVE';

    SELECT ARRAY[
        (SELECT md5(coalesce(string_agg(to_jsonb(p)::text, ',' ORDER BY p.id),'')) FROM public.players p),
        (SELECT md5(coalesce(string_agg(to_jsonb(l)::text, ',' ORDER BY l.id),'')) FROM public.leaderboard_stats l),
        (SELECT md5(coalesce(string_agg(to_jsonb(m)::text, ',' ORDER BY m.id),'')) FROM public.mvp_entries m),
        (SELECT md5(coalesce(string_agg(to_jsonb(p)::text, ',' ORDER BY p.id),'')) FROM public.mvp_periods p),
        (SELECT md5(coalesce(string_agg(to_jsonb(d)::text, ',' ORDER BY d.id),'')) FROM public.divisions d)
    ] INTO before_state;

    known_row := jsonb_build_object('raw_name','William Tan (rovo)', 'username','William Tan (rovo)',
        'full_name','William Tan','initials','WT','rank',1,'rating',886,'division',tier_name,
        'events_count',1);
    new_row := jsonb_build_object('raw_name',fake_name,'username',fake_name,'full_name',fake_name,
        'initials','QA','rank',2,'rating',900,'division',tier_name,'events_count',1,'create_new',true);

    BEGIN
        -- Existing alias and explicitly approved new identity.
        result := public.minton_import_rankings('leaderboard',jsonb_build_array(known_row,new_row));
        IF (result->>'imported')::integer IS DISTINCT FROM 2 OR (result->>'new_players')::integer IS DISTINCT FROM 1 THEN
            RAISE EXCEPTION 'Leaderboard import result unexpected: %',result;
        END IF;
        SELECT id INTO STRICT fake_id FROM public.players WHERE username = fake_name;
        IF (SELECT count(*) FROM public.leaderboard_stats) <> 2
          OR NOT EXISTS (SELECT 1 FROM public.leaderboard_stats WHERE player_id = known_id AND rating = 886)
          OR NOT EXISTS (SELECT 1 FROM public.leaderboard_stats WHERE player_id = fake_id AND rating = 900) THEN
            RAISE EXCEPTION 'Leaderboard replacement or UUID routing failed.';
        END IF;

        -- An invalid upload must leave the preceding valid snapshot intact.
        BEGIN
            PERFORM public.minton_import_rankings('leaderboard',jsonb_build_array(known_row,known_row || '{"rank":2}'::jsonb));
            RAISE EXCEPTION 'Duplicate identity was unexpectedly accepted.' USING ERRCODE = 'M3T02';
        EXCEPTION WHEN SQLSTATE 'P0001' THEN
            IF SQLERRM NOT LIKE '%same canonical player occurs twice%' THEN RAISE; END IF;
        END;
        IF (SELECT count(*) FROM public.leaderboard_stats) <> 2 OR
            NOT EXISTS (SELECT 1 FROM public.leaderboard_stats WHERE player_id = fake_id AND rating = 900) THEN
            RAISE EXCEPTION 'A rejected upload changed the leaderboard.';
        END IF;

        -- New MVP period, then replacement of that same isolated period. The
        -- new player must also be discoverable through the canonical lookup.
        new_row := new_row || jsonb_build_object('selected_player_id',fake_id,'create_new',false);
        result := public.minton_import_rankings('mvp',jsonb_build_array(known_row,new_row),2099,12);
        test_period := (result->>'period_id')::uuid;
        IF test_period IS NULL OR (result->>'imported')::integer IS DISTINCT FROM 2
            OR (SELECT count(*) FROM public.mvp_entries WHERE period_id = test_period) <> 2
            OR NOT EXISTS (SELECT 1 FROM public.mvp_entries WHERE period_id = test_period AND player_id = known_id) THEN
            RAISE EXCEPTION 'MVP import or canonical UUID routing failed.';
        END IF;
        result := public.minton_import_rankings('mvp',jsonb_build_array(known_row || '{"rating":42}'::jsonb),2099,12);
        IF (result->>'period_id')::uuid IS DISTINCT FROM test_period
            OR (SELECT count(*) FROM public.mvp_entries WHERE period_id = test_period) <> 1
            OR NOT EXISTS (SELECT 1 FROM public.mvp_entries WHERE period_id = test_period AND player_id = known_id AND rating_gain = 42) THEN
            RAISE EXCEPTION 'MVP period-scoped replacement failed.';
        END IF;

        -- This exact sentinel rolls back every successful write above.
        RAISE EXCEPTION 'Rollback all QA writes.' USING ERRCODE = 'M3T01';
    EXCEPTION WHEN SQLSTATE 'M3T01' THEN
        NULL;
    END;

    SELECT ARRAY[
        (SELECT md5(coalesce(string_agg(to_jsonb(p)::text, ',' ORDER BY p.id),'')) FROM public.players p),
        (SELECT md5(coalesce(string_agg(to_jsonb(l)::text, ',' ORDER BY l.id),'')) FROM public.leaderboard_stats l),
        (SELECT md5(coalesce(string_agg(to_jsonb(m)::text, ',' ORDER BY m.id),'')) FROM public.mvp_entries m),
        (SELECT md5(coalesce(string_agg(to_jsonb(p)::text, ',' ORDER BY p.id),'')) FROM public.mvp_periods p),
        (SELECT md5(coalesce(string_agg(to_jsonb(d)::text, ',' ORDER BY d.id),'')) FROM public.divisions d)
    ] INTO after_state;
    IF before_state IS DISTINCT FROM after_state THEN
        RAISE EXCEPTION 'Post-test data fingerprint differs. Check for concurrent writes.';
    END IF;
END;
$qa$;

SELECT 'PASS' AS transactional_import_test,
    (SELECT count(*) FROM public.players) AS physical_players,
    (SELECT count(*) FROM public.minton_player_directory) AS canonical_players,
    (SELECT count(*) FROM public.leaderboard_stats) AS leaderboard_records,
    (SELECT count(*) FROM public.mvp_entries) AS mvp_records,
    (SELECT count(*) FROM public.mvp_periods) AS mvp_periods;
