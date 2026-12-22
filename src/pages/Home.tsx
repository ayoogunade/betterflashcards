import { ArrowUpDown, Brain, CalendarClock, ChevronDown, ChevronRight, ClipboardPaste, CopyPlus, Folder, FolderPlus, FolderSync, Layers, Merge, MoreHorizontal, Plus, Search, Settings as SettingsIcon, Trash2, Users, X } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { NO_FOLDER, useDeckDrag } from '../components/DeckDrag'
import { DeckMenu } from '../components/DeckMenu'
import { DeckRow } from '../components/DeckRow'
import { FolderShare } from '../components/FolderShare'
import { ImportSheet } from '../components/ImportSheet'
import { EditCardSheet } from '../components/LazyEditCardSheet'
import { SyncBadge } from '../components/SyncBadge'
import { Empty, ICON, Sheet, useToast } from '../components/ui'
import { DECK_SORTS, DEFAULT_DECK_SORT, sortDecks } from '../lib/deckSort'
import { addCard, alive, copyIntoNewDeck, createDeck, createFolder, deleteFolder, htmlToText, renameFolder, updateDeck } from '../lib/db'
import { useDecks, useFolders, useKeepScroll, useKeys } from '../lib/hooks'
import { getPrefs, setPrefs, usePrefs } from '../lib/prefs'
import type { Card, Deck, Folder as FolderRow } from '../lib/types'

/** Kept while the app is open, so going back from a search result returns to the results. */
let lastQuery = ''

export function Home() {
  const data = useDecks()
  const folders = useFolders() ?? []
  const nav = useNavigate()
  const toast = useToast()
  const [q, setQ] = useState(lastQuery)
  lastQuery = q
  const [menuDeck, setMenuDeck] = useState<Deck | null>(null)
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const { collapsed, deckSort } = usePrefs()
  /** The folder whose deck order is being picked ('' for decks in no folder). */
  const [sortFor, setSortFor] = useState<{ key: string; name: string } | null>(null)
  /** New folder, or rename / delete an existing one. */
  const [folderSheet, setFolderSheet] = useState<'new' | FolderRow | null>(null)
  const [pasting, setPasting] = useState(false)
  const [folderName, setFolderName] = useState('')
  const [editing, setEditing] = useState<{ card: Card; fresh?: boolean } | null>(null)
  useKeepScroll('/', !!data)
  const searchRef = useRef<HTMLInputElement>(null)
  const drag = useDeckDrag((deck, folderId) => {
    const from = deck.folder_id ?? null
    void updateDeck(deck.id, { folder_id: folderId })
    const name = folders.find((f) => f.id === folderId)?.name
    toast.show({ msg: name ? `Moved to ${name}` : 'Moved out of folder', action: { label: 'Undo', run: () => updateDeck(deck.id, { folder_id: from }) } })
  })
  /** A section decks can be dropped on; it lights up while a deck is being dragged. */
  const zone = (key: string) => {
    const z = drag.zoneProps(key)
    return { 'data-drop': z['data-drop'], className: `section ${z.className ?? ''}` }
  }

  const decks = useMemo(
    () => (data?.decks ?? []).filter(alive).sort((a, b) => (b.last_studied_at ?? b.updated_at).localeCompare(a.last_studied_at ?? a.updated_at)),
    [data],
  )

  const searching = !!q.trim()
  /** Cards as plain text, worked out once when a search starts rather than on every keystroke. */
  const searchable = useMemo(() => {
    if (!searching || !data) return []
    const live = new Set(decks.map((d) => d.id))
    return data.cards
      .filter((c) => live.has(c.deck_id))
      .map((c) => {
        const front = htmlToText(c.front)
        const back = htmlToText(c.back)
        return { c, front, back, lower: `${front}\u0000${back}`.toLowerCase() }
      })
  }, [searching, data, decks])

  const results = useMemo(() => {
    const term = q.trim().toLowerCase()
    if (!term || !data) return null
    const deckHits = decks.filter((d) => d.title.toLowerCase().includes(term) || d.tags.some((t) => t.toLowerCase().includes(term)))
    const cardHits = searchable.filter((s) => s.lower.includes(term)).slice(0, 50)
    return { deckHits, cardHits }
  }, [q, data, decks, searchable])

  const newDeck = async () => {
    const d = await createDeck()
    nav(`/deck/${d.id}/edit`)
  }

  /** Add a card to any deck without opening it: starts in the deck used last, with a picker in the sheet. */
  const quickAdd = async () => {
    const deck = decks.find((d) => d.id === getPrefs().lastDeck) ?? decks[0]
    if (deck) setEditing({ card: await addCard(deck.id, { type: 'basic', front: '', back: '' }), fresh: true })
  }

  useKeys((e) => {
    if (menuDeck || folderSheet || editing || pasting || sortFor) return
    if (e.key === '/') {
      e.preventDefault()
      searchRef.current?.focus()
    } else if (e.key.toLowerCase() === 'n') void newDeck()
    else if (e.key.toLowerCase() === 'p') {
      e.preventDefault() // or the P lands in the sheet's text box
      setPasting(true)
    } else if (e.key.toLowerCase() === 'a') void quickAdd()
  })

  if (!data) return null

  const dueOf = (d: Deck) => data.due(d).dueNow
  const openFolder = (f: 'new' | FolderRow) => {
    setFolderName(f === 'new' ? '' : f.name)
    setFolderSheet(f)
  }
  const row = (d: Deck) => (
    <DeckRow
      key={d.id}
      deck={d}
      due={dueOf(d)}
      count={data.counts.get(d.id) ?? 0}
      states={data.byDeck.get(d.id) ?? []}
      onMenu={() => setMenuDeck(d)}
      selecting={selecting}
      selected={selected.includes(d.id)}
      onToggle={() => setSelected((s) => (s.includes(d.id) ? s.filter((x) => x !== d.id) : [...s, d.id]))}
      dragProps={folders.length && !selecting ? drag.rowProps(d) : undefined}
    />
  )

  const pinned = decks.filter((d) => d.pinned)
  const dueDecks = decks.filter((d) => dueOf(d) > 0)
  const recent = decks.filter((d) => d.last_studied_at).slice(0, 3)
  /** A folder's decks in the order picked for it. */
  const sorted = (key: string, list: Deck[]) =>
    sortDecks(list, deckSort[key] ?? DEFAULT_DECK_SORT, { due: dueOf, count: (d) => data.counts.get(d.id) ?? 0 })
  const sortButton = (key: string, name: string) => {
    const label = DECK_SORTS.find((o) => o.id === (deckSort[key] ?? DEFAULT_DECK_SORT))!.label
    return (
      <button className="icon-btn sm" aria-label={`Sort decks in ${name}`} title={`Sorted: ${label}`} onClick={() => setSortFor({ key, name })}>
        <ArrowUpDown size={18} />
      </button>
    )
  }
  const loose = sorted(NO_FOLDER, decks.filter((d) => !d.folder_id || !folders.some((f) => f.id === d.folder_id)))

  return (
    <div className="page wide">
      <div className="topbar">
        <h1 className="truncate">{selecting ? `${selected.length} selected` : 'Flashcards'}</h1>
        {selecting ? (
          <>
            <button
              className="btn btn-primary"
              disabled={selected.length < 2}
              onClick={async () => {
                const titles = selected.map((id) => decks.find((d) => d.id === id)?.title ?? '').join(' + ')
                const d = await copyIntoNewDeck(selected, titles)
                setSelecting(false)
                setSelected([])
                nav(`/deck/${d.id}`)
              }}
            >
              <Merge size={18} /> Combine
            </button>
            <button className="icon-btn" aria-label="Cancel selection" onClick={() => (setSelecting(false), setSelected([]))}>
              <X size={ICON} />
            </button>
          </>
        ) : (
          <>
            {decks.length > 1 && (
              <button className="icon-btn" aria-label="Select decks to combine" title="Combine decks" onClick={() => setSelecting(true)}>
                <Merge size={ICON} />
              </button>
            )}
            <button className="icon-btn" aria-label="New folder" title="New folder" onClick={() => openFolder('new')}>
              <FolderPlus size={ICON} />
            </button>
            <SyncBadge />
            {decks.length > 0 && (
              <button className="icon-btn" aria-label="Add a card" title="Add a card to any deck (A)" onClick={quickAdd}>
                <CopyPlus size={ICON} />
              </button>
            )}
            <Link className="icon-btn" aria-label="Settings" title="Settings and sync" to="/settings">
              <SettingsIcon size={ICON} />
            </Link>
            <button className="btn btn-primary" onClick={newDeck} aria-label="New deck">
              <Plus size={18} />
              <span className="wide-only">New deck</span>
            </button>
          </>
        )}
      </div>

      {decks.length > 0 && (
        <div className="row">
          <div className="search grow">
            <Search size={18} />
            <input ref={searchRef} className="input" type="search" placeholder="Search decks and cards" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
          </div>
          {!selecting && (
            <button className="btn" onClick={() => setPasting(true)} title="Paste cards into a new deck (P)" aria-label="Paste a new deck">
              <ClipboardPaste size={18} /> Paste deck
            </button>
          )}
        </div>
      )}

      {results ? (
        <>
          <div className="section">
            <h3 className="section-title">Decks</h3>
            {results.deckHits.length ? <div className="list">{results.deckHits.map(row)}</div> : <div className="muted small">No matching decks</div>}
          </div>
          <div className="section">
            <h3 className="section-title">Cards</h3>
            {results.cardHits.length ? (
              <div className="list">
                {results.cardHits.map(({ c, front, back }) => (
                  <button key={c.id} className="list-item" style={{ textAlign: 'left', width: '100%' }} onClick={() => setEditing({ card: c })}>
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600 }} className="truncate">{front || '(empty)'}</div>
                      <div className="small muted truncate">{back}</div>
                      <div className="small muted">{decks.find((d) => d.id === c.deck_id)?.title}</div>
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <div className="muted small">No matching cards</div>
            )}
          </div>
        </>
      ) : decks.length === 0 ? (
        <Empty icon={<Layers size={40} />} title="No decks yet">
          <p>Make a deck from scratch, or paste in a whole deck as text.</p>
          <div className="row wrap" style={{ justifyContent: 'center', marginTop: 16 }}>
            <button className="btn btn-primary" onClick={newDeck}>
              <Plus size={18} /> New deck
            </button>
            <button className="btn" onClick={() => setPasting(true)}>
              <ClipboardPaste size={18} /> Paste deck
            </button>
          </div>
        </Empty>
      ) : (
        <>
          {dueDecks.length > 0 && !selecting && (
            <div className="section">
              <div className="row" style={{ marginBottom: 8 }}>
                <h3 className="section-title grow" style={{ margin: 0 }}>Due today</h3>
                {dueDecks.length > 1 && (
                  <Link className="btn btn-primary small" to="/deck/all/spaced">
                    <CalendarClock size={16} /> Review all {dueDecks.reduce((n, d) => n + dueOf(d), 0)}
                  </Link>
                )}
              </div>
              <div className="list">
                {dueDecks.map((d) => (
                  <Link key={d.id} className="list-item" to={`/deck/${d.id}/spaced`}>
                    <CalendarClock size={ICON} style={{ color: 'var(--st-learning)' }} />
                    <span className="grow truncate" style={{ fontWeight: 600 }}>{d.title || 'Untitled deck'}</span>
                    <span className="count-pill">{dueOf(d)}</span>
                  </Link>
                ))}
              </div>
            </div>
          )}
          {pinned.length > 0 && (
            <div className="section">
              <h3 className="section-title">Pinned</h3>
              <div className="list">{pinned.map(row)}</div>
            </div>
          )}
          {recent.length > 0 && decks.length > 4 && !selecting && (
            <div className="section">
              <h3 className="section-title">Recently studied</h3>
              <div className="list">{recent.map(row)}</div>
            </div>
          )}
          {folders.map((f) => {
            const inFolder = sorted(f.id, decks.filter((d) => d.folder_id === f.id))
            const open = !collapsed[f.id]
            return (
              <div {...zone(f.id)} key={f.id}>
                <div className="row">
                  <button
                    className="section-title btn-ghost"
                    style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer' }}
                    onClick={() => setPrefs({ collapsed: { ...collapsed, [f.id]: open } })}
                    aria-expanded={open}
                  >
                    {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                    {f.follow ? <FolderSync size={16} aria-label="Shared with you" /> : <Folder size={16} />} {f.name} · {inFolder.length}
                    {f.share_code && <Users size={14} aria-label="Shared" />}
                  </button>
                  <span className="spacer grow" />
                  {inFolder.length > 1 && !selecting && sortButton(f.id, f.name)}
                  {inFolder.length > 0 && !selecting && (
                    <>
                      <Link className="icon-btn sm" to={`/deck/folder:${f.id}/learn`} aria-label={`Learn every deck in ${f.name}`} title="Learn this folder">
                        <Brain size={18} />
                      </Link>
                      <Link className="icon-btn sm" to={`/deck/folder:${f.id}/spaced`} aria-label={`Spaced review for ${f.name}`} title="Spaced review for this folder">
                        <CalendarClock size={18} />
                      </Link>
                    </>
                  )}
                  {!selecting && (
                    <button className="icon-btn sm" aria-label={`Rename, share or delete ${f.name}`} title="Rename, share or delete" onClick={() => openFolder(f)}>
                      <MoreHorizontal size={18} />
                    </button>
                  )}
                </div>
                {open && (inFolder.length ? <div className="list">{inFolder.map(row)}</div> : <div className="small muted">Empty. Drag a deck here, or use its menu.</div>)}
              </div>
            )
          })}
          {(loose.length > 0 || drag.dragging) && (
            <div {...zone(NO_FOLDER)}>
              <div className="row" style={{ marginBottom: 8 }}>
                <h3 className="section-title grow" style={{ margin: 0 }}>{folders.length ? 'Other decks' : 'All decks'}</h3>
                {loose.length > 1 && !selecting && sortButton(NO_FOLDER, folders.length ? 'Other decks' : 'All decks')}
              </div>
              {loose.length ? <div className="list">{loose.map(row)}</div> : <div className="small muted">Drop here to take it out of its folder.</div>}
            </div>
          )}
        </>
      )}

      {menuDeck && (
        <DeckMenu
          deck={menuDeck}
          onClose={() => setMenuDeck(null)}
          onDone={(msg, undo) => toast.show({ msg, action: undo ? { label: 'Undo', run: undo } : undefined })}
        />
      )}
      {folderSheet && (
        <Sheet title={folderSheet === 'new' ? 'New folder' : 'Edit folder'} onClose={() => setFolderSheet(null)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              if (!folderName.trim()) return
              if (folderSheet === 'new') await createFolder(folderName.trim())
              else await renameFolder(folderSheet.id, folderName.trim())
              setFolderSheet(null)
            }}
          >
            <input className="input" autoFocus aria-label="Folder name" placeholder="e.g. Fall 2026" value={folderName} onChange={(e) => setFolderName(e.target.value)} />
            <button className="btn btn-primary btn-block" style={{ marginTop: 12 }} type="submit">
              {folderSheet === 'new' ? 'Create folder' : 'Save name'}
            </button>
          </form>
          {folderSheet !== 'new' && <FolderShare folderId={folderSheet.id} onDone={(msg) => toast.show({ msg })} />}
          {folderSheet !== 'new' && (
            <button
              className="btn btn-danger btn-block"
              style={{ marginTop: 10 }}
              onClick={async () => {
                const undo = await deleteFolder(folderSheet.id)
                setFolderSheet(null)
                toast.show({ msg: 'Folder deleted, its decks are kept', action: { label: 'Undo', run: () => void undo() } })
              }}
            >
              <Trash2 size={18} /> Delete folder, keep its decks
            </button>
          )}
        </Sheet>
      )}
      {sortFor && (
        <Sheet title={`Sort ${sortFor.name}`} onClose={() => setSortFor(null)}>
          <div className="menu">
            {DECK_SORTS.map((o) => (
              <button
                key={o.id}
                onClick={() => {
                  setPrefs({ deckSort: { ...deckSort, [sortFor.key]: o.id } })
                  setSortFor(null)
                }}
              >
                <ArrowUpDown size={ICON} /> {o.label} {(deckSort[sortFor.key] ?? DEFAULT_DECK_SORT) === o.id && <span className="chip">current</span>}
              </button>
            ))}
          </div>
        </Sheet>
      )}
      {pasting && <ImportSheet onClose={() => setPasting(false)} onDone={(_n, deckId) => nav(`/deck/${deckId}`)} />}
      {editing && <EditCardSheet card={editing.card} fresh={editing.fresh} pickDeck={editing.fresh} onClose={() => setEditing(null)} />}
      {drag.ghost}
      {toast.node}
    </div>
  )
}
