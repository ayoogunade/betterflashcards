import { Copy } from 'lucide-react'
import { useMemo, useState } from 'react'
import { applyDeckText } from '../lib/db'
import { deckToText, planDeckText } from '../lib/importParser'
import { plural } from '../lib/plural'
import type { Card } from '../lib/types'
import { Sheet } from './ui'

/** The deck as `term ~ definition *` text, the way it would have been imported. Editable. */
export function DeckTextSheet({ deckId, cards, onClose, onDone }: { deckId: string; cards: Card[]; onClose: () => void; onDone: (msg: string) => void }) {
  // Snapshot the cards on open so live updates don't shift the rows being edited.
  const [base] = useState(cards)
  const [text, setText] = useState(() => deckToText(base))
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const plan = useMemo(() => planDeckText(base, text), [base, text])
  const { changed, added, removed } = plan
  const summary = [changed && `${changed} changed`, added && `${added} added`, removed.length && `${removed.length} removed`].filter(Boolean).join(', ')

  const save = async () => {
    if (removed.length && !confirm(`This removes ${plural(removed.length, 'card')} and their progress. Save anyway?`)) return
    setBusy(true)
    await applyDeckText(deckId, base, plan)
    onDone(summary)
  }

  return (
    <Sheet title="Deck as text" onClose={onClose}>
      <p className="small muted" style={{ marginTop: 0 }}>
        Each card is <b>term</b> <code>~</code> <b>definition</b>, and rows end with <code>*</code>. Use <code>\~</code> or <code>\*</code> for the characters themselves. Cards you
        change here become plain text; the rest keep their formatting.
      </p>
      <textarea className="textarea" style={{ minHeight: 280 }} value={text} onChange={(e) => setText(e.target.value)} aria-label="Deck as text" spellCheck={false} />
      <div className="small muted" style={{ margin: '10px 0 6px' }}>
        {plan.steps.length} cards
        {summary && <span style={{ color: 'var(--st-learning)' }}> · {summary}</span>}
      </div>
      <div className="row" style={{ marginTop: 8 }}>
        <button
          className="btn"
          onClick={async () => {
            await navigator.clipboard.writeText(text)
            setCopied(true)
            setTimeout(() => setCopied(false), 1500)
          }}
        >
          <Copy size={18} /> {copied ? 'Copied' : 'Copy'}
        </button>
        <button className="btn btn-primary grow" disabled={!summary || busy} onClick={save}>
          Save changes
        </button>
      </div>
    </Sheet>
  )
}
