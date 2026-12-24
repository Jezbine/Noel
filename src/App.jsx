import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft, Check, Copy, Gift, HelpCircle, LockKeyhole, MoonStar, Music,
  ShieldCheck, Snowflake, Sparkles, Trash2, VolumeX,
} from 'lucide-react'
import { createSky, deleteSky, getSky, getStars, recoverSky, sealStar } from './lib/api'
import {
  buildUrl, forgetOwnerToken, getRememberedOwnerToken, isValidCode,
  listMySkies, makeCode, makeOwnerToken, readFragmentToken, rememberOwnerToken,
  removeMySky, saveMySky,
} from './lib/security'
import {
  formatUnlock, localTimezone, nextChristmasUnlock, nextNewYearUnlock,
} from './lib/time'
import { useMusic } from './lib/music'
import { skyShareUrl, whatsappShareUrl, whatsappWishUrl } from './lib/share'
import Countdown, { NextCelebrationCountdown } from './components/Countdown'
import Decorations from './components/Decorations'
import ShareKit from './components/ShareKit'
import SkyBoard from './components/SkyBoard'
import StarComposer from './components/StarComposer'
import './App.css'

const RITUALS = {
  midnight: {
    label: 'Minuit du 24',
    description: 'Toutes les étoiles s’ouvrent ensemble le 25 décembre à 00:00.',
  },
  advent: {
    label: 'Une étoile par jour',
    description: 'Une case du 1er au 24 décembre, choisie par chaque proche.',
  },
  newyear: {
    label: 'Minuit du 31 décembre',
    description: 'Toutes les étoiles s’ouvrent le 1er janvier à 00:00.',
  },
}

const THEMES = [
  ['midnight', 'Minuit'],
  ['gold', 'Doré'],
  ['rose', 'Rose'],
]

function App() {
  const params = useMemo(() => new URLSearchParams(window.location.search), [])
  const initialCode = (params.get('code') || '').trim().toUpperCase()
  const [code, setCode] = useState(isValidCode(initialCode) ? initialCode : '')
  const [view, setView] = useState(code ? 'sky' : params.get('vue') === 'how' ? 'how' : 'home')

  const [recipientName, setRecipientName] = useState('')
  const [mode, setMode] = useState('midnight')
  const [theme, setTheme] = useState('midnight')
  const [timezone] = useState(localTimezone)
  const [joinCode, setJoinCode] = useState('')
  const [wishOccasion, setWishOccasion] = useState(params.get('fete') === 'janvier' ? 'newyear' : 'christmas')
  const [wishText, setWishText] = useState('')
  const [wishError, setWishError] = useState('')
  const [sealing, setSealing] = useState(false)
  const [sealed, setSealed] = useState(null)
  const [copiedSeal, setCopiedSeal] = useState(false)
  const [wishPrompt, setWishPrompt] = useState('ask')
  const [showOwnerRecover, setShowOwnerRecover] = useState(false)
  const [creating, setCreating] = useState(false)
  const [formError, setFormError] = useState('')

  const [sky, setSky] = useState(null)
  const [stars, setStars] = useState([])
  const [loadingSky, setLoadingSky] = useState(Boolean(code))
  const [skyError, setSkyError] = useState('')
  const [ownerToken, setOwnerToken] = useState(() => readFragmentToken() || (code ? getRememberedOwnerToken(code) : ''))
  const [recoverInput, setRecoverInput] = useState('')
  const [ownerError, setOwnerError] = useState('')
  const [copiedJoin, setCopiedJoin] = useState(false)

  const navigate = useCallback((url, nextView) => {
    const destination = new URL(url, window.location.href)
    window.history.pushState({}, '', destination)
    const nextCode = (destination.searchParams.get('code') || '').trim().toUpperCase()
    setCode(isValidCode(nextCode) ? nextCode : '')
    setOwnerToken(readFragmentToken() || (isValidCode(nextCode) ? getRememberedOwnerToken(nextCode) : ''))
    setView(nextView)
    setWishPrompt('ask')
    setShowOwnerRecover(false)
    setFormError('')
    setSkyError('')
    setOwnerError('')
  }, [])

  let musicMode = mode
  if (view === 'sealed' && sealed) musicMode = sealed.mode
  else if (view === 'home') musicMode = wishOccasion === 'newyear' ? 'newyear' : 'christmas'
  else if ((view === 'sky' || view === 'created') && sky) musicMode = sky.mode
  const musicOccasion = musicMode === 'newyear' ? 'newyear' : 'christmas'
  const { musicOn, currentTrack, toggle } = useMusic(musicOccasion)

  useEffect(() => {
    function onPopState() {
      const current = new URLSearchParams(window.location.search)
      const nextCode = (current.get('code') || '').trim().toUpperCase()
      const validCode = isValidCode(nextCode) ? nextCode : ''
      setCode(validCode)
      setOwnerToken(readFragmentToken() || (validCode ? getRememberedOwnerToken(validCode) : ''))
      setSky(null)
      setStars([])
      setLoadingSky(Boolean(validCode))
      setView(validCode ? 'sky' : current.get('vue') === 'how' ? 'how' : 'home')
      setWishPrompt('ask')
      setShowOwnerRecover(false)
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  const loadSky = useCallback(async (targetCode, { silent = false } = {}) => {
    if (!isValidCode(targetCode)) return
    try {
      const [meta, list] = await Promise.all([getSky(targetCode), getStars(targetCode)])
      if (!meta) {
        if (!silent) setSkyError('Ce ciel n’existe pas ou a été supprimé.')
        return
      }
      setSky(meta)
      setStars(list)
      setSkyError('')
    } catch (err) {
      if (!silent) setSkyError(err.message)
    } finally {
      setLoadingSky(false)
    }
  }, [])

  useEffect(() => {
    if (view !== 'sky' || !code) return
    void (async () => { await loadSky(code) })()
    const refresh = window.setInterval(() => loadSky(code, { silent: true }), 15000)
    return () => window.clearInterval(refresh)
  }, [view, code, loadSky])

  // Rafraîchit automatiquement au moment où une étoile doit s'ouvrir.
  const nextUnlock = stars
    .filter((star) => !star.revealed)
    .map((star) => new Date(star.unlock_at).getTime())
    .sort((a, b) => a - b)[0]

  useEffect(() => {
    if (view !== 'sky' || !nextUnlock) return
    const delay = Math.min(nextUnlock - Date.now() + 500, 60000)
    const timer = window.setTimeout(() => loadSky(code, { silent: true }), Math.max(delay, 500))
    return () => window.clearTimeout(timer)
  }, [view, nextUnlock, code, loadSky])

  async function handleCreate(event) {
    event.preventDefault()
    setFormError('')
    if (!recipientName.trim()) {
      setFormError('Entre le prénom de la personne à qui est destiné le ciel.')
      return
    }
    setCreating(true)
    const newCode = makeCode()
    const token = makeOwnerToken()
    let skyCreated = false
    try {
      await createSky({
        code: newCode,
        ownerToken: token,
        recipientName: recipientName.trim(),
        mode,
        theme,
        timezone,
      })
      skyCreated = true
      rememberOwnerToken(newCode, token)
      saveMySky({ code: newCode, recipient_name: recipientName.trim(), mode, theme })
      setOwnerToken(token)
      const meta = await getSky(newCode)
      if (!meta) throw new Error('Le ciel a été créé, mais son chargement a échoué.')
      setSky(meta)
      setStars([])
      setRecipientName('')
      navigate(buildUrl({ code: newCode, token }), 'created')
    } catch (err) {
      setFormError(skyCreated
        ? `Le ciel a bien été créé, mais son chargement a échoué. Tu le retrouveras dans « Mes ciels sur cet appareil ». ${err.message}`
        : err.message)
      if (!skyCreated) forgetOwnerToken(newCode)
    } finally {
      setCreating(false)
    }
  }

  async function handleSealWish(event) {
    event.preventDefault()
    const body = wishText.trim()
    if (!body) {
      setWishError('Écris ton vœu avant de le sceller.')
      return
    }
    setWishError('')
    setSealing(true)
    const newCode = makeCode()
    const token = makeOwnerToken()
    const newyear = wishOccasion === 'newyear'
    const wishMode = newyear ? 'newyear' : 'midnight'
    const wishTheme = newyear ? 'gold' : 'midnight'
    try {
      await createSky({
        code: newCode,
        ownerToken: token,
        recipientName: newyear ? 'Nouvel An' : 'Noël',
        mode: wishMode,
        theme: wishTheme,
        timezone,
      })
      rememberOwnerToken(newCode, token)
      saveMySky({ code: newCode, recipient_name: newyear ? 'Nouvel An' : 'Noël', mode: wishMode, theme: wishTheme })
      await sealStar({
        code: newCode,
        authorName: 'Anonyme',
        anonymous: true,
        slot: null,
        body,
        mediaKind: null,
        mediaMime: null,
        mediaData: null,
        songUrl: null,
      })
      const meta = await getSky(newCode)
      setSky(meta)
      setStars([])
      setOwnerToken(token)
      setSealed({
        code: newCode,
        mode: wishMode,
        unlockAt: meta?.unlock_at || (newyear ? nextNewYearUnlock() : nextChristmasUnlock()),
        timezone: meta?.timezone || timezone,
        shareUrl: buildUrl({ code: newCode }),
      })
      setWishText('')
      setCopiedSeal(false)
      setView('sealed')
    } catch (err) {
      setWishError(err.message)
    } finally {
      setSealing(false)
    }
  }

  async function copySealedLink() {
    if (!sealed) return
    try {
      await navigator.clipboard.writeText(sealed.shareUrl)
      setCopiedSeal(true)
      window.setTimeout(() => setCopiedSeal(false), 1800)
    } catch {
      setCopiedSeal(false)
    }
  }

  function handleJoin(event) {
    event.preventDefault()
    const cleaned = joinCode.trim().toUpperCase()
    if (!isValidCode(cleaned)) {
      setFormError('Le code comporte 8 caractères (lettres et chiffres, sans 0/O/1/I).')
      return
    }
    setLoadingSky(true)
    setSky(null)
    navigate(buildUrl({ code: cleaned }), 'sky')
  }

  function openMySky(item) {
    const token = getRememberedOwnerToken(item.code)
    setOwnerToken(token)
    setSky(null)
    setLoadingSky(true)
    navigate(buildUrl({ code: item.code, token }), 'sky')
  }

  async function handleRecover(event) {
    event.preventDefault()
    setOwnerError('')
    const cleaned = recoverInput.trim()
    try {
      await recoverSky(code, cleaned)
      rememberOwnerToken(code, cleaned)
      setOwnerToken(cleaned)
      setOwnerError('')
    } catch (err) {
      setOwnerError(err.message)
    }
  }

  async function handleDelete() {
    if (!ownerToken) return
    if (!window.confirm('Supprimer définitivement ce ciel, toutes ses étoiles et leurs messages ? Cette action est irréversible.')) return
    try {
      await deleteSky(code, ownerToken)
      forgetOwnerToken(code)
      removeMySky(code)
      setSky(null)
      setStars([])
      navigate('/', 'home')
    } catch (err) {
      setOwnerError(err.message)
    }
  }

  async function copyContributorLink() {
    try {
      await navigator.clipboard.writeText(skyShareUrl(code))
      setCopiedJoin(true)
      window.setTimeout(() => setCopiedJoin(false), 1800)
    } catch {
      setCopiedJoin(false)
    }
  }

  // Le booléen revealed de chaque étoile est calculé par Postgres dans la même
  // requête que son contenu : cohérent immédiatement, jamais l'horloge du téléphone.
  const revealedCount = stars.filter((star) => star.revealed).length
  const mySkies = listMySkies()

  return (
    <main className={`app-shell theme-${sky?.theme || theme}`}>
      <Decorations occasion={musicOccasion} litCount={revealedCount} />
      <header className="topbar">
        <button className="brand" type="button" onClick={() => navigate('/', 'home')}>
          <MoonStar size={19} /> Noël & Nouvel An
        </button>
        <div className="topbar-actions">
          <button
            className="sound-button"
            type="button"
            onClick={toggle}
            aria-label={musicOn ? 'Couper la musique' : 'Activer la musique'}
            title={musicOn ? `Couper la musique · ${currentTrack}` : 'Activer la musique'}
          >
            {musicOn ? <Music size={18} /> : <VolumeX size={18} />}
            <span>{musicOn ? 'Couper la musique' : 'Activer la musique'}</span>
          </button>
          <button className="guide-button" type="button" onClick={() => navigate('/?vue=how', 'how')}>
            <HelpCircle size={18} /> Comment ça marche
          </button>
        </div>
      </header>

      {view === 'how' && (
        <section className="panel guide-panel">
          <span className="eyebrow">Guide & confidentialité</span>
          <h1>Un ciel de mots, sans compte et sans spoiler</h1>
          <ol className="guide-steps">
            <li><strong>Crée ton ciel</strong> : choisis le prénom, la fête (Noël ou Nouvel An), le rituel et le style.</li>
            <li><strong>Partage le code ou le lien</strong> : WhatsApp, carte Story 9:16, QR code, rappel agenda. Aucun compte à créer.</li>
            <li><strong>Chacun accroche son étoile</strong> : 240 caractères, photo, vocal de 20 s ou lien de chanson. En mode avent, la case est réservée atomiquement.</li>
            <li><strong>Tout s’ouvre à l’heure dite</strong> : le serveur Supabase calcule l’ouverture dans le fuseau choisi. Changer l’heure du téléphone ne sert à rien.</li>
            <li><strong>Récupération privée</strong> : ta clé propriétaire reste dans le fragment <code>#k=</code> de ton lien privé, jamais envoyée aux serveurs ni stockée en clair.</li>
          </ol>
          <div className="security-box">
            <h2><ShieldCheck size={20} /> Ce qui protège tes messages</h2>
            <ul>
              <li>Séparation des métadonnées et du contenu en deux tables, avec RLS activée et aucun accès direct pour le navigateur.</li>
              <li>Fonctions <code>SECURITY DEFINER</code> avec <code>search_path</code> vide et validation stricte des entrées (taille, mime, signature binaire, fuseau, code).</li>
              <li>Le contenu n’est renvoyé par l’API qu’après <code>now() &gt;= unlock_at</code> côté Postgres.</li>
              <li>Aucune clé secrète dans le front : seul le jeton <code>publishable</code> est exposé, par conception.</li>
              <li>Clé propriétaire hachée (SHA-256) côté base ; suppression complète du ciel à la demande.</li>
              <li>Limitation de débit et plafond d’étoiles par ciel et par appareil.</li>
              <li>Pages privées <code>noindex</code>, aucun cookie publicitaire, aucun tiers de tracking.</li>
            </ul>
          </div>
          <button className="secondary" type="button" onClick={() => navigate('/', 'home')}><ArrowLeft size={16} /> Retour</button>
        </section>
      )}

      {(view === 'home' || view === 'create') && (
        <section className="home-layout">
          {view === 'home' ? (
            <>
              <div className="hero-section">
                <span className="eyebrow">Noël & Nouvel An · boîte à messages scellés</span>
                <h1>Un ciel de mots.<br /><em>Une seule ouverture.</em></h1>
                <p>Tes proches t’écrivent en secret. Les messages s’ouvrent à Noël ou au Nouvel An, sans compte et sans spoiler.</p>
                <div className="main-countdown">
                  <NextCelebrationCountdown />
                </div>
                <form className="wish-composer" onSubmit={handleSealWish}>
                  <div className="occasion-tabs wish-occasions">
                    <button
                      type="button"
                      className={wishOccasion === 'christmas' ? 'active' : ''}
                      aria-pressed={wishOccasion === 'christmas'}
                      onClick={() => { setWishOccasion('christmas'); setWishError('') }}
                    >
                      <strong><Snowflake size={17} /> Noël</strong>
                      <small>Ouverture le 25 décembre à 00:00</small>
                    </button>
                    <button
                      type="button"
                      className={wishOccasion === 'newyear' ? 'active' : ''}
                      aria-pressed={wishOccasion === 'newyear'}
                      onClick={() => { setWishOccasion('newyear'); setWishError('') }}
                    >
                      <strong><Sparkles size={17} /> Janvier</strong>
                      <small>Ouverture le 1er janvier à 00:00</small>
                    </button>
                  </div>
                  <label className="wish-field">
                    Ton vœu
                    <textarea
                      value={wishText}
                      onChange={(event) => setWishText(event.target.value)}
                      placeholder="Écris ton vœu en secret…"
                      maxLength={240}
                      rows={4}
                      required
                    />
                  </label>
                  <div className="wish-meta">
                    <span>{wishText.length} / 240 · scellé automatiquement · sans compte</span>
                  </div>
                  {wishError && <p className="form-error" role="alert">{wishError}</p>}
                  <button className="primary wish-submit" type="submit" disabled={sealing}>
                    <LockKeyhole size={19} /> {sealing ? 'Scellement en cours…' : 'Sceller mon vœu'}
                  </button>
                </form>
              </div>

              <aside className="side-column">
                <div className="panel shared-sky-entry">
                  <span className="eyebrow">Pour plusieurs proches</span>
                  <p>Crée un ciel partagé avec un code à 8 caractères pour que chacun accroche son étoile.</p>
                  <button className="secondary" type="button" onClick={() => { setFormError(''); setView('create') }}>
                    <Gift size={17} /> Créer un ciel partagé
                  </button>
                </div>
                <form className="panel join-panel" onSubmit={handleJoin}>
                  <span className="eyebrow">Rejoindre un ciel</span>
                  <label>
                    Code à 8 caractères
                    <input
                      value={joinCode}
                      onChange={(event) => setJoinCode(event.target.value.toUpperCase())}
                      placeholder="LUNA7K2P"
                      maxLength={8}
                      autoComplete="off"
                      spellCheck="false"
                    />
                  </label>
                  <button className="secondary" type="submit">Ouvrir le ciel</button>
                  {formError && <p className="form-error" role="alert">{formError}</p>}
                </form>

                {mySkies.length > 0 && (
                  <div className="panel my-skies">
                    <span className="eyebrow">Mes ciels sur cet appareil</span>
                    {mySkies.map((item) => (
                      <button className="my-sky-row" type="button" key={item.code} onClick={() => openMySky(item)}>
                        <span>{item.recipient_name}</span>
                        <code>{item.code}</code>
                      </button>
                    ))}
                    <p className="hint">Seules les métadonnées sont mémorisées ici ; la clé de récupération reste dans ton lien privé.</p>
                  </div>
                )}
              </aside>
            </>
          ) : (
            <section className="create-layout">
              <button className="back-button" type="button" onClick={() => { setFormError(''); setView('home') }}><ArrowLeft size={18} /> Retour</button>
              <form className="form-panel" onSubmit={handleCreate}>
                <span className="eyebrow">Créer un ciel</span>
                <h1>Prépare une belle surprise</h1>

                <label>
                  Pour qui ?
                  <input
                    value={recipientName}
                    onChange={(event) => setRecipientName(event.target.value)}
                    placeholder="Prénom du destinataire"
                    maxLength={40}
                    required
                  />
                </label>

                <div className="field-group">
                  <span>La fête ou le rituel</span>
                  <div className="occasion-tabs">
                    {Object.entries(RITUALS).map(([key, ritual]) => (
                      <button
                        type="button"
                        key={key}
                        className={mode === key ? 'active' : ''}
                        aria-pressed={mode === key}
                        onClick={() => setMode(key)}
                      >
                        <strong>{ritual.label}</strong>
                        <small>{ritual.description}</small>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="field-group">
                  <span>Style</span>
                  <div className="theme-tabs">
                    {THEMES.map(([value, label]) => (
                      <button
                        type="button"
                        key={value}
                        className={`theme-${value} ${theme === value ? 'active' : ''}`}
                        aria-pressed={theme === value}
                        onClick={() => setTheme(value)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <p className="hint">Fuseau du destinataire détecté : <strong>{timezone}</strong>. L’heure d’ouverture est calculée côté serveur dans ce fuseau.</p>
                {formError && <p className="form-error" role="alert">{formError}</p>}

                <button className="primary" type="submit" disabled={creating}>
                  <Gift size={19} /> {creating ? 'Création du ciel…' : 'Créer mon ciel'}
                </button>
              </form>

              <aside className={`preview theme-${theme}`}>
                <span className="eyebrow">Aperçu</span>
                <h2>Une étoile brille pour toi</h2>
                <p>Pour <strong>{recipientName || 'Quelqu’un de spécial'}</strong></p>
                <blockquote>Que cette fête apporte à ton cœur toute la lumière et les beaux moments que tu mérites.</blockquote>
                <Countdown target={mode === 'newyear' ? nextNewYearUnlock() : nextChristmasUnlock()} />
              </aside>
            </section>
          )}
        </section>
      )}

      {view === 'sealed' && sealed && (
        <section className="sealed-layout">
          <div className="panel sealed-card">
            <span className="eyebrow">Vœu scellé · {sealed.mode === 'newyear' ? 'Nouvel An' : 'Noël'}</span>
            <div className="sealed-star" aria-hidden="true"><LockKeyhole size={42} /></div>
            <h1>Ton vœu est scellé.</h1>
            <p>
              Il restera secret jusqu’au <strong>{formatUnlock(sealed.unlockAt, sealed.timezone)}</strong>
              {' '}(fuseau {sealed.timezone}). Personne ne peut le lire avant, pas même toi via le lien public.
            </p>
            <Countdown target={sealed.unlockAt} />
            <div className="sealed-link">
              <label>Lien du vœu scellé
                <input value={sealed.shareUrl} readOnly onFocus={(event) => event.target.select()} />
              </label>
              <div className="sealed-link-actions">
                <button className="secondary small" type="button" onClick={copySealedLink}>
                  {copiedSeal ? <Check size={16} /> : <Copy size={16} />}
                  {copiedSeal ? 'Lien copié' : 'Copier'}
                </button>
                <a
                  className="primary small"
                  href={whatsappWishUrl(sealed.code, sealed.mode)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Envoyer sur WhatsApp
                </a>
              </div>
            </div>
            <div className="sealed-actions">
              <button className="primary" type="button" onClick={() => { setSealed(null); setView('home') }}>
                Écrire un autre vœu
              </button>
              <button className="secondary" type="button" onClick={() => navigate(buildUrl({ code: sealed.code, token: ownerToken }), 'sky')}>
                Voir mon ciel
              </button>
            </div>
          </div>
        </section>
      )}

      {(view === 'created' || view === 'sky') && (
        <section className="sky-layout">
          {loadingSky ? (
            <div className="panel loading-panel">Chargement du ciel…</div>
          ) : skyError || !sky ? (
            <div className="panel loading-panel">
              <h1>Ciel introuvable</h1>
              <p>{skyError || 'Le code ne correspond à aucun ciel.'}</p>
              <button className="primary" type="button" onClick={() => navigate('/', 'home')}>Créer mon ciel</button>
            </div>
          ) : (
            <>
              <div className="sky-hero">
                <span className="eyebrow">
                  Ciel scellé · {sky.mode === 'advent'
                    ? 'Avent · 1 étoile par jour'
                    : sky.mode === 'newyear'
                      ? 'Nouvel An · minuit du 31 décembre'
                      : 'Noël · minuit du 24'}
                </span>
                <h1>{sky.recipient_name}</h1>
                <div className="sky-progress">
                  <LockKeyhole size={18} />
                  <span>
                    {revealedCount === 0
                      ? `${stars.length} étoile${stars.length > 1 ? 's' : ''} encore scellée${stars.length > 1 ? 's' : ''} · ouverture ${formatUnlock(sky.unlock_at, sky.timezone)}`
                      : revealedCount >= stars.length
                        ? `${revealedCount} étoile${revealedCount > 1 ? 's' : ''} déjà ouverte${revealedCount > 1 ? 's' : ''}`
                        : `${revealedCount} étoile${revealedCount > 1 ? 's' : ''} ouverte${revealedCount > 1 ? 's' : ''} sur ${stars.length}`}
                  </span>
                </div>
                {revealedCount < stars.length && <Countdown target={nextUnlock || sky.unlock_at} />}
                <div className="sky-hero-actions">
                  <button className="secondary small" type="button" onClick={copyContributorLink}>
                    {copiedJoin ? 'Lien copié' : 'Copier le lien'}
                  </button>
                  <a
                    className="primary small"
                    href={whatsappShareUrl(sky.code, sky.recipient_name, sky.mode)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Envoyer sur WhatsApp
                  </a>
                  {view === 'created' && (
                    <button className="secondary small" type="button" onClick={() => navigate(buildUrl({ code: sky.code, token: ownerToken }), 'sky')}>
                      Voir mon ciel
                    </button>
                  )}
                </div>
              </div>

              {view === 'created' && <ShareKit sky={sky} ownerToken={ownerToken} />}

              <SkyBoard sky={sky} stars={stars} />

              {wishPrompt === 'ask' && view === 'sky' && (
                <div className="panel wish-ask">
                  <span className="eyebrow">À toi aussi</span>
                  <h2>Tu veux sceller ton vœu ?</h2>
                  <p>Un petit mot secret, ouvert en même temps que le ciel. Sans compte, sans interruption.</p>
                  <div className="wish-ask-actions">
                    <button className="primary" type="button" onClick={() => setWishPrompt('write')}>
                      <LockKeyhole size={17} /> Oui, écrire mon vœu
                    </button>
                    <button className="secondary" type="button" onClick={() => setWishPrompt('dismiss')}>
                      Non merci
                    </button>
                  </div>
                </div>
              )}

              {(view === 'created' || wishPrompt === 'write') && (
                <div className="composer-wrap">
                  <StarComposer sky={sky} stars={stars} onSealed={() => loadSky(sky.code)} />
                </div>
              )}

              {ownerToken ? (
                <div className="owner-box">
                  <span className="eyebrow"><ShieldCheck size={15} /> Espace organisateur</span>
                  <p>Tu détiens la clé privée de ce ciel dans cet onglet. Tu peux le supprimer à tout moment, ainsi que tous les messages.</p>
                  <button className="secondary small danger" type="button" onClick={handleDelete}>
                    <Trash2 size={16} /> Supprimer définitivement ce ciel
                  </button>
                </div>
              ) : (
                <div className="owner-recover-wrap">
                  <button className="text-button" type="button" onClick={() => setShowOwnerRecover((value) => !value)}>
                    {showOwnerRecover ? 'Fermer l’espace organisateur' : 'Je suis l’organisateur de ce ciel'}
                  </button>
                  {showOwnerRecover && (
                    <form className="panel owner-recover" onSubmit={handleRecover}>
                      <span className="eyebrow">Je suis l’organisateur</span>
                      <p>Colle ta clé privée (celle qui suit <code>#k=</code> dans ton lien de récupération) pour administrer ou supprimer ce ciel.</p>
                      <label>
                        Clé privée
                        <input value={recoverInput} onChange={(event) => setRecoverInput(event.target.value)} autoComplete="off" spellCheck="false" required />
                      </label>
                      {ownerError && <p className="form-error" role="alert">{ownerError}</p>}
                      <button className="secondary small" type="submit">Vérifier ma clé</button>
                    </form>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      )}

      <footer className="footer">
        <span>Noël & Nouvel An · sans compte · sans publicité</span>
        <button type="button" onClick={() => navigate('/?vue=how', 'how')}>Sécurité & confidentialité</button>
      </footer>
    </main>
  )
}

export default App
