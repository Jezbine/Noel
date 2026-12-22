import { useEffect, useRef, useState } from 'react'

const MUSIC_TRACKS = {
  wishes: { title: 'We Wish You a Merry Christmas', src: '/audio/we-wish-you-a-merry-christmas.mp3' },
  deck: { title: 'Deck the Halls', src: '/audio/deck-the-halls.mp3' },
  jingle: { title: 'Jingle Bells / Vive le vent', src: '/audio/jingle-bells.mp3' },
  santa: { title: 'Santa Claus Is Coming to Town', src: '/audio/santa-claus-is-coming-to-town.mp3' },
  newyear: { title: 'Auld Lang Syne', src: '/audio/auld-lang-syne.mp3' },
}

const MUSIC_ORDERS = {
  christmas: ['wishes', 'deck', 'jingle', 'santa'],
  newyear: ['newyear', 'wishes', 'deck', 'jingle'],
}

function createMusicPlayer(occasion, onTrackChange, onPlaybackError) {
  const tracks = MUSIC_ORDERS[occasion].map((id) => MUSIC_TRACKS[id])
  const audio = tracks.map((track) => {
    const element = new Audio(track.src)
    element.preload = 'auto'
    element.volume = 0
    return element
  })

  let current = 0
  let fadeFrame = 0
  let transitioning = false
  let stopped = false
  const volume = 0.2
  const crossfadeDuration = 4500

  function stop() {
    if (stopped) return
    stopped = true
    cancelAnimationFrame(fadeFrame)
    audio.forEach((element) => {
      element.pause()
      element.removeEventListener('timeupdate', onTimeUpdate)
      element.removeEventListener('ended', onEnded)
      element.src = ''
    })
  }

  function transition(duration = crossfadeDuration) {
    if (transitioning || stopped) return
    transitioning = true
    const previousIndex = current
    const nextIndex = (current + 1) % audio.length
    const previous = audio[previousIndex]
    const next = audio[nextIndex]

    next.currentTime = 0
    next.volume = 0
    next.play().catch((error) => {
      stop()
      onPlaybackError(error)
    })
    onTrackChange(tracks[nextIndex].title)

    const start = performance.now()
    function fade(now) {
      if (stopped) return
      const progress = Math.min(1, (now - start) / duration)
      previous.volume = volume * (1 - progress)
      next.volume = volume * progress
      if (progress < 1) {
        fadeFrame = requestAnimationFrame(fade)
        return
      }
      previous.pause()
      previous.currentTime = 0
      current = nextIndex
      transitioning = false
    }
    fadeFrame = requestAnimationFrame(fade)
  }

  function onTimeUpdate(event) {
    if (event.currentTarget !== audio[current] || transitioning) return
    const remaining = event.currentTarget.duration - event.currentTarget.currentTime
    if (Number.isFinite(remaining) && remaining <= crossfadeDuration / 1000) transition()
  }

  function onEnded(event) {
    if (event.currentTarget === audio[current] && !transitioning) transition(1600)
  }

  audio.forEach((element) => {
    element.addEventListener('timeupdate', onTimeUpdate)
    element.addEventListener('ended', onEnded)
  })

  return {
    start: async () => {
      audio[0].volume = volume
      await audio[0].play()
      onTrackChange(tracks[0].title)
    },
    stop,
  }
}

export function useMusic(occasion = 'christmas') {
  const playerRef = useRef(null)
  const [musicOn, setMusicOn] = useState(false)
  const [currentTrack, setCurrentTrack] = useState('')

  function stop() {
    playerRef.current?.stop()
    playerRef.current = null
    setMusicOn(false)
    setCurrentTrack('')
  }

  function toggle() {
    if (musicOn) {
      stop()
      return
    }
    playerRef.current = createMusicPlayer(occasion, setCurrentTrack, (error) => {
      playerRef.current = null
      setMusicOn(false)
      setCurrentTrack('')
      window.alert(`Lecture audio interrompue : ${error.message}`)
    })
    playerRef.current.start().then(() => setMusicOn(true)).catch((error) => {
      playerRef.current?.stop()
      playerRef.current = null
      setMusicOn(false)
      window.alert(`Lecture audio impossible : ${error.message}`)
    })
  }

  useEffect(() => () => playerRef.current?.stop(), [])

  return { musicOn, currentTrack, toggle, stop }
}
