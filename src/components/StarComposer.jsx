import { useEffect, useRef, useState } from 'react'
import { Mic, Send, Square } from 'lucide-react'
import { sealStar } from '../lib/api'

const MAX_BINARY = 2 * 1024 * 1024

function stripDataUrl(value) {
  const index = value.indexOf(',')
  return index >= 0 ? value.slice(index + 1) : value
}

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('Lecture du fichier impossible'))
    reader.readAsDataURL(file)
  })
}

export default function StarComposer({ sky, stars, onSealed }) {
  const [authorName, setAuthorName] = useState('')
  const [anonymous, setAnonymous] = useState(false)
  const [slot, setSlot] = useState('')
  const [body, setBody] = useState('')
  const [kind, setKind] = useState('none')
  const [mediaData, setMediaData] = useState('')
  const [mediaMime, setMediaMime] = useState('')
  const [mediaPreview, setMediaPreview] = useState('')
  const [songUrl, setSongUrl] = useState('')
  const [recording, setRecording] = useState(false)
  const [recordSeconds, setRecordSeconds] = useState(0)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const recorderRef = useRef(null)
  const streamRef = useRef(null)
  const chunksRef = useRef([])
  const timerRef = useRef(0)

  const takenSlots = new Set(stars.map((star) => star.slot).filter(Boolean))
  const isAdvent = sky.mode === 'advent'

  function clearMedia() {
    setMediaData('')
    setMediaMime('')
    setMediaPreview('')
    setSongUrl('')
  }

  function changeKind(next) {
    clearMedia()
    setError('')
    setKind(next)
  }

  function stopRecording() {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop()
    }
    window.clearInterval(timerRef.current)
    setRecording(false)
  }

  useEffect(() => () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop()
    }
    window.clearInterval(timerRef.current)
    streamRef.current?.getTracks().forEach((track) => track.stop())
  }, [])

  async function handleFile(event) {
    const file = event.target.files?.[0]
    if (!file) return
    setError('')
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']
    if (!allowed.includes(file.type)) {
      setError('Formats acceptés : JPEG, PNG, WebP ou GIF.')
      return
    }
    if (file.size > MAX_BINARY) {
      setError('Choisis une image de moins de 2 Mo.')
      return
    }
    try {
      const dataUrl = await readAsDataUrl(file)
      setMediaData(stripDataUrl(dataUrl))
      setMediaMime(file.type)
      setMediaPreview(dataUrl)
    } catch (err) {
      setError(err.message)
    }
  }

  async function startRecording() {
    setError('')
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('L’enregistrement vocal n’est pas disponible sur cet appareil.')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream
      const mime = ['audio/webm', 'audio/ogg', 'audio/mp4'].find((type) => MediaRecorder.isTypeSupported(type)) || ''
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined)
      chunksRef.current = []
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunksRef.current.push(event.data)
      }
      recorder.onstop = async () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || mime || 'audio/webm' })
        stream.getTracks().forEach((track) => track.stop())
        streamRef.current = null
        if (blob.size < 256) {
          setError('Enregistrement trop court.')
          return
        }
        if (blob.size > MAX_BINARY) {
          setError('Enregistrement trop long (20 s maximum).')
          return
        }
        const dataUrl = await readAsDataUrl(blob)
        const actualMime = blob.type.split(';')[0]
        const supported = ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg']
        if (!supported.includes(actualMime)) {
          setError('Format audio non pris en charge par cet appareil.')
          return
        }
        setMediaData(stripDataUrl(dataUrl))
        setMediaMime(actualMime)
        setMediaPreview(dataUrl)
      }
      recorderRef.current = recorder
      recorder.start()
      setRecording(true)
      setRecordSeconds(0)
      timerRef.current = window.setInterval(() => {
        setRecordSeconds((seconds) => {
          if (seconds >= 19) {
            stopRecording()
            return 20
          }
          return seconds + 1
        })
      }, 1000)
    } catch {
      setError('Accès au micro refusé.')
    }
  }

  async function submit(event) {
    event.preventDefault()
    let validationError = ''
    if (!anonymous && !authorName.trim()) {
      setError('Entre ton prénom ou coche « Rester anonyme ».')
      return
    }
    if (!body.trim()) {
      setError('Écris un petit mot avant de sceller ton étoile.')
      return
    }
    if (isAdvent && !slot) {
      setError('Choisis une case libre du 1er au 24 décembre.')
      return
    }
    if (kind === 'photo' && !mediaData) validationError = 'Ajoute une photo.'
    if (kind === 'audio' && !mediaData) validationError = 'Enregistre un message vocal.'
    if (kind === 'song' && !/^https:\/\/.{4,500}$/.test(songUrl.trim())) {
      validationError = 'Entre un lien https:// valide.'
    }
    if (validationError) {
      setError(validationError)
      return
    }

    setError('')
    setSaving(true)
    try {
      await sealStar({
        code: sky.code,
        authorName: anonymous ? 'Anonyme' : authorName.trim(),
        anonymous,
        slot: isAdvent ? Number(slot) : null,
        body: body.trim(),
        mediaKind: kind === 'none' ? null : kind,
        mediaMime: kind === 'photo' || kind === 'audio' ? mediaMime : null,
        mediaData: kind === 'photo' || kind === 'audio' ? mediaData : null,
        songUrl: kind === 'song' ? songUrl.trim() : null,
      })
      setAuthorName('')
      setAnonymous(false)
      setSlot('')
      setBody('')
      changeKind('none')
      onSealed()
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="composer" onSubmit={submit}>
      <span className="eyebrow">Accrocher une étoile</span>
      <h2>Ton mot restera secret jusqu’à l’ouverture</h2>

      <div className="composer-row">
        <label>
          Ton prénom{anonymous ? ' (facultatif)' : ''}
          <input
            value={authorName}
            onChange={(event) => setAuthorName(event.target.value)}
            placeholder={anonymous ? 'Anonyme' : 'Camille'}
            maxLength={30}
            required={!anonymous}
            disabled={anonymous}
          />
        </label>
        <label className="checkbox">
          <input type="checkbox" checked={anonymous} onChange={(event) => setAnonymous(event.target.checked)} />
          Rester anonyme
        </label>
      </div>

      {isAdvent && (
        <label>
          Case du calendrier
          <select value={slot} onChange={(event) => setSlot(event.target.value)} required>
            <option value="">Choisir un jour…</option>
            {Array.from({ length: 24 }, (_, index) => index + 1).map((day) => (
              <option key={day} value={day} disabled={takenSlots.has(day)}>
                {day} décembre{takenSlots.has(day) ? ' — déjà prise' : ''}
              </option>
            ))}
          </select>
        </label>
      )}

      <label>
        Ton message <span className="counter-label">{body.length}/240</span>
        <textarea
          value={body}
          onChange={(event) => setBody(event.target.value)}
          placeholder="Écris quelque chose de doux pour cette personne…"
          maxLength={240}
          rows={4}
          required
        />
      </label>

      <label>
        Ajouter un souvenir (facultatif)
        <div className="kind-tabs">
          {[
            ['none', 'Texte seul'],
            ['photo', 'Photo'],
            ['audio', 'Vocal 20 s'],
            ['song', 'Lien chanson'],
          ].map(([value, label]) => (
            <button
              type="button"
              key={value}
              className={kind === value ? 'active' : ''}
              aria-pressed={kind === value}
              onClick={() => changeKind(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </label>

      {kind === 'photo' && (
        <label>
          Image (JPEG, PNG, WebP, GIF · 2 Mo max)
          <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={handleFile} />
        </label>
      )}

      {kind === 'audio' && (
        <div className="recorder">
          {!recording ? (
            <button type="button" className="secondary" onClick={startRecording}>
              <Mic size={16} /> Enregistrer (20 s max)
            </button>
          ) : (
            <button type="button" className="secondary danger" onClick={stopRecording}>
              <Square size={16} /> Arrêter · {recordSeconds}s
            </button>
          )}
        </div>
      )}

      {kind === 'song' && (
        <label>
          Lien de chanson (https)
          <input type="url" value={songUrl} onChange={(event) => setSongUrl(event.target.value)} placeholder="https://…" />
        </label>
      )}

      {mediaPreview && (kind === 'photo' || kind === 'audio') && (
        <div className="media-preview">
          {kind === 'photo' ? <img src={mediaPreview} alt="Aperçu du souvenir" /> : <audio controls src={mediaPreview} />}
          <button type="button" className="secondary small" onClick={clearMedia}>Retirer</button>
        </div>
      )}

      {error && <p className="form-error" role="alert">{error}</p>}

      <button className="primary" type="submit" disabled={saving}>
        <Send size={18} /> {saving ? 'Scellement…' : 'Sceller mon étoile'}
      </button>
      <p className="hint">Le contenu est stocké dans une table protégée par RLS : l’API ne le renvoie qu’après l’heure d’ouverture calculée par le serveur.</p>
    </form>
  )
}
