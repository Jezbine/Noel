import { MoonStar, Music } from 'lucide-react'

// Porte d'entrée unique : le premier appui (autorisé par les navigateurs)
// lance la musique au même instant où la page se révèle.
export default function EntryGate({ onEnter, hasWish }) {
  return (
    <div
      className="entry-gate"
      onClick={onEnter}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onEnter()
        }
      }}
      role="button"
      tabIndex={0}
      aria-label="Ouvrir la page avec la musique"
    >
      <div className="entry-card">
        <span className="eyebrow">Noël & Nouvel An · sans compte</span>
        <div className="entry-seal" aria-hidden="true"><MoonStar size={44} /></div>
        <h1>{hasWish ? 'Un vœu t’attend.' : 'Un ciel de mots t’attend.'}</h1>
        <p>Un seul appui pour ouvrir la page… et la musique commence en même temps.</p>
        <button
          className="primary"
          type="button"
          onClick={(event) => {
            event.stopPropagation()
            onEnter()
          }}
        >
          <Music size={18} /> Entrer avec la musique
        </button>
        <small>Aucune inscription · aucune appli</small>
      </div>
    </div>
  )
}
