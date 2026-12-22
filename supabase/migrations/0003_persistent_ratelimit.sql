-- Correction de sécurité : les compteurs de limitation de débit doivent survivre
-- aux erreurs de validation (sinon un attaquant peut tester des codes/médias
-- indéfiniment sans jamais épuiser son quota, l'exception annulant l'insert
-- dans rate_limits).
--
-- Les fonctions exposées font donc les vérifications de débit AVANT un bloc
-- BEGIN ... EXCEPTION, puis délèguent la validation/écriture à une fonction
-- interne : l'exception est capturée et renvoyée sous forme de JSON
-- { ok: false, error: "..." }, ce qui conserve les compteurs déjà incrémentés.

drop function if exists public.create_sky(text, text, text, text, text, text, text);
drop function if exists public.seal_star(text, text, boolean, int, text, text, text, text, text, text);
drop function if exists public.recover_sky(text, text);
drop function if exists public.delete_sky(text, text);

create or replace function public._create_sky_inner(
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
    encode(extensions.digest(p_client_id, 'sha256'), 'hex')
  )
  returning id into v_id;

  return v_id;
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
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_ip_hash text := public._client_ip_hash();
  v_id uuid;
begin
  begin
    if v_ip_hash is not null then
      perform public._rl_check('api_ip:' || v_ip_hash, 180, 3600);
    end if;
    perform public._rl_check('sky:' || encode(extensions.digest(coalesce(p_client_id, ''), 'sha256'), 'hex'), 10, 3600);
    if v_ip_hash is not null then
      perform public._rl_check('sky_ip:' || v_ip_hash, 20, 3600);
    end if;
  exception when others then
    return jsonb_build_object('ok', false, 'error', sqlerrm);
  end;

  begin
    v_id := public._create_sky_inner(
      p_code, p_owner_token, p_recipient_name, p_mode, p_theme, p_timezone, p_client_id
    );
    return jsonb_build_object('ok', true, 'id', v_id);
  exception when others then
    return jsonb_build_object('ok', false, 'error', sqlerrm);
  end;
end
$fn$;

create or replace function public._seal_star_inner(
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
  select count(*) into v_total from public.stars where sky_id = v_sky.id;
  if v_total >= 100 then
    raise exception 'Ce ciel est complet';
  end if;
  if (select count(*) from public.stars where sky_id = v_sky.id and created_by = v_client_hash) >= 12 then
    raise exception 'Tu as déjà accroché 12 étoiles dans ce ciel';
  end if;

  v_unlock := public._unlock_time(v_sky.mode, v_sky.timezone, p_slot);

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
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_ip_hash text := public._client_ip_hash();
  v_client_hash text := encode(extensions.digest(coalesce(p_client_id, ''), 'sha256'), 'hex');
  v_sky_id uuid;
  v_id uuid;
begin
  begin
    if v_ip_hash is not null then
      perform public._rl_check('api_ip:' || v_ip_hash, 180, 3600);
    end if;
    perform public._rl_check('star:' || v_client_hash, 20, 3600);
    if v_ip_hash is not null then
      perform public._rl_check('star_ip:' || v_ip_hash, 60, 3600);
    end if;
    select id into v_sky_id from public.skies where code = p_code;
    if v_sky_id is not null then
      perform public._rl_check('sky_attempts:' || v_sky_id::text, 120, 3600);
    end if;
  exception when others then
    return jsonb_build_object('ok', false, 'error', sqlerrm);
  end;

  begin
    v_id := public._seal_star_inner(
      p_code, p_author_name, p_anonymous, p_slot, p_body,
      p_media_kind, p_media_mime, p_media_data, p_song_url, p_client_id
    );
    return jsonb_build_object('ok', true, 'id', v_id);
  exception when others then
    return jsonb_build_object('ok', false, 'error', sqlerrm);
  end;
end
$fn$;

create or replace function public._recover_sky_inner(p_code text, p_owner_token text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $fn$
declare
  v_id uuid;
begin
  if p_code !~ '^[A-HJ-NP-Z2-9]{8}$' or p_owner_token is null then
    raise exception 'Code ou clé de récupération invalide';
  end if;
  select id into v_id from public.skies
  where code = p_code
    and owner_token_hash = encode(extensions.digest(p_owner_token, 'sha256'), 'hex');
  if v_id is null then
    raise exception 'Code ou clé de récupération invalide';
  end if;
  return v_id;
end
$fn$;

create or replace function public.recover_sky(p_code text, p_owner_token text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $fn$
declare
  v_ip_hash text := public._client_ip_hash();
  v_id uuid;
begin
  begin
    if v_ip_hash is not null then
      perform public._rl_check('api_ip:' || v_ip_hash, 180, 3600);
      perform public._rl_check('recover_ip:' || v_ip_hash, 60, 900);
    end if;
    perform public._rl_check('recover:' || encode(extensions.digest(coalesce(p_code, ''), 'sha256'), 'hex'), 20, 900);
  exception when others then
    return jsonb_build_object('ok', false, 'error', sqlerrm);
  end;

  begin
    v_id := public._recover_sky_inner(p_code, p_owner_token);
    return jsonb_build_object('ok', true, 'id', v_id);
  exception when others then
    return jsonb_build_object('ok', false, 'error', sqlerrm);
  end;
end
$fn$;

create or replace function public.delete_sky(p_code text, p_owner_token text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $fn$
declare
  v_ip_hash text := public._client_ip_hash();
begin
  begin
    if v_ip_hash is not null then
      perform public._rl_check('api_ip:' || v_ip_hash, 180, 3600);
      perform public._rl_check('recover_ip:' || v_ip_hash, 60, 900);
    end if;
    perform public._rl_check('recover:' || encode(extensions.digest(coalesce(p_code, ''), 'sha256'), 'hex'), 20, 900);
  exception when others then
    return jsonb_build_object('ok', false, 'error', sqlerrm);
  end;

  begin
    perform public._recover_sky_inner(p_code, p_owner_token);
    delete from public.skies where code = p_code;
    return jsonb_build_object('ok', true);
  exception when others then
    return jsonb_build_object('ok', false, 'error', sqlerrm);
  end;
end
$fn$;

-- Les lectures (get_sky / get_stars) restent des fonctions SQL pures :
-- PostgREST exécute les requêtes GET en transaction read-only, et l'espace
-- des codes (32^8 ≈ 1,1 × 10^12) rend l'énumération impraticable.

-- Supabase accorde automatiquement EXECUTE aux nouveaux objets de public.
revoke all on function public._create_sky_inner(text, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public._seal_star_inner(text, text, boolean, int, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public._recover_sky_inner(text, text) from public, anon, authenticated;

grant execute on function public.create_sky(text, text, text, text, text, text, text) to anon, authenticated;
grant execute on function public.seal_star(text, text, boolean, int, text, text, text, text, text, text) to anon, authenticated;
grant execute on function public.recover_sky(text, text) to anon, authenticated;
grant execute on function public.delete_sky(text, text) to anon, authenticated;

notify pgrst, 'reload schema';
