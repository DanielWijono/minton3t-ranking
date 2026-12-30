-- Run against the disposable fixture, after Step29B, Step32 and Step33.
BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL test.admin='yes';
DO $test$
DECLARE
  event uuid;
  other_event uuid;
  a uuid; b uuid; c uuid; d uuid; e uuid;
  p1 uuid; p2 uuid; old_p1 uuid;
  match_id uuid:=gen_random_uuid();
  bye_id uuid:=gen_random_uuid();
  today date:=(now() AT TIME ZONE 'Asia/Jakarta')::date;
  actual numeric;
  actual_count bigint;
BEGIN
  event:=public.minton_tournament_create('test-01','Test Open',today);
  other_event:=public.minton_tournament_create('test-02','Next Open',today);
  a:=public.minton_tournament_create_player('Test Alpha',NULL);
  b:=public.minton_tournament_create_player('Test Beta',NULL);
  c:=public.minton_tournament_create_player('Test Charlie',NULL);
  d:=public.minton_tournament_create_player('Test Delta',NULL);
  BEGIN
    PERFORM public.minton_tournament_create_player(' test   alpha ','another');
    RAISE EXCEPTION 'Duplicate player accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM='Duplicate player accepted' THEN RAISE; END IF;
  END;
  p1:=public.minton_tournament_add_pair(event,a,b);
  p2:=public.minton_tournament_add_pair(event,c,d);
  IF public.minton_tournament_add_pair(event,b,a)<>p1 THEN RAISE EXCEPTION 'Reversed pair not idempotent'; END IF;
  BEGIN
    PERFORM public.minton_tournament_add_pair(event,a,c);
    RAISE EXCEPTION 'Player assigned twice';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM='Player assigned twice' THEN RAISE; END IF;
  END;
  PERFORM public.minton_tournament_add_pair(other_event,a,c);
  e:=public.minton_tournament_create_player('Test Echo',NULL);
  old_p1:=p1;
  p1:=public.minton_tournament_edit_pair(event,p1,a,e);
  IF p1=old_p1 OR EXISTS (SELECT 1 FROM public.tournament_pairs WHERE id=old_p1) THEN
    RAISE EXCEPTION 'Edit pair did not replace the unused pair';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.minton_tournament_points WHERE tournament_id=event AND player_id=e)
    OR EXISTS (SELECT 1 FROM public.minton_tournament_points WHERE tournament_id=event AND player_id=b) THEN
    RAISE EXCEPTION 'Edited participants were not reflected in standings';
  END IF;
  BEGIN
    PERFORM public.minton_tournament_edit_pair(event,p1,a,c);
    RAISE EXCEPTION 'Player from a different pair accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM='Player from a different pair accepted' THEN RAISE; END IF;
  END;
  IF public.minton_tournament_edit_pair(event,p1,e,a)<>p1 THEN
    RAISE EXCEPTION 'Unchanged pair was unnecessarily replaced';
  END IF;
  p1:=public.minton_tournament_edit_pair(event,p1,a,b);
  BEGIN
    PERFORM public.minton_tournament_save_match(event,gen_random_uuid(),'Prelim',today,old_p1,p2,21,15,false,false);
    RAISE EXCEPTION 'Stale score form accepted';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
  FOR i IN 1..3 LOOP
    PERFORM public.minton_tournament_save_match(event,gen_random_uuid(),'Prelim',today,p1,p2,21,15,false,false);
  END LOOP;
  PERFORM public.minton_tournament_save_match(event,match_id,'SF',today,p1,p2,13,21,false,false);
  PERFORM public.minton_tournament_save_match(event,match_id,'SF',today,p1,p2,13,21,false,false);
  PERFORM public.minton_tournament_save_match(event,bye_id,'R32',today,p1,NULL,NULL,NULL,true,false);
  BEGIN
    PERFORM public.minton_tournament_edit_pair(event,p1,a,e);
    RAISE EXCEPTION 'Used pair edited';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM='Used pair edited' THEN RAISE; END IF;
  END;
  SELECT points,played INTO actual,actual_count FROM public.minton_tournament_points WHERE tournament_id=event AND player_id=a;
  IF actual IS DISTINCT FROM 9.5 OR actual_count IS DISTINCT FROM 4 THEN RAISE EXCEPTION 'Invalid points or match count: % / %',actual,actual_count; END IF;
  SELECT points INTO actual FROM public.minton_tournament_points WHERE tournament_id=event AND player_id=d;
  IF actual IS DISTINCT FROM 6 THEN RAISE EXCEPTION 'Invalid semifinal points: %',actual; END IF;
  BEGIN
    PERFORM public.minton_tournament_save_match(event,gen_random_uuid(),'R32',today,p2,p1,21,12,false,false);
    RAISE EXCEPTION 'R32 conflict accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM='R32 conflict accepted' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.minton_tournament_save_match(event,gen_random_uuid(),'R32',today,p1,NULL,NULL,NULL,true,false);
    RAISE EXCEPTION 'Duplicate BYE accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM='Duplicate BYE accepted' THEN RAISE; END IF;
  END;
  PERFORM public.minton_tournament_save_match(event,match_id,'F',today,p1,p2,21,18,false,true);
  SELECT points INTO actual FROM public.minton_tournament_points WHERE tournament_id=event AND player_id=a;
  IF actual IS DISTINCT FROM 14 THEN RAISE EXCEPTION 'Edit did not recalculate: %',actual; END IF;
  PERFORM public.minton_tournament_remove(event,match_id,'match');
  SELECT points INTO actual FROM public.minton_tournament_points WHERE tournament_id=event AND player_id=b;
  IF actual IS DISTINCT FROM 8 THEN RAISE EXCEPTION 'Delete did not recalculate: %',actual; END IF;
  BEGIN
    PERFORM public.minton_tournament_remove(event,p1,'pair');
    RAISE EXCEPTION 'Used pair deleted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM='Used pair deleted' THEN RAISE; END IF;
  END;
END;
$test$;

SET LOCAL test.admin='no';
DO $security$
BEGIN
  IF EXISTS (SELECT 1 FROM public.tournament_matches) THEN RAISE EXCEPTION 'Non-admin read private results'; END IF;
  BEGIN
    PERFORM public.minton_tournament_create('NO','No',current_date);
    RAISE EXCEPTION 'Non-admin mutation allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.minton_tournament_edit_pair(gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid());
    RAISE EXCEPTION 'Non-admin pair edit allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO public.tournaments(code,name,event_date) VALUES('NO','No',current_date);
    RAISE EXCEPTION 'Direct mutation allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$security$;
SET LOCAL ROLE anon;
DO $public$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.minton_tournament_points WHERE points=8) THEN RAISE EXCEPTION 'Public points unavailable'; END IF;
END;
$public$;
ROLLBACK;
