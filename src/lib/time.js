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

export function nextChristmasUnlock(now = Date.now()) {
  const date = new Date(now)
  const target = new Date(date.getFullYear(), 11, 25)
  return (target.getTime() > now ? target : new Date(now)).toISOString()
}

export function nextNewYearUnlock(now = Date.now()) {
  const date = new Date(now)
  if (date.getMonth() === 0 && date.getDate() === 1) return new Date(now).toISOString()
  return new Date(date.getFullYear() + 1, 0, 1).toISOString()
}

export function nextCelebration(now = Date.now()) {
  const year = new Date(now).getFullYear()
  const newYear = new Date(year, 0, 1)
  if (newYear.getTime() > now) {
    return { label: 'Nouvel An', target: newYear.toISOString() }
  }

  const christmas = new Date(year, 11, 25)
  if (christmas.getTime() > now) {
    return { label: 'Noël', target: christmas.toISOString() }
  }

  return { label: 'Nouvel An', target: new Date(year + 1, 0, 1).toISOString() }
}
