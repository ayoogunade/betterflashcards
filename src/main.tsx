import { StrictMode, Suspense, lazy, useEffect, useLayoutEffect, type ComponentType } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom'
import { registerSW } from 'virtual:pwa-register'
import { purgeTrash, requestPersistence } from './lib/db'
import { applyPrefs } from './lib/prefs'
import { startFollowing } from './lib/share'
import { startSync } from './lib/sync'
import { Shortcuts } from './components/Shortcuts'
import { Home } from './pages/Home'
import './styles.css'

/**
 * The library loads with the app; every other page (and KaTeX, which only they use) is its own
 * chunk, fetched in the background once the library is up so opening a deck never waits on it.
 */
const loaders: (() => Promise<unknown>)[] = []
function page<M>(load: () => Promise<M>, pick: (m: M) => ComponentType) {
  loaders.push(load)
  return lazy(() => load().then((m) => ({ default: pick(m) })))
}
const DeckPage = page(() => import('./pages/DeckPage'), (m) => m.DeckPage)
const EditDeck = page(() => import('./pages/EditDeck'), (m) => m.EditDeck)
const LearnMode = page(() => import('./pages/LearnMode'), (m) => m.LearnMode)
const FlashcardsMode = page(() => import('./pages/FlashcardsMode'), (m) => m.FlashcardsMode)
const SpacedMode = page(() => import('./pages/SpacedMode'), (m) => m.SpacedMode)
const Stats = page(() => import('./pages/Stats'), (m) => m.Stats)
const Settings = page(() => import('./pages/Settings'), (m) => m.Settings)
const Trash = page(() => import('./pages/Trash'), (m) => m.Trash)
const SharedFolderPage = page(() => import('./pages/SharedFolder'), (m) => m.SharedFolderPage)
const preload = () => loaders.forEach((load) => void load().catch(() => {}))

// A new version waits until you're not studying or editing, so an update never resets a round or
// drops unsaved typing. iOS keeps a Home Screen app alive for days, so also check on resume and hourly.
let updateReady = false
const BUSY = /\/(learn|spaced|flashcards|edit)$/
const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    updateReady = true
    applyUpdateIfIdle()
  },
  onRegisteredSW(_url, reg) {
    if (!reg) return
    const check = () => navigator.onLine && void reg.update()
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && check())
    setInterval(check, 60 * 60_000)
  },
})
function applyUpdateIfIdle() {
  if (updateReady && !BUSY.test(location.pathname)) void updateSW(true)
}

/** Re-checks for a waiting update on every navigation (e.g. closing a study screen). */
function UpdateOnNavigate() {
  const { pathname } = useLocation()
  useEffect(applyUpdateIfIdle, [pathname])
  return null
}
/** Every page opens at its top; the library and deck pages then return to where you were (useKeepScroll). */
history.scrollRestoration = 'manual'
function ScrollToTop() {
  const { pathname } = useLocation()
  useLayoutEffect(() => {
    window.scrollTo(0, 0) // returns a promise in newer browsers, so don't return it as a cleanup
  }, [pathname])
  return null
}
void requestPersistence()
void purgeTrash()
startSync()
startFollowing()
applyPrefs()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Suspense fallback={null}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/trash" element={<Trash />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/s/:code" element={<SharedFolderPage />} />
          <Route path="/stats" element={<Stats />} />
          <Route path="/deck/:id" element={<DeckPage />} />
          <Route path="/deck/:id/edit" element={<EditDeck />} />
          <Route path="/deck/:id/learn" element={<LearnMode />} />
          <Route path="/deck/:id/flashcards" element={<FlashcardsMode />} />
          <Route path="/deck/:id/spaced" element={<SpacedMode />} />
          <Route path="*" element={<Home />} />
        </Routes>
      </Suspense>
      <Shortcuts />
      <UpdateOnNavigate />
      <ScrollToTop />
    </BrowserRouter>
  </StrictMode>,
)
if ('requestIdleCallback' in window) requestIdleCallback(preload, { timeout: 3000 })
else setTimeout(preload, 1500)
