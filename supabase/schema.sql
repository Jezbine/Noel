-- HISTORIQUE (MVP « wishes ») — ne pas exécuter pour un nouveau déploiement.
-- Le schéma actuel est défini par supabase/migrations/0001_sky.sql, 0002_hardening.sql
-- et 0003_persistent_ratelimit.sql ; ce fichier ne documente que la migration
-- initiale de l'ancienne table public.wishes, conservée en base mais inutilisée.

-- Run in Supabase SQL Editor. Migrates the original public.wishes table in place.

create table if not exists public.wishes (
  slug text primary key,
  occasion text not null check (occasion in ('christmas', 'newyear')),
  theme text not null default 'midnight',
  recipient_name text not null,
  reveal_at timestamptz not null,
  created_at timestamptz not null default now()
);

alter table public.wishes add column if not exists occasion text;
alter table public.wishes add column if not exists theme text not null default 'midnight';
alter table public.wishes add column if not exists recipient_name text;
alter table public.wishes add column if not exists reveal_at timestamptz;
alter table public.wishes add column if not exists created_at timestamptz not null default now();

create table if not exists public.wish_contents (
  slug text primary key references public.wishes(slug) on delete cascade,
  message text not null,
  photo_url text
);

do $migration$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'wishes'
      and column_name = 'message'
  ) then
    insert into public.wish_contents (slug, message, photo_url)
    select slug, message, photo_url
    from public.wishes
    on conflict (slug) do nothing;
  end if;
end
$migration$;

alter table public.wishes drop column if exists message;
alter table public.wishes drop column if exists photo_url;

alter table public.wishes enable row level security;
alter table public.wish_contents enable row level security;

drop policy if exists "Anyone can read wishes" on public.wishes;
drop policy if exists "Anyone can create wishes" on public.wishes;
revoke all on public.wishes, public.wish_contents from public, anon, authenticated;

create or replace function public.create_wish(
  p_slug text,
  p_occasion text,
  p_theme text,
  p_recipient_name text,
  p_message text,
  p_photo_url text,
  p_reveal_at timestamptz
)
returns text
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if p_slug is null or p_slug !~ '^[a-z0-9-]{20,40}$' then
    raise exception 'Invalid wish link';
  end if;

  if p_occasion not in ('christmas', 'newyear') then
    raise exception 'Invalid occasion';
  end if;

  if p_theme not in ('midnight', 'gold', 'rose') then
    raise exception 'Invalid theme';
  end if;

  if p_recipient_name is null or char_length(trim(p_recipient_name)) not between 1 and 40 then
    raise exception 'Recipient name must contain 1 to 40 characters';
  end if;

  if p_message is null or char_length(trim(p_message)) not between 1 and 500 then
    raise exception 'Message must contain 1 to 500 characters';
  end if;

  if p_photo_url is not null and char_length(p_photo_url) > 5600000 then
    raise exception 'Photo is too large';
  end if;

  if p_reveal_at is null then
    raise exception 'Reveal date is required';
  end if;

  insert into public.wishes (slug, occasion, theme, recipient_name, reveal_at)
  values (p_slug, p_occasion, p_theme, trim(p_recipient_name), p_reveal_at);

  insert into public.wish_contents (slug, message, photo_url)
  values (p_slug, trim(p_message), p_photo_url);

  return p_slug;
end
$function$;

create or replace function public.get_wish(p_slug text)
returns table (
  slug text,
  occasion text,
  theme text,
  recipient_name text,
  reveal_at timestamptz,
  message text,
  photo_url text
)
language sql
stable
security definer
set search_path = ''
as $function$
  select
    w.slug,
    w.occasion,
    w.theme,
    w.recipient_name,
    w.reveal_at,
    case when w.reveal_at <= pg_catalog.now() then c.message end,
    case when w.reveal_at <= pg_catalog.now() then c.photo_url end
  from public.wishes as w
  left join public.wish_contents as c on c.slug = w.slug
  where w.slug = p_slug
$function$;

revoke all on function public.create_wish(text, text, text, text, text, text, timestamptz) from public;
grant execute on function public.create_wish(text, text, text, text, text, text, timestamptz) to anon, authenticated;
revoke all on function public.get_wish(text) from public;
grant execute on function public.get_wish(text) to anon, authenticated;
