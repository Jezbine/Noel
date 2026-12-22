export function localTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Paris'
  } catch {
    return 'Europe/Paris'
  }
}

export function formatUnlock(iso, timezone = 'Europe/Paris') {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      timeZone: timezone,
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date)
  } catch {
    return date.toLocaleString('fr-FR')
  }
}

export function countdownParts(target, now = Date.now()) {
  const left = Math.max(0, new Date(target).getTime() - now)
  return [
    ['jours', Math.floor(left / 86400000)],
    ['heures', Math.floor((left / 3600000) % 24)],
    ['minutes', Math.floor((left / 60000) % 60)],
    ['secondes', Math.floor((left / 1000) % 60)],
  ]
}

