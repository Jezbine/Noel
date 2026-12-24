import { buildUrl } from './security'
import { formatUnlock } from './time'

export function skyShareUrl(code) {
  return buildUrl({ code })
}

export function ownerRecoveryUrl(code, token) {
  return buildUrl({ code, token })
}

function shareCopy(mode) {
  if (mode === 'newyear') {
    return { deadline: 'le Nouvel An', opening: 'Tout s’ouvrira le 1er janvier à minuit. 🎆' }
  }
  if (mode === 'advent') {
    return { deadline: 'Noël', opening: 'Les étoiles s’ouvriront selon leur jour choisi. 🎄' }
  }
  return { deadline: 'Noël', opening: 'Tout s’ouvrira le 25 décembre à minuit. 🎄' }
}

export function whatsappShareUrl(code, recipientName, mode = 'midnight') {
  const { deadline, opening } = shareCopy(mode)
  const text = `✨ Un ciel de messages scellés pour ${recipientName} !\n\nAccroche ton étoile secrète avant ${deadline} avec le code ${code} :\n${skyShareUrl(code)}\n\n${opening}`
  return `https://wa.me/?text=${encodeURIComponent(text)}`
}

export function whatsappWishUrl(code, mode = 'midnight') {
  const { opening } = shareCopy(mode)
  const text = `✨ Un vœu scellé t’attend !\n\nOuvre-le ici :\n${skyShareUrl(code)}\n\n${opening}`
  return `https://wa.me/?text=${encodeURIComponent(text)}`
}

export async function qrDataUrl(url) {
  const { default: QRCode } = await import('qrcode')
  return QRCode.toDataURL(url, {
    width: 480,
    margin: 1,
    color: { dark: '#080d20', light: '#f8f5e9' },
    errorCorrectionLevel: 'M',
  })
}

export async function downloadStoryCard({ code, recipientName, unlockAt, timezone, mode = 'midnight' }) {
  const width = 1080
  const height = 1920
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return false

  const bg = ctx.createLinearGradient(0, 0, width, height)
  bg.addColorStop(0, '#080d20')
  bg.addColorStop(0.55, '#141d45')
  bg.addColorStop(1, '#090c1c')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, width, height)

  // Étoiles décoratives
  for (let i = 0; i < 90; i += 1) {
    const x = (i * 197) % width
    const y = (i * 353) % height
    const r = (i % 3) + 1
    ctx.fillStyle = `rgba(248, 245, 233, ${0.2 + (i % 5) * 0.12})`
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }

  ctx.textAlign = 'center'
  ctx.fillStyle = '#f1c85b'
  ctx.font = '600 42px "DM Sans", sans-serif'
  ctx.fillText('UN CIEL DE MOTS SCELLÉS', width / 2, 240)

  ctx.fillStyle = '#f8f5e9'
  ctx.font = 'italic 600 104px "Cormorant Garamond", Georgia, serif'
  ctx.fillText('Pour', width / 2, 420)
  ctx.fillText(recipientName.slice(0, 24), width / 2, 550)

  ctx.fillStyle = 'rgba(248, 245, 233, 0.82)'
  ctx.font = '500 36px "DM Sans", sans-serif'
  const eventCopy = mode === 'newyear'
    ? ['Écris ton étoile secrète avant le Nouvel An', 'Tout s’ouvre le 1er janvier.']
    : mode === 'advent'
      ? ['Écris ton étoile secrète avant Noël', 'Chaque étoile s’ouvre le jour choisi.']
      : ['Écris ton étoile secrète avant Noël', 'Tout s’ouvre le 25 décembre.']
  ctx.fillText(eventCopy[0], width / 2, 720)
  ctx.fillText(eventCopy[1], width / 2, 780)

  // Code mis en avant
  ctx.fillStyle = 'rgba(241, 200, 91, 0.12)'
  ctx.strokeStyle = 'rgba(241, 200, 91, 0.65)'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.roundRect(190, 900, 700, 210, 28)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#f1c85b'
  ctx.font = '700 34px "DM Sans", sans-serif'
  ctx.fillText('CODE DU CIEL', width / 2, 970)
  ctx.fillStyle = '#f8f5e9'
  ctx.font = '700 84px "DM Sans", monospace'
  ctx.fillText(code, width / 2, 1070)

  const qr = new Image()
  qr.src = await qrDataUrl(skyShareUrl(code))
  await new Promise((resolve, reject) => {
    qr.onload = resolve
    qr.onerror = reject
  })
  ctx.fillStyle = '#f8f5e9'
  ctx.beginPath()
  ctx.roundRect(360, 1210, 360, 360, 24)
  ctx.fill()
  ctx.drawImage(qr, 380, 1230, 320, 320)

  ctx.fillStyle = 'rgba(248, 245, 233, 0.7)'
  ctx.font = '500 28px "DM Sans", sans-serif'
  ctx.fillText(unlockAt ? `Ouverture : ${formatUnlock(unlockAt, timezone)}` : 'Ouverture à la date indiquée', width / 2, 1660)
  ctx.fillText('Ou scanne le QR code pour accrocher ton étoile', width / 2, 1720)

  downloadUrl(canvas.toDataURL('image/png'), `ciel-${code}.png`)
  return true
}

function downloadUrl(href, filename, revoke = false) {
  const link = document.createElement('a')
  link.href = href
  link.download = filename
  link.style.display = 'none'
  document.body.appendChild(link)
  link.click()
  link.remove()
  if (revoke) window.setTimeout(() => URL.revokeObjectURL(href), 1000)
}

export function downloadIcs({ code, recipientName, unlockAt }) {
  const start = new Date(unlockAt)
  if (Number.isNaN(start.getTime())) return false
  const stamp = (date) => date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const end = new Date(start.getTime() + 3600000)
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Noel//Ciel scelle//FR',
    'BEGIN:VEVENT',
    `UID:ciel-${code}@noel.local`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:Ouverture du ciel de ${recipientName.replace(/[,;\\]/g, '')}`,
    `DESCRIPTION:Code du ciel : ${code}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT2H',
    'ACTION:DISPLAY',
    'DESCRIPTION: Les étoiles vont s’ouvrir !',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ]
  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' })
  downloadUrl(URL.createObjectURL(blob), `ciel-${code}.ics`, true)
  return true
}
