import { useEffect, useState } from 'react'
import { CalendarPlus, Check, Copy, Download, Image as ImageIcon, MessageCircle, QrCode, ShieldCheck } from 'lucide-react'
import { downloadIcs, downloadStoryCard, ownerRecoveryUrl, qrDataUrl, skyShareUrl, whatsappShareUrl } from '../lib/share'

export default function ShareKit({ sky, ownerToken = '' }) {
  const [copied, setCopied] = useState('')
  const [qr, setQr] = useState('')
  const [qrError, setQrError] = useState('')
  const [shareError, setShareError] = useState('')
  const [busy, setBusy] = useState('')

  useEffect(() => {
    let active = true
    setQrError('')
    qrDataUrl(skyShareUrl(sky.code)).then((url) => {
      if (active) setQr(url)
    }).catch((error) => {
      if (active) setQrError(error.message || 'La création du QR code a échoué.')
    })
    return () => { active = false }
  }, [sky.code])

  async function copy(value, key) {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(key)
      window.setTimeout(() => setCopied(''), 1800)
    } catch {
      setShareError('Copie impossible : sélectionne le texte manuellement.')
    }
  }

  async function story() {
    setBusy('story')
    setShareError('')
    try {
      const downloaded = await downloadStoryCard({
        code: sky.code,
        recipientName: sky.recipient_name,
        unlockAt: sky.unlock_at,
        timezone: sky.timezone,
        mode: sky.mode,
      })
      if (!downloaded) setShareError('La carte Story ne peut pas être créée sur cet appareil.')
    } catch (error) {
      setShareError(error.message || 'La création de la carte Story a échoué.')
    } finally {
      setBusy('')
    }
  }

  return (
    <div className="share-kit">
      <div className="share-code">
        <span className="eyebrow">Code du ciel</span>
        <div className="code-row">
          <strong>{sky.code}</strong>
          <button type="button" className="secondary small" onClick={() => copy(sky.code, 'code')}>
            {copied === 'code' ? <Check size={16} /> : <Copy size={16} />}
            {copied === 'code' ? 'Copié' : 'Copier'}
          </button>
        </div>
        <p className="hint">À transmettre par message : les proches entrent ce code ou ouvrent le lien, sans créer de compte.</p>
      </div>

      <div className="share-link">
        <button type="button" className="secondary small" onClick={() => copy(skyShareUrl(sky.code), 'link')}>
          {copied === 'link' ? <Check size={16} /> : <Copy size={16} />}
          {copied === 'link' ? 'Lien copié' : 'Copier le lien'}
        </button>
        <a className="secondary small" href={whatsappShareUrl(sky.code, sky.recipient_name, sky.mode)} target="_blank" rel="noopener noreferrer">
          <MessageCircle size={16} /> WhatsApp
        </a>
        <button type="button" className="secondary small" onClick={story} disabled={busy === 'story'}>
          <ImageIcon size={16} /> {busy === 'story' ? 'Création…' : 'Carte Story 9:16'}
        </button>
        <button type="button" className="secondary small" onClick={() => downloadIcs({
          code: sky.code,
          recipientName: sky.recipient_name,
          unlockAt: sky.unlock_at,
        })}>
          <CalendarPlus size={16} /> Rappel agenda
        </button>
      </div>

      {(qrError || shareError) && (
        <p className="form-error" role="alert">{qrError || shareError}</p>
      )}

      {qr && (
        <div className="qr-box">
          <img src={qr} alt={`QR code du ciel ${sky.code}`} />
          <a className="secondary small" href={qr} download={`qr-ciel-${sky.code}.png`}>
            <QrCode size={16} /> Télécharger le QR
          </a>
        </div>
      )}

      {ownerToken && (
        <div className="recovery-box">
          <span className="eyebrow"><ShieldCheck size={15} /> Lien de récupération privé</span>
          <p>Garde ce lien dans un endroit sûr : il contient ta clé dans le fragment <code>#k=</code>, jamais envoyée au serveur. Quiconque le possède peut supprimer le ciel.</p>
          <button type="button" className="secondary small" onClick={() => copy(ownerRecoveryUrl(sky.code, ownerToken), 'recovery')}>
            {copied === 'recovery' ? <Check size={16} /> : <Download size={16} />}
            {copied === 'recovery' ? 'Lien copié' : 'Copier mon lien privé'}
          </button>
        </div>
      )}
    </div>
  )
}
