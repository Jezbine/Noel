import { useEffect, useState } from 'react'
import { countdownParts, nextCelebration } from '../lib/time'

export default function Countdown({ target }) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  const units = countdownParts(target, now)

  return (
    <div className="countdown" aria-label="Compte à rebours">
      {units.map(([label, value]) => (
        <div className="countdown-unit" key={label}>
          <strong>{String(value).padStart(2, '0')}</strong>
          <span>{label}</span>
        </div>
      ))}
    </div>
  )
}

export function NextCelebrationCountdown() {
  const [now, setNow] = useState(() => Date.now())
  const celebration = nextCelebration(now)

  useEffect(() => {
    const delay = Math.max(new Date(celebration.target).getTime() - Date.now() + 1000, 1000)
    const timer = window.setTimeout(() => setNow(Date.now()), delay)
    return () => window.clearTimeout(timer)
  }, [celebration.target])

  return (
    <>
      <span>{celebration.label} arrive dans</span>
      <Countdown target={celebration.target} />
    </>
  )
}
