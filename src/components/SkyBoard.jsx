import { LockKeyhole, Music2, Sparkles } from 'lucide-react'
import { formatUnlock } from '../lib/time'

export default function SkyBoard({ sky, stars }) {
  const isAdvent = sky.mode === 'advent'
  const isNewYear = sky.mode === 'newyear'
  const revealed = stars.filter((star) => star.revealed).length
  const bySlot = new Map(stars.map((star) => [star.slot, star]))
  const cells = isAdvent ? Array.from({ length: 24 }, (_, i) => bySlot.get(i + 1) || { slot: i + 1, empty: true }) : stars

  return (
    <section className="sky-section">
      <div className="sky-heading">
        <span className="eyebrow">
          {isAdvent ? 'Calendrier de l’avent' : isNewYear ? 'Réveillon du Nouvel An' : 'La nuit du 24'}
        </span>
        <h2>{revealed} étoile{revealed > 1 ? 's' : ''} allumée{revealed > 1 ? 's' : ''} sur {isAdvent ? '24' : stars.length}</h2>
      </div>

      <div className={`star-grid ${isAdvent ? 'advent-grid' : 'midnight-grid'}`}>
        {cells.map((star, index) => {
          if (star.empty) {
            return (
              <div className="star-card empty" key={`empty-${star.slot}`}>
                <span className="star-slot">{star.slot} déc.</span>
                <Sparkles size={22} />
                <small>Place libre</small>
              </div>
            )
          }

          const open = Boolean(star.revealed)
          return (
            <article className={`star-card ${open ? 'open' : 'sealed'}`} key={star.id || index}>
              <div className="star-meta">
                {star.slot ? <span className="star-slot">{star.slot} déc.</span> : <span className="star-slot">Étoile</span>}
                <strong>{star.anonymous ? 'Anonyme' : star.author_name}</strong>
              </div>

              {open ? (
                <div className="star-content">
                  <p>{star.body}</p>
                  {star.media_kind === 'image' && star.media_mime && star.media_data && (
                    <img
                      className="star-photo"
                      src={`data:${star.media_mime};base64,${star.media_data}`}
                      alt={`Souvenir de ${star.anonymous ? 'un proche' : star.author_name}`}
                    />
                  )}
                  {star.media_kind === 'audio' && star.media_mime && star.media_data && (
                    <audio controls src={`data:${star.media_mime};base64,${star.media_data}`} />
                  )}
                  {star.media_kind === 'song' && star.song_url && (
                    <a className="song-link" href={star.song_url} target="_blank" rel="noopener noreferrer">
                      <Music2 size={16} /> Écouter la chanson
                    </a>
                  )}
                </div>
              ) : (
                <div className="star-locked">
                  <LockKeyhole size={20} />
                  <small>S’ouvre le {formatUnlock(star.unlock_at, sky.timezone)}</small>
                </div>
              )}
            </article>
          )
        })}
      </div>
    </section>
  )
}
