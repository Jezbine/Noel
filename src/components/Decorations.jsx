// Décor d'ambiance uniquement : ciel étoilé, étoiles filantes et silhouette
// de sapins. Aucun sticker ni illustration plaquée ; rien n'emporter l'attention
// du contenu au premier plan.
export default function Decorations({ occasion = 'christmas', litCount = 0 }) {
  const stars = Array.from({ length: 44 }, (_, index) => index)

  return (
    <div className="decorations" aria-hidden="true">
      {stars.map((index) => (
        <i
          className={`spark ${index < litCount ? 'lit' : ''}`}
          key={index}
          style={{ '--n': index }}
        />
      ))}

      {[0, 1, 2, 3].map((index) => (
        <span className="shooting-star" key={index} style={{ '--i': index }} />
      ))}

      {occasion === 'christmas' ? (
        <div className="forest-silhouette">
          <svg viewBox="0 0 1440 280" preserveAspectRatio="xMidYMax slice" xmlns="http://www.w3.org/2000/svg">
            <defs>
              <linearGradient id="pine-haze" x1="0" y1="0" x2="0" y2="1">
                <stop stopColor="#14303b" stopOpacity="0.5" />
                <stop offset="1" stopColor="#050a18" stopOpacity="0.95" />
              </linearGradient>
              <g id="pine">
                <path d="M0 0 -30 58 -16 58 -42 116 -24 116 -54 180 54 180 24 116 42 116 16 58 30 58Z" />
                <rect x="-5" y="180" width="10" height="30" />
              </g>
            </defs>
            <g fill="url(#pine-haze)">
              <use href="#pine" transform="translate(70 72) scale(0.85)" />
              <use href="#pine" transform="translate(195 32) scale(1.15)" />
              <use href="#pine" transform="translate(320 84) scale(0.78)" />
              <use href="#pine" transform="translate(455 46) scale(1.05)" />
              <use href="#pine" transform="translate(600 20) scale(1.3)" />
              <use href="#pine" transform="translate(760 62) scale(0.95)" />
              <use href="#pine" transform="translate(900 36) scale(1.18)" />
              <use href="#pine" transform="translate(1050 76) scale(0.82)" />
              <use href="#pine" transform="translate(1190 30) scale(1.22)" />
              <use href="#pine" transform="translate(1350 68) scale(0.92)" />
            </g>
            <circle cx="600" cy="22" r="3" fill="#f5df9c" opacity="0.85" />
          </svg>
        </div>
      ) : (
        <div className="newyear-glow">
          <span /><span /><span />
        </div>
      )}
    </div>
  )
}
