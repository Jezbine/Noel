-- Boîte à messages scellés « ciel / étoiles » — migration sécurisée.
-- Exécuter dans le SQL Editor Supabase (ou via la Management API).
-- Modèle de sécurité :
--   * aucune écriture ni lecture directe sur les tables métier pour anon/authenticated ;
--   * tous les accès passent par des fonctions SECURITY DEFINER avec search_path vide ;
--   * le contenu n'est jamais renvoyé avant now() >= unlock_at (horloge Postgres) ;
--   * aucun secret n'est présent côté navigateur (seule la clé publishable).

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

create table if not exists public.skies (
  id uuid primary key default gen_random_uuid(),
  code text unique not null check (code ~ '^[A-HJ-NP-Z2-9]{8}$'),
  owner_token_hash text not null check (owner_token_hash ~ '^[a-f0-9]{64}$'),
  recipient_name text not null check (char_length(trim(recipient_name)) between 1 and 40),
  mode text not null check (mode in ('midnight', 'advent')),
  theme text not null default 'midnight' check (theme in ('midnight', 'gold', 'rose')),
  timezone text not null default 'Europe/Paris',
  unlock_at timestamptz not null,
  created_at timestamptz not null default now(),
  created_by text not null check (created_by ~ '^[a-f0-9]{64}$')
);

create table if not exists public.stars (
  id uuid primary key default gen_random_uuid(),
  sky_id uuid not null references public.skies(id) on delete cascade,
  slot int check (slot between 1 and 24),
  author_name text not null check (char_length(author_name) between 1 and 30),
  anonymous boolean not null default false,
  unlock_at timestamptz not null,
  created_at timestamptz not null default now(),
  created_by text not null check (created_by ~ '^[a-f0-9]{64}$'),
  constraint stars_slot_unique unique (sky_id, slot)
);

create index if not exists stars_sky_id_idx on public.stars (sky_id);
create index if not exists stars_unlock_at_idx on public.stars (unlock_at);

create table if not exists public.star_contents (
  star_id uuid primary key references public.stars(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 240),
  media_kind text check (media_kind in ('image', 'audio', 'song')),
  media_mime text check (
    media_mime is null or media_mime in (
      'image/jpeg', 'image/png', 'image/webp', 'image/gif',
      'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg'
    )
  ),
  media_data text check (media_data is null or char_length(media_data) <= 3600000),
  song_url text check (song_url is null or (char_length(song_url) <= 500 and song_url ~ '^https://'))
);

create table if not exists public.rate_limits (
  key text primary key,
  window_start timestamptz not null default now(),
  hits int not null default 1
);

-- ---------------------------------------------------------------------------
-- 2. RLS : défense en profondeur (les tables sont en plus sans privilège direct)
-- ---------------------------------------------------------------------------

alter table public.skies enable row level security;
alter table public.stars enable row level security;
alter table public.star_contents enable row level security;
alter table public.rate_limits enable row level security;

drop policy if exists "content_after_unlock" on public.star_contents;
create policy "content_after_unlock" on public.star_contents
  for select using (
    exists (
      select 1 from public.stars s
      where s.id = star_contents.star_id and now() >= s.unlock_at
    )
  );

revoke all on public.skies, public.stars, public.star_contents, public.rate_limits
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Helpers internes (non exposés au client)
-- ---------------------------------------------------------------------------

create or replace function public._rl_check(p_key text, p_max int, p_window_seconds int)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_now timestamptz := now();
  v_start timestamptz;
  v_hits int;
begin
  select window_start, hits into v_start, v_hits from public.rate_limits where key = p_key;
  if not found or v_now - v_start > make_interval(secs => p_window_seconds) then
    insert into public.rate_limits (key, window_start, hits)
    values (p_key, v_now, 1)
    on conflict (key) do update set window_start = excluded.window_start, hits = 1;
    return;
  end if;

  if v_hits >= p_max then
    raise exception 'Trop de tentatives. Réessaie dans quelques minutes.';
  end if;

  update public.rate_limits set hits = hits + 1 where key = p_key;
end
$fn$;

create or replace function public._valid_media(
  p_kind text,
  p_mime text,
  p_data text,
  p_song_url text
)
returns void
language plpgsql
immutable
set search_path = ''
as $fn$
declare
  raw bytea;
  b0 int;
  b1 int;
  b2 int;
  b3 int;
begin
  if p_kind is null then
    if p_data is not null or p_song_url is not null then
      raise exception 'Média invalide';
    end if;
    return;
  end if;

  if p_kind = 'song' then
    if p_song_url is null or p_song_url !~ '^https://[^[:space:]]{4,500}$' or p_data is not null then
      raise exception 'Lien chanson invalide (https uniquement)';
    end if;
    return;
  end if;

  if p_song_url is not null or p_data is null or p_mime is null then
    raise exception 'Média invalide';
  end if;
  if p_data !~ '^[A-Za-z0-9+/]+={0,2}$' or char_length(p_data) > 3600000 then
    raise exception 'Fichier trop volumineux ou encodage invalide';
  end if;

  raw := pg_catalog.decode(p_data, 'base64'::text);
  if octet_length(raw) > 2700000 or octet_length(raw) < 16 then
    raise exception 'Fichier trop volumineux ou vide';
  end if;

  b0 := get_byte(raw, 0);
  b1 := get_byte(raw, 1);
  b2 := get_byte(raw, 2);
  b3 := get_byte(raw, 3);

  if p_kind = 'image' then
    if p_mime = 'image/jpeg' and not (b0 = 255 and b1 = 216 and b2 = 255) then
      raise exception 'Signature JPEG invalide';
    elsif p_mime = 'image/png' and not (b0 = 137 and b1 = 80 and b2 = 78 and b3 = 71) then
      raise exception 'Signature PNG invalide';
    elsif p_mime = 'image/gif' and convert_from(substring(raw from 1 for 6), 'UTF8'::name) not in ('GIF87a', 'GIF89a') then
      raise exception 'Signature GIF invalide';
    elsif p_mime = 'image/webp'
      and not (convert_from(substring(raw from 1 for 4), 'UTF8'::name) = 'RIFF'
           and convert_from(substring(raw from 9 for 4), 'UTF8'::name) = 'WEBP') then
      raise exception 'Signature WebP invalide';
    elsif p_mime not in ('image/jpeg', 'image/png', 'image/webp', 'image/gif') then
      raise exception 'Type image non autorisé';
    end if;
  elsif p_kind = 'audio' then
    if p_mime = 'audio/webm' and not (b0 = 26 and b1 = 69 and b2 = 223 and b3 = 163) then
      raise exception 'Signature WebM invalide';
    elsif p_mime = 'audio/ogg' and convert_from(substring(raw from 1 for 4), 'UTF8'::name) <> 'OggS' then
      raise exception 'Signature Ogg invalide';
    elsif p_mime = 'audio/mp4' and convert_from(substring(raw from 5 for 4), 'UTF8'::name) <> 'ftyp' then
      raise exception 'Signature MP4 invalide';
    elsif p_mime = 'audio/mpeg' and not (
      (b0 = 255 and (b1 = 251 or b1 = 243 or b1 = 242))
      or convert_from(substring(raw from 1 for 3), 'UTF8'::name) = 'ID3'
    ) then
      raise exception 'Signature MP3 invalide';
    elsif p_mime not in ('audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg') then
      raise exception 'Type audio non autorisé';
    end if;
  else
    raise exception 'Type de média inconnu';
  end if;
end
$fn$;

-- Heure d'ouverture calculée côté serveur dans le fuseau du destinataire.
-- 24 décembre 00:00 en mode midnight ; 1er..24 décembre 00:00 en mode advent.
-- Si la date est déjà passée (« commencer tard »), l'étoile s'ouvre immédiatement.
create or replace function public._unlock_time(p_mode text, p_timezone text, p_slot int)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $fn$
declare
  v_day int;
  v_target timestamptz;
  v_year int := extract(year from now())::int;
begin
  if p_mode = 'midnight' then
    v_day := 25; -- minuit de la nuit du 24 → entrée dans le 25 décembre
  else
    v_day := coalesce(p_slot, 1);
  end if;

  v_target := make_timestamptz(v_year, 12, v_day, 0, 0, 0, p_timezone);
  if v_target <= now() then
    return now();
  end if;
  return v_target;
end
$fn$;

revoke all on function public._rl_check(text, int, int) from public;
revoke all on function public._valid_media(text, text, text, text) from public;
revoke all on function public._unlock_time(text, text, int) from public;

-- ---------------------------------------------------------------------------
-- 4. Fonctions exposées au client (publishable key uniquement)
-- ---------------------------------------------------------------------------

create or replace function public.create_sky(
  p_code text,
  p_owner_token text,
  p_recipient_name text,
  p_mode text,
  p_theme text,
  p_timezone text,
  p_client_id text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_id uuid;
  v_client_hash text;
begin
  if p_code is null or p_code !~ '^[A-HJ-NP-Z2-9]{8}$' then
    raise exception 'Code invalide';
  end if;
  if p_owner_token is null or char_length(p_owner_token) < 32 or char_length(p_owner_token) > 128 then
    raise exception 'Clé de récupération invalide';
  end if;
  if p_recipient_name is null or char_length(trim(p_recipient_name)) not between 1 and 40 then
    raise exception 'Prénom du destinataire invalide';
  end if;
  if p_mode not in ('midnight', 'advent') or p_theme not in ('midnight', 'gold', 'rose') then
    raise exception 'Rituel ou style invalide';
  end if;
  if p_timezone is null or char_length(p_timezone) > 64
     or not exists (select 1 from pg_catalog.pg_timezone_names where name = p_timezone) then
    raise exception 'Fuseau horaire invalide';
  end if;
  if p_client_id is null or char_length(p_client_id) not between 16 and 128 then
    raise exception 'Identifiant client invalide';
  end if;

  v_client_hash := encode(extensions.digest(p_client_id, 'sha256'), 'hex');
  perform public._rl_check('sky:' || v_client_hash, 10, 3600);

  insert into public.skies (
    code, owner_token_hash, recipient_name, mode, theme, timezone, unlock_at, created_by
  ) values (
    p_code,
    encode(extensions.digest(p_owner_token, 'sha256'), 'hex'),
    trim(p_recipient_name),
    p_mode,
    p_theme,
    p_timezone,
    public._unlock_time(p_mode, p_timezone, null),
    v_client_hash
  )
  returning id into v_id;

  return v_id;
end
$fn$;

create or replace function public.get_sky(p_code text)
returns table (
  id uuid,
  code text,
  recipient_name text,
  mode text,
  theme text,
  timezone text,
  unlock_at timestamptz,
  created_at timestamptz,
  star_count bigint,
  revealed_count bigint
)
language sql
stable
security definer
set search_path = ''
as $fn$
  select
    s.id, s.code, s.recipient_name, s.mode, s.theme, s.timezone,
    s.unlock_at, s.created_at,
    (select count(*) from public.stars st where st.sky_id = s.id),
    (select count(*) from public.stars st where st.sky_id = s.id and now() >= st.unlock_at)
  from public.skies s
  where s.code = p_code
$fn$;

create or replace function public.get_stars(p_code text)
returns table (
  id uuid,
  slot int,
  author_name text,
  anonymous boolean,
  unlock_at timestamptz,
  created_at timestamptz,
  revealed boolean,
  body text,
  media_kind text,
  media_mime text,
  media_data text,
  song_url text
)
language sql
stable
security definer
set search_path = ''
as $fn$
  select
    st.id,
    st.slot,
    case when st.anonymous then null else st.author_name end,
    st.anonymous,
    st.unlock_at,
    st.created_at,
    now() >= st.unlock_at,
    case when now() >= st.unlock_at then c.body end,
    case when now() >= st.unlock_at then c.media_kind end,
    case when now() >= st.unlock_at then c.media_mime end,
    case when now() >= st.unlock_at then c.media_data end,
    case when now() >= st.unlock_at then c.song_url end
  from public.skies s
  join public.stars st on st.sky_id = s.id
  left join public.star_contents c on c.star_id = st.id
  where s.code = p_code
  order by coalesce(st.slot, 100), st.created_at
$fn$;

create or replace function public.seal_star(
  p_code text,
  p_author_name text,
  p_anonymous boolean,
  p_slot int,
  p_body text,
  p_media_kind text,
  p_media_mime text,
  p_media_data text,
  p_song_url text,
  p_client_id text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_sky public.skies%rowtype;
  v_client_hash text;
  v_star_id uuid;
  v_unlock timestamptz;
  v_total int;
begin
  if p_code !~ '^[A-HJ-NP-Z2-9]{8}$' then
    raise exception 'Code invalide';
  end if;
  if p_author_name is null or char_length(trim(p_author_name)) not between 1 and 30 then
    raise exception 'Prénom invalide (1 à 30 caractères)';
  end if;
  if p_body is null or char_length(trim(p_body)) not between 1 and 240 then
    raise exception 'Message invalide (1 à 240 caractères)';
  end if;
  if p_client_id is null or char_length(p_client_id) not between 16 and 128 then
    raise exception 'Identifiant client invalide';
  end if;

  select * into v_sky from public.skies where code = p_code;
  if not found then
    raise exception 'Ce ciel n’existe pas';
  end if;

  if v_sky.mode = 'advent' and (p_slot is null or p_slot not between 1 and 24) then
    raise exception 'Choisis une case du 1er au 24 décembre';
  end if;
  if v_sky.mode = 'midnight' and p_slot is not null then
    raise exception 'Aucune case à choisir dans ce rituel';
  end if;

  perform public._valid_media(p_media_kind, p_media_mime, p_media_data, p_song_url);

  v_client_hash := encode(extensions.digest(p_client_id, 'sha256'), 'hex');
  perform public._rl_check('star:' || v_client_hash, 20, 3600);

  select count(*) into v_total from public.stars where sky_id = v_sky.id;
  if v_total >= 100 then
    raise exception 'Ce ciel est complet';
  end if;
  if (select count(*) from public.stars where sky_id = v_sky.id and created_by = v_client_hash) >= 12 then
    raise exception 'Tu as déjà accroché 12 étoiles dans ce ciel';
  end if;

  v_unlock := public._unlock_time(v_sky.mode, v_sky.timezone, p_slot);

  -- Réservation atomique de la case : un conflit renvoie une erreur explicite.
  insert into public.stars (
    sky_id, slot, author_name, anonymous, unlock_at, created_by
  ) values (
    v_sky.id,
    p_slot,
    case when coalesce(p_anonymous, false) then 'Anonyme' else trim(p_author_name) end,
    coalesce(p_anonymous, false),
    v_unlock,
    v_client_hash
  )
  on conflict (sky_id, slot) do nothing
  returning id into v_star_id;

  if v_star_id is null then
    raise exception 'Cette case est déjà prise';
  end if;

  insert into public.star_contents (star_id, body, media_kind, media_mime, media_data, song_url)
  values (v_star_id, trim(p_body), p_media_kind, p_media_mime, p_media_data, p_song_url);

  return v_star_id;
end
$fn$;

create or replace function public.recover_sky(p_code text, p_owner_token text)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_id uuid;
begin
  if p_code !~ '^[A-HJ-NP-Z2-9]{8}$' or p_owner_token is null then
    raise exception 'Code ou clé de récupération invalide';
  end if;
  perform public._rl_check('recover:' || encode(extensions.digest(coalesce(p_code, ''), 'sha256'), 'hex'), 20, 900);

  select id into v_id from public.skies
  where code = p_code
    and owner_token_hash = encode(extensions.digest(p_owner_token, 'sha256'), 'hex');

  if v_id is null then
    raise exception 'Code ou clé de récupération invalide';
  end if;
  return v_id;
end
$fn$;

create or replace function public.delete_sky(p_code text, p_owner_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  perform public.recover_sky(p_code, p_owner_token);
  delete from public.skies where code = p_code;
  return true;
end
$fn$;

-- Purge manuelle / planifiable par un compte service uniquement.
create or replace function public.purge_expired_skies()
returns int
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_deleted int;
begin
  delete from public.skies
  where unlock_at < make_timestamptz(extract(year from now())::int + 1, 1, 31, 0, 0, 0, timezone);
  get diagnostics v_deleted = row_count;
  delete from public.rate_limits where window_start < now() - interval '1 day';
  return v_deleted;
end
$fn$;

revoke all on function public.create_sky(text, text, text, text, text, text, text) from public;
revoke all on function public.get_sky(text) from public;
revoke all on function public.get_stars(text) from public;
revoke all on function public.seal_star(text, text, boolean, int, text, text, text, text, text, text) from public;
revoke all on function public.recover_sky(text, text) from public;
revoke all on function public.delete_sky(text, text) from public;
revoke all on function public.purge_expired_skies() from public;

grant execute on function public.create_sky(text, text, text, text, text, text, text) to anon, authenticated;
grant execute on function public.get_sky(text) to anon, authenticated;
grant execute on function public.get_stars(text) to anon, authenticated;
grant execute on function public.seal_star(text, text, boolean, int, text, text, text, text, text, text) to anon, authenticated;
grant execute on function public.recover_sky(text, text) to anon, authenticated;
grant execute on function public.delete_sky(text, text) to anon, authenticated;

-- Supabase accorde automatiquement EXECUTE aux nouveaux objets de public via event trigger :
-- on retire explicitement tout accès aux helpers internes et à la purge.
revoke all on function public._rl_check(text, int, int) from anon, authenticated;
revoke all on function public._valid_media(text, text, text, text) from anon, authenticated;
revoke all on function public._unlock_time(text, text, int) from anon, authenticated;
revoke all on function public.purge_expired_skies() from anon, authenticated;
