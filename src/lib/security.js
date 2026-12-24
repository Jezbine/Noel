// Génération cryptographique des codes et secrets côté navigateur.
// Le code 8 caractères est public ; la clé propriétaire ne quitte jamais
// le fragment (#k=...) de l'URL ni la session de l'onglet, et n'est jamais
// transmise à un tiers ni stockée en clair dans la base distante.

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // 32 symboles, sans 0/O/1/I
const CLIENT_ID_KEY = 'noel:client-id'
const SKIES_KEY = 'noel:skies'
const OWNER_SESSION_KEY = 'noel:owner-token'
let memoryClientId = ''

export function makeCode() {
  const bytes = new Uint8Array(8)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (byte) => ALPHABET[byte % ALPHABET.length]).join('')
}

export function makeOwnerToken() {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  let binary = ''
  bytes.forEach((byte) => { binary += String.fromCharCode(byte) })
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function isValidCode(value) {
  return typeof value === 'string' && /^[A-HJ-NP-Z2-9]{8}$/.test(value)
}

export function isValidOwnerToken(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{32,128}$/.test(value)
}

export function getClientId() {
  if (memoryClientId) return memoryClientId
  try {
    let id = window.localStorage.getItem(CLIENT_ID_KEY)
    if (!id || id.length < 16) {
      id = crypto.randomUUID()
      window.localStorage.setItem(CLIENT_ID_KEY, id)
    }
    memoryClientId = id
    return id
  } catch {
    memoryClientId = crypto.randomUUID()
    return memoryClientId
  }
}

export function readFragmentToken() {
  const raw = window.location.hash.startsWith('#')
    ? window.location.hash.slice(1)
    : ''
  const token = new URLSearchParams(raw).get('k')
  return isValidOwnerToken(token) ? token : ''
}

// Le secret propriétaire reste dans la session de l'onglet (jamais localStorage).
export function rememberOwnerToken(code, token) {
  if (!isValidCode(code) || !isValidOwnerToken(token)) return
  try {
    const current = JSON.parse(window.sessionStorage.getItem(OWNER_SESSION_KEY) || '{}')
    current[code] = token
    window.sessionStorage.setItem(OWNER_SESSION_KEY, JSON.stringify(current))
  } catch {
    // Stockage indisponible : le fragment #k= suffit à récupérer le ciel.
  }
}

export function getRememberedOwnerToken(code) {
  try {
    const current = JSON.parse(window.sessionStorage.getItem(OWNER_SESSION_KEY) || '{}')
    return isValidOwnerToken(current[code]) ? current[code] : ''
  } catch {
    return ''
  }
}

export function forgetOwnerToken(code) {
  try {
    const current = JSON.parse(window.sessionStorage.getItem(OWNER_SESSION_KEY) || '{}')
    delete current[code]
    window.sessionStorage.setItem(OWNER_SESSION_KEY, JSON.stringify(current))
  } catch {
    // Ignorer
  }
}

// « Mes ciels » ne conserve aucune clé secrète : uniquement les métadonnées.
export function listMySkies() {
  try {
    const items = JSON.parse(window.localStorage.getItem(SKIES_KEY) || '[]')
    return Array.isArray(items) ? items : []
  } catch {
    return []
  }
}

export function saveMySky(sky) {
  try {
    const items = listMySkies().filter((item) => item.code !== sky.code)
    items.unshift({
      code: sky.code,
      recipient_name: sky.recipient_name,
      mode: sky.mode,
      theme: sky.theme,
      created_at: sky.created_at || new Date().toISOString(),
    })
    window.localStorage.setItem(SKIES_KEY, JSON.stringify(items.slice(0, 20)))
  } catch {
    // Ignorer
  }
}

export function removeMySky(code) {
  try {
    window.localStorage.setItem(SKIES_KEY, JSON.stringify(listMySkies().filter((item) => item.code !== code)))
  } catch {
    // Ignorer
  }
}

const PATH_CODE = /^\/w\/([A-HJ-NP-Z2-9]{8})\/?$/i

export function parseRoute(href = window.location.href) {
  const url = new URL(href, window.location.origin)
  const match = url.pathname.match(PATH_CODE)
  const queryCode = (url.searchParams.get('code') || '').trim().toUpperCase()
  const code = match ? match[1].toUpperCase() : isValidCode(queryCode) ? queryCode : ''
  return {
    code,
    legacy: !match && Boolean(code),
    view: code ? 'sky' : url.searchParams.get('vue') === 'how' ? 'how' : 'home',
    occasion: url.searchParams.get('fete') === 'janvier' ? 'newyear' : 'christmas',
  }
}

export function buildUrl({ code, token = '', view = '' }) {
  const url = new URL(window.location.origin)
  if (isValidCode(code)) {
    url.pathname = `/w/${code}`
  } else {
    url.pathname = '/'
    if (view) url.searchParams.set('vue', view)
  }
  if (token) url.hash = `k=${token}`
  return url.toString()
}
