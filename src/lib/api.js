import { supabase } from './supabase'
import { getClientId } from './security'

function db() {
  if (!supabase) {
    throw new Error('Supabase n’est pas configuré (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY).')
  }
  return supabase
}

async function call(name, params) {
  const { data, error } = await db().rpc(name, params)
  if (error) throw new Error(error.message)
  // Les écritures renvoient { ok, id } ou { ok: false, error } :
  // les compteurs de limitation de débit sont conservés même sur erreur métier.
  if (data && typeof data === 'object' && !Array.isArray(data) && 'ok' in data) {
    if (!data.ok) throw new Error(data.error || 'Action refusée')
    return data.id ?? true
  }
  return data
}

export function createSky({ code, ownerToken, recipientName, mode, theme, timezone }) {
  return call('create_sky', {
    p_code: code,
    p_owner_token: ownerToken,
    p_recipient_name: recipientName,
    p_mode: mode,
    p_theme: theme,
    p_timezone: timezone,
    p_client_id: getClientId(),
  })
}

export async function getSky(code) {
  const rows = await call('get_sky', { p_code: code })
  return rows?.[0] || null
}

export function getStars(code) {
  return call('get_stars', { p_code: code }) || []
}

export function sealStar({ code, authorName, anonymous, slot, body, mediaKind, mediaMime, mediaData, songUrl }) {
  return call('seal_star', {
    p_code: code,
    p_author_name: authorName,
    p_anonymous: Boolean(anonymous),
    p_slot: slot ?? null,
    p_body: body,
    p_media_kind: mediaKind ?? null,
    p_media_mime: mediaMime ?? null,
    p_media_data: mediaData ?? null,
    p_song_url: songUrl ?? null,
    p_client_id: getClientId(),
  })
}

export function recoverSky(code, ownerToken) {
  return call('recover_sky', { p_code: code, p_owner_token: ownerToken })
}

export function deleteSky(code, ownerToken) {
  return call('delete_sky', { p_code: code, p_owner_token: ownerToken })
}
