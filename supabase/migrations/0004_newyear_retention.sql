-- Add New Year skies and purge seasonal data after January 31 in each sky's timezone.

alter table public.skies drop constraint if exists skies_mode_check;
alter table public.skies
  add constraint skies_mode_check check (mode in ('midnight', 'advent', 'newyear'));

create or replace function public._unlock_time(p_mode text, p_timezone text, p_slot int)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $fn$
declare
  v_local_now timestamp without time zone;
  v_year int;
  v_month int;
  v_day int;
  v_target timestamptz;
begin
  v_local_now := now() at time zone p_timezone;
  v_year := extract(year from v_local_now)::int;

  if p_mode = 'midnight' then
    v_month := 12;
    v_day := 25;
  elsif p_mode = 'advent' then
    v_month := 12;
    v_day := coalesce(p_slot, 1);
  elsif p_mode = 'newyear' then
    if extract(month from v_local_now)::int = 1 and extract(day from v_local_now)::int = 1 then
      return now();
    end if;
    v_year := v_year + 1;
    v_month := 1;
    v_day := 1;
  else
    raise exception 'Rituel invalide';
  end if;

  v_target := make_timestamptz(v_year, v_month, v_day, 0, 0, 0, p_timezone);
  if v_target <= now() then
    return now();
  end if;
  return v_target;
end
$fn$;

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
  if p_mode not in ('midnight', 'advent', 'newyear') or p_theme not in ('midnight', 'gold', 'rose') then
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
    select s.id
    from public.skies as s
    where now() >= make_timestamptz(
      extract(year from now() at time zone s.timezone)::int, 2, 1, 0, 0, 0, s.timezone
    )
      and s.unlock_at < make_timestamptz(
        extract(year from now() at time zone s.timezone)::int, 2, 1, 0, 0, 0, s.timezone
      )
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
  if v_sky.mode in ('midnight', 'newyear') and p_slot is not null then
    raise exception 'Aucune case à choisir pour ce rituel';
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

create or replace function public.purge_expired_skies()
returns int
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_deleted int;
begin
  delete from public.skies as s
  where now() >= make_timestamptz(
    extract(year from now() at time zone s.timezone)::int, 2, 1, 0, 0, 0, s.timezone
  )
    and s.unlock_at < make_timestamptz(
      extract(year from now() at time zone s.timezone)::int, 2, 1, 0, 0, 0, s.timezone
    );
  get diagnostics v_deleted = row_count;

  delete from public.rate_limits where window_start < now() - interval '1 day';
  return v_deleted;
end
$fn$;

revoke all on function public._unlock_time(text, text, int) from public, anon, authenticated;
revoke all on function public._create_sky_inner(text, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public._seal_star_inner(text, text, boolean, int, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.purge_expired_skies() from public, anon, authenticated;

do $schedule$
declare
  v_job_id bigint;
begin
  begin
    execute 'create extension if not exists pg_cron';
  exception
    when feature_not_supported or insufficient_privilege or undefined_file then
      raise notice 'pg_cron could not be enabled; opportunistic cleanup remains active.';
  end;

  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    for v_job_id in select jobid from cron.job where jobname = 'purge-expired-skies'
    loop
      perform cron.unschedule(v_job_id);
    end loop;

    perform cron.schedule(
      'purge-expired-skies',
      '0 3 * * *',
      'select public.purge_expired_skies();'
    );
    raise notice 'Scheduled daily seasonal data purge at 03:00 UTC.';
  else
    raise notice 'pg_cron is not enabled; opportunistic cleanup remains active when a sky is created.';
  end if;
end
$schedule$;

notify pgrst, 'reload schema';
