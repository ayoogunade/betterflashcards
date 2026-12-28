import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowLeft, Layers, RotateCcw, Trash2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Empty, ICON, useToast } from '../components/ui'
import { DAY_MS, TRASH_DAYS, deletedCards, destroyDeck, htmlToText, restoreCards, restoreDeck } from '../lib/db'
import { useDecks } from '../lib/hooks'
import { UNTITLED_DECK, deckTitle, type Card } from '../lib/types'

const daysLeft = (deletedAt: string) => Math.max(0, TRASH_DAYS - Math.floor((Date.now() - Date.parse(deletedAt)) / DAY_MS))

export function Trash() {
  const data = useDecks()
  const cards = useLiveQuery(deletedCards, [])
  const toast = useToast()
  if (!data || !cards) return null
  const trashed = data.decks.filter((d) => d.deleted_at).sort((a, b) => b.deleted_at!.localeCompare(a.deleted_at!))
  const byDeck = new Map<string, Card[]>()
  for (const c of cards) byDeck.set(c.deck_id, [...(byDeck.get(c.deck_id) ?? []), c])
  const titleOf = (id: string) => data.decks.find((d) => d.id === id)?.title || UNTITLED_DECK

  const restore = async (list: Card[]) => {
    await restoreCards(list.map((c) => c.id))
    toast.show({ msg: `Restored ${list.length === 1 ? '1 card' : `${list.length} cards`} to ${titleOf(list[0].deck_id)}` })
  }

  return (
    <div className="page">
      <div className="topbar">
        <Link to="/" className="icon-btn" aria-label="Back to library">
          <ArrowLeft size={ICON} />
        </Link>
        <h1>Trash</h1>
      </div>
      <p className="small muted">You can restore decks and cards for {TRASH_DAYS} days after deleting them.</p>
      {trashed.length === 0 && cards.length === 0 && <Empty icon={<Trash2 size={40} />} title="Trash is empty" />}
      {trashed.length > 0 && (
        <div className="section">
          <h3 className="section-title">Decks</h3>
          <div className="list">
            {trashed.map((d) => (
              <div className="list-item" key={d.id}>
                <div className="deck-icon">
                  <Layers size={ICON} />
                </div>
                <div className="grow">
                  <div style={{ fontWeight: 600 }}>{deckTitle(d)}</div>
                  <div className="small muted">
                    {data.counts.get(d.id) ?? 0} cards · {daysLeft(d.deleted_at!)} days left
                  </div>
                </div>
                <button className="icon-btn" aria-label={`Restore ${d.title}`} title="Restore" onClick={() => restoreDeck(d.id)}>
                  <RotateCcw size={ICON} />
                </button>
                <button
                  className="icon-btn"
                  aria-label={`Delete ${d.title} forever`}
                  title="Delete forever"
                  onClick={() => confirm(`Delete "${d.title}" forever? This can't be undone.`) && destroyDeck(d.id)}
                >
                  <Trash2 size={ICON} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
      {[...byDeck].map(([deckId, list]) => (
        <div className="section" key={deckId}>
          <div className="row" style={{ marginBottom: 8 }}>
            <h3 className="section-title grow truncate" style={{ margin: 0 }}>Cards from {titleOf(deckId)}</h3>
            {list.length > 1 && (
              <button className="btn btn-ghost small" onClick={() => restore(list)}>
                <RotateCcw size={16} /> Restore all {list.length}
              </button>
            )}
          </div>
          <div className="list">
            {list.map((c) => (
              <div className="list-item" key={c.id}>
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="truncate" style={{ fontWeight: 600 }}>{htmlToText(c.front) || '(no term)'}</div>
                  <div className="small muted truncate">{htmlToText(c.back)}</div>
                  <div className="small muted">{daysLeft(c.deleted_at!)} days left</div>
                </div>
                <button className="icon-btn" aria-label={`Restore ${htmlToText(c.front) || 'card'}`} title="Restore" onClick={() => restore([c])}>
                  <RotateCcw size={ICON} />
                </button>
              </div>
            ))}
          </div>
        </div>
      ))}
      {toast.node}
    </div>
  )
}
