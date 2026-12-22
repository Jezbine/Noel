-- Durcissement complémentaire (appliquer après 0001_sky.sql).
--   1. Limitation de débit par IP (via x-forwarded-for fourni par PostgREST),
--      en plus du hash client : seules des empreintes SHA-256 salées sont stockées.
--   2. Plafond global de tentatives par ciel (anti-flood avec clients jetables).
--   3. Purge opportuniste bornée des ciels expirés (pg_cron indisponible sur ce projet).
--   4. recover_sky déclarée volatile (elle incrémente rate_limits).

create table if not exists public.server_salt (
  id boolean primary key default true check (id),
  value text not null
);

insert into public.server_salt (id, value)
values (true, encode(extensions.gen_random_bytes(24), 'hex'))
on conflict (id) do nothing;

alter table public.server_salt enable row level security;
revoke all on public.server_salt from public, anon, authenticated;

create or replace function public._client_ip_hash()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_headers text;
  v_ip text;
  v_salt text;
begin
  v_headers := current_setting('request.headers', true);
  if v_headers is null or v_headers = '' then
    return null;
  end if;
  v_ip := nullif(btrim(split_part(v_headers::jsonb ->> 'x-forwarded-for', ',', 1)), '');
  if v_ip is null or char_length(v_ip) > 64 then
    return null;
  end if;
  select value into v_salt from public.server_salt where id;
  if v_salt is null then
    return null;
  end if;
  return encode(extensions.digest(v_salt || ':' || v_ip, 'sha256'), 'hex');
exception when others then
  return null;
end
$fn$;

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
  v_ip_hash text;
begin
  v_ip_hash := public._client_ip_hash();
  if v_ip_hash is not null then
    perform public._rl_check('api_ip:' || v_ip_hash, 180, 3600);
  end if;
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
  if v_ip_hash is not null then
    perform public._rl_check('sky_ip:' || v_ip_hash, 20, 3600);
  end if;

  -- Purge opportuniste bornée : aucun pg_cron sur ce projet, seuls les ciels
  -- passés (avant le 31 janvier de l'année suivante) et les vieux compteurs partent.
  delete from public.skies
  where id in (
    select id from public.skies
    where unlock_at < make_timestamptz(extract(year from now())::int + 1, 1, 31, 0, 0, 0, timezone)
    limit 5
  );
  delete from public.rate_limits where window_start < now() - interval '1 day';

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
  v_ip_hash text;
  v_star_id uuid;
  v_unlock timestamptz;
  v_total int;
begin
  v_ip_hash := public._client_ip_hash();
  if v_ip_hash is not null then
    perform public._rl_check('api_ip:' || v_ip_hash, 180, 3600);
  end if;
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

  perform public._rl_check('sky_attempts:' || v_sky.id::text, 120, 3600);
  v_client_hash := encode(extensions.digest(p_client_id, 'sha256'), 'hex');
  perform public._rl_check('star:' || v_client_hash, 20, 3600);
  if v_ip_hash is not null then
    perform public._rl_check('star_ip:' || v_ip_hash, 60, 3600);
  end if;

  if v_sky.mode = 'advent' and (p_slot is null or p_slot not between 1 and 24) then
    raise exception 'Choisis une case du 1er au 24 décembre';
  end if;
  if v_sky.mode = 'midnight' and p_slot is not null then
    raise exception 'Aucune case à choisir dans ce rituel';
  end if;

  perform public._valid_media(p_media_kind, p_media_mime, p_media_data, p_song_url);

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
volatile
security definer
set search_path = ''
as $fn$
declare
  v_id uuid;
  v_ip_hash text;
begin
  v_ip_hash := public._client_ip_hash();
  if v_ip_hash is not null then
    perform public._rl_check('api_ip:' || v_ip_hash, 180, 3600);
    perform public._rl_check('recover_ip:' || v_ip_hash, 60, 900);
  end if;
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

-- Supabase accorde automatiquement EXECUTE aux nouveaux objets de public :
-- le helper IP reste strictement interne.
revoke all on function public._client_ip_hash() from public, anon, authenticated;

grant execute on function public.create_sky(text, text, text, text, text, text, text) to anon, authenticated;
grant execute on function public.seal_star(text, text, boolean, int, text, text, text, text, text, text) to anon, authenticated;
grant execute on function public.recover_sky(text, text) to anon, authenticated;

notify pgrst, 'reload schema';
