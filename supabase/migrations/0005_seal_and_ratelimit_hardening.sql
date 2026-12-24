-- Durcissement suite à l'audit de sécurité :
--   1. Délai de scellé minimal d'une heure : empêche de choisir un fuseau
--      horaire où minuit est déjà passé pour ouvrir un vœu immédiatement.
--   2. Empreinte IP robuste : l'en-tête x-forwarded-for fourni par le client
--      ne peut plus être falsifié en prenant son premier élément ; on privilégie
--      les en-têtes posés par le bord (cf-connecting-ip, true-client-ip),
--      sinon le dernier élément de x-forwarded-for (ajouté par le proxy).
--   3. Révocation des fonctions publiques héritées de l'ancien MVP « wishes ».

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
      v_target := now();
    else
      v_year := v_year + 1;
      v_month := 1;
      v_day := 1;
      v_target := make_timestamptz(v_year, v_month, v_day, 0, 0, 0, p_timezone);
    end if;
  else
    raise exception 'Rituel invalide';
  end if;

  if p_mode <> 'newyear' then
    v_target := make_timestamptz(v_year, v_month, v_day, 0, 0, 0, p_timezone);
  end if;

  -- Un vœu reste scellé au moins une heure, même si l'heure choisie est déjà passée.
  return greatest(v_target, now() + interval '1 hour');
end
$fn$;

create or replace function public._client_ip_hash()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_headers jsonb;
  v_ip text;
  v_xff text;
  v_salt text;
begin
  v_headers := nullif(current_setting('request.headers', true), '')::jsonb;
  if v_headers is null then
    return null;
  end if;

  -- En-têtes définis par le bord (Cloudflare) : le client ne peut pas les forger.
  v_ip := nullif(btrim(coalesce(v_headers ->> 'cf-connecting-ip', v_headers ->> 'true-client-ip')), '');
  if v_ip is null then
    -- Le proxy ajoute l'IP réelle en fin de liste ; le premier élément est
    -- contrôlé par le client et n'est donc jamais utilisé.
    v_xff := nullif(btrim(coalesce(v_headers ->> 'x-forwarded-for', '')), '');
    if v_xff is not null then
      v_ip := nullif(btrim(split_part(v_xff, ',', array_length(string_to_array(v_xff, ','), 1))), '');
    end if;
  end if;

  if v_ip is null or char_length(v_ip) > 64 or v_ip ~ '[[:space:]]' then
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

revoke all on function public._unlock_time(text, text, int) from public, anon, authenticated;
revoke all on function public._client_ip_hash() from public, anon, authenticated;

-- Ancien MVP « wishes » : plus aucune fonction callable publiquement.
revoke all on function public.get_wish(text) from public, anon, authenticated;
revoke all on function public.create_wish(text, text, text, text, text, text, timestamptz) from public, anon, authenticated;

notify pgrst, 'reload schema';
