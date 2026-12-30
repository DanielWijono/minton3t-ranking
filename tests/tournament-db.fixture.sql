-- Disposable local database only. Minimal dependencies from the existing identity migrations.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA minton_sync;
CREATE TABLE public.divisions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL);
CREATE TABLE public.players (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username text NOT NULL UNIQUE, full_name text, alternate_name text, initials text,
  division_id uuid REFERENCES public.divisions(id), registered_id text, registered_name text
);
CREATE VIEW minton_sync.canonical_player_directory AS SELECT * FROM public.players;
CREATE VIEW minton_sync.canonical_player_lookup AS SELECT id original_player_id,id canonical_player_id,username,full_name,alternate_name FROM public.players;
CREATE TABLE minton_sync.registration_aliases (registered_id_alias text,registered_id_primary text,registered_name text);
CREATE TABLE minton_sync.players_import (registered_id text,registered_name text);
CREATE VIEW public.minton_player_directory AS SELECT id,username,full_name,alternate_name,initials,division_id FROM public.players;
CREATE FUNCTION public.minton_is_admin() RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT coalesce(current_setting('test.admin',true),'')='yes';
$$;
GRANT SELECT ON public.minton_player_directory TO anon,authenticated;
