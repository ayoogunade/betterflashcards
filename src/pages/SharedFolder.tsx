import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowLeft, FolderPlus, Layers, LinkIcon, RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Empty, ICON } from '../components/ui'
import { db } from '../lib/db'
import { setPrefs, usePrefs } from '../lib/prefs'
import { applyShare, fetchShare, folderIdFor, type SharedFolder } from '../lib/share'
import { deckTitle } from '../lib/types'

/** Where a shared folder link opens: preview it, then add it to the library (it then follows the owner's edits). */
export function SharedFolderPage() {
  const code = (useParams().code ?? '').toLowerCase()
  const nav = useNavigate()
  const { collapsed } = usePrefs()
  const [share, setShare] = useState<{ data: SharedFolder; updated_at: string } | 'missing' | { error: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const folders = useLiveQuery(() => db.folders.toArray(), [])
  const mine = folders?.find((f) => !f.deleted_at && f.share_code === code)
  const following = folders?.find((f) => !f.deleted_at && f.follow?.code === code)

  useEffect(() => {
    fetchShare(code)
      .then((s) => setShare(s?.data ? { data: s.data, updated_at: s.updated_at } : 'missing'))
      .catch((e) => setShare({ error: navigator.onLine ? (e instanceof Error ? e.message : String(e?.message ?? e)) : 'You are offline. Open the link again once you are online.' }))
  }, [code])

  const add = async () => {
    if (!share || typeof share !== 'object' || !('data' in share)) return
    setBusy(true)
    await applyShare(code, share.data, share.updated_at)
    const fid = folderIdFor(code)
    setPrefs({ collapsed: { ...collapsed, [fid]: false } })
    nav('/')
  }

  const header = (
    <div className="topbar">
      <Link to="/" className="icon-btn" aria-label="Back to library">
        <ArrowLeft size={ICON} />
      </Link>
      <h1 className="truncate">Shared folder</h1>
    </div>
  )

  if (!share || !folders) return <div className="page">{header}</div>
  if (share === 'missing')
    return (
      <div className="page">
        {header}
        <Empty icon={<LinkIcon size={40} />} title="This link doesn't work">
          <p>The folder may no longer be shared. Ask for a new link.</p>
        </Empty>
      </div>
    )
  if ('error' in share)
    return (
      <div className="page">
        {header}
        <Empty icon={<LinkIcon size={40} />} title="Couldn't open the folder">
          <p>{share.error}</p>
        </Empty>
      </div>
    )

  const { data } = share
  const cards = data.decks.reduce((n, d) => n + d.cards.length, 0)
  return (
    <div className="page">
      {header}
      <div className="panel">
        <h2 style={{ marginTop: 0 }}>{data.name}</h2>
        <p className="small muted" style={{ marginTop: 0 }}>
          {data.decks.length} {data.decks.length === 1 ? 'deck' : 'decks'} · {cards} {cards === 1 ? 'card' : 'cards'}
        </p>
        {mine ? (
          <p className="small">This is your folder. People with the link get your edits automatically.</p>
        ) : following ? (
          <>
            <p className="small">It's already in your library and follows the owner's edits.</p>
            <div className="row wrap" style={{ gap: 10 }}>
              <button className="btn btn-primary" disabled={busy} onClick={add}>
                <RefreshCw size={18} /> Update now
              </button>
              <Link className="btn" to="/">
                Open library
              </Link>
            </div>
          </>
        ) : (
          <>
            <p className="small">
              Adding it puts a copy in your library. When the owner edits it, your copy updates the next time you open the app. Your progress, stars and any
              cards you add stay yours.
            </p>
            <button className="btn btn-primary btn-block" disabled={busy} onClick={add}>
              <FolderPlus size={18} /> Add to my library
            </button>
          </>
        )}
      </div>
      <div className="section">
        <h3 className="section-title">Decks</h3>
        <div className="list">
          {data.decks.map((d, i) => (
            <div className="list-item" key={d.id ?? i}>
              <div className="deck-icon">
                <Layers size={ICON} />
              </div>
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="truncate" style={{ fontWeight: 600 }}>{deckTitle(d.deck)}</div>
                <div className="small muted">{d.cards.length} cards</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
