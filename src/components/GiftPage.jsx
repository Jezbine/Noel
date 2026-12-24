import { Check, Copy, LockKeyhole, MessageCircle, ShieldCheck } from 'lucide-react'
import Countdown from './Countdown'
import StarComposer from './StarComposer'
import { whatsappShareUrl } from '../lib/share'
import { formatUnlock } from '../lib/time'

// Page vue par le destinataire d'un lien : une carte cadeau scellée,
// le compte à rebours, puis le vœu quand l'heure est venue.
export default function GiftPage({
  sky,
  stars,
  wishPrompt,
  setWishPrompt,
  onSealed,
  copiedJoin,
  onCopyLink,
  showOwnerRecover,
  setShowOwnerRecover,
  recoverInput,
  setRecoverInput,
  ownerError,
  onRecover,
}) {
  const isNewYear = sky.mode === 'newyear'
  const revealed = stars.filter((star) => star.revealed)
  const unlockLabel = formatUnlock(sky.unlock_at, sky.timezone)

  return (
    <section className="gift-layout">
      <div className={`panel gift-card ${isNewYear ? 'gift-newyear' : 'gift-christmas'}`}>
        <span className="eyebrow">Un vœu scellé · {isNewYear ? 'Nouvel An' : 'Noël'}</span>
        <div className="gift-seal" aria-hidden="true"><LockKeyhole size={38} /></div>
        <h1>{revealed.length ? 'Ton vœu s’est ouvert.' : 'Un vœu t’attend.'}</h1>
        <p className="gift-subtitle">
          {revealed.length
            ? `Ouvert le ${unlockLabel}.`
            : `Quelqu’un t’a écrit un mot scellé pour ${isNewYear ? 'le Nouvel An' : 'Noël'}. Le texte restera caché jusqu’au ${unlockLabel}.`}
        </p>

        {revealed.length ? (
          <div className="gift-reveal">
            {revealed.map((star, index) => (
              <article className="gift-message" key={star.id || index}>
                <span className="eyebrow">{star.anonymous ? 'Anonyme' : star.author_name}</span>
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
                    Écouter la chanson
                  </a>
                )}
              </article>
            ))}
          </div>
        ) : (
          <Countdown target={sky.unlock_at} />
        )}

        <div className="gift-share">
          <button className="secondary small" type="button" onClick={onCopyLink}>
            {copiedJoin ? <Check size={15} /> : <Copy size={15} />}
            {copiedJoin ? 'Lien copié' : 'Copier'}
          </button>
          <a
            className="primary small"
            href={whatsappShareUrl(sky.code, sky.recipient_name, sky.mode)}
            target="_blank"
            rel="noopener noreferrer"
          >
            <MessageCircle size={15} /> Envoyer sur WhatsApp
          </a>
        </div>
      </div>

      {wishPrompt === 'ask' && (
        <div className="panel gift-invite">
          <span className="eyebrow">À toi aussi</span>
          <h2>Tu veux sceller ton vœu ?</h2>
          <p>Un petit mot secret, ouvert en même temps. Sans compte, sans interruption.</p>
          <div className="wish-ask-actions">
            <button className="primary" type="button" onClick={() => setWishPrompt('write')}>
              <LockKeyhole size={17} /> Oui, écrire mon vœu
            </button>
            <button className="secondary" type="button" onClick={() => setWishPrompt('dismiss')}>Non merci</button>
          </div>
        </div>
      )}

      {wishPrompt === 'write' && (
        <StarComposer sky={sky} stars={stars} onSealed={onSealed} />
      )}

      <div className="owner-recover-wrap">
        <button className="text-button" type="button" onClick={() => setShowOwnerRecover((value) => !value)}>
          {showOwnerRecover ? 'Fermer l’espace organisateur' : 'Je suis l’organisateur de ce ciel'}
        </button>
        {showOwnerRecover && (
          <form className="panel owner-recover" onSubmit={onRecover}>
            <span className="eyebrow"><ShieldCheck size={15} /> Espace organisateur</span>
            <p>Colle ta clé privée (celle qui suit <code>#k=</code> dans ton lien) pour administrer ou supprimer ce ciel.</p>
            <label>
              Clé privée
              <input value={recoverInput} onChange={(event) => setRecoverInput(event.target.value)} autoComplete="off" spellCheck="false" required />
            </label>
            {ownerError && <p className="form-error" role="alert">{ownerError}</p>}
            <button className="secondary small" type="submit">Vérifier ma clé</button>
          </form>
        )}
      </div>
    </section>
  )
}
