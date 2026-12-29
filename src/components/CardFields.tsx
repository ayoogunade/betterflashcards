import type { Editor } from '@tiptap/react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowLeftRight, Check, Lightbulb, Link2, Plus, Trash2 } from 'lucide-react'
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { hasCloze } from '../lib/cloze'
import { alive, db, deckCards, deleteCard, insertCardAt, isBlankCard, linkedCopies, moveCards, updateCard } from '../lib/db'
import { useDecks } from '../lib/hooks'
import { getPrefs, setPrefs } from '../lib/prefs'
import { highlightClozeSource, renderMath } from '../lib/render'
import type { Card, CardType } from '../lib/types'
import { EditorToolbar, RichEditor } from './RichEditor'
import { Seg, Sheet } from './ui'

/** Debounced card save; flushes on unmount so nothing typed is lost. `saved` turns true once a save lands. */
export function useCardSaver(cardId: string) {
  const pending = useRef<Partial<Card>>({})
  const timer = useRef<ReturnType<typeof setTimeout>>()
  const [saved, setSaved] = useState(false)
  const flush = () => {
    clearTimeout(timer.current)
    const patch = pending.current
    pending.current = {}
    if (Object.keys(patch).length) void updateCard(cardId, patch).then(() => setSaved(true))
  }
  useEffect(() => flush, [cardId]) // eslint-disable-line react-hooks/exhaustive-deps
  const save = (patch: Partial<Card>) => {
    pending.current = { ...pending.current, ...patch }
    setSaved(false)
    clearTimeout(timer.current)
    timer.current = setTimeout(flush, 350)
  }
  return { save, saved }
}

interface FieldsProps {
  card: Card
  focus?: 'front' | 'back'
  onTabOut?: () => void
  onShiftTabOut?: () => void
  /** Extra buttons at the end of the type row (e.g. delete). */
  actions?: ReactNode
}

/** "Also updates 1 copy in X": copies in other decks with a shared tag follow this card's edits. */
function CopiesNote({ card }: { card: Card }) {
  const decks = useLiveQuery(async () => {
    const copies = await linkedCopies(card)
    const titles = (await db.decks.bulkGet([...new Set(copies.map((c) => c.deck_id))])).map((d) => d?.title ?? 'another deck')
    return { n: copies.length, titles }
  }, [card])
  if (!decks?.n) return null
  return (
    <p className="small muted copies-note">
      <Link2 size={14} /> Also updates {decks.n === 1 ? '1 copy' : `${decks.n} copies`} in {decks.titles.join(', ')}
    </p>
  )
}

/** Type switch + the two rich-text sides of one card. Used by the deck editor and the in-study edit sheet. */
export function CardFields({ card, focus = 'front', onTabOut, onShiftTabOut, actions }: FieldsProps) {
  const { save, saved } = useCardSaver(card.id)
  const [type, setType] = useState<CardType>(card.type)
  const [field, setField] = useState<'front' | 'back'>(focus)
  /** null until there is a hint or "Add hint" is pressed. */
  const [hint, setHint] = useState<string | null>(card.hint || null)

  // What the editors show. `latest` tracks typing without re-rendering; `ver` remounts both editors
  // after a swap, so even the one being typed in shows its new text.
  const latest = useRef({ front: card.front, back: card.back })
  const [sides, setSides] = useState(latest.current)
  const [ver, setVer] = useState(0)
  // One toolbar for both sides, so it doesn't jump between Term and Definition.
  const [editors, setEditors] = useState<{ front?: Editor | null; back?: Editor | null }>({})
  useEffect(() => {
    // An outside change (another device, the editor's header buttons), not our own save echoing back.
    if (card.front !== latest.current.front || card.back !== latest.current.back) {
      latest.current = { front: card.front, back: card.back }
      setSides(latest.current)
    }
  }, [card.front, card.back])

  const swap = () => {
    const next = { front: latest.current.back, back: latest.current.front }
    latest.current = next
    setSides(next)
    setVer((v) => v + 1)
    save(next)
  }

  const toggleType = () => {
    const t: CardType = type === 'basic' ? 'cloze' : 'basic'
    setType(t)
    save({ type: t })
  }

  const setFrontAndType = (html: string) => {
    latest.current = { ...latest.current, front: html }
    // Typing {{...}} into a basic card turns it into a cloze card automatically.
    if (type === 'basic' && hasCloze(html)) {
      setType('cloze')
      save({ front: html, type: 'cloze' })
    } else save({ front: html })
  }

  return (
    <div>
      <div className="row" style={{ marginBottom: 8 }}>
        <Seg<CardType>
          label="Card type"
          value={type}
          options={[
            { value: 'basic', label: 'Basic' },
            { value: 'cloze', label: 'Fill in the blank' },
          ]}
          onChange={(t) => t !== type && toggleType()}
        />
        <span className={`saved-tick ${saved ? 'on' : ''}`} role="status">
          {saved && (
            <>
              <Check size={14} /> Saved
            </>
          )}
        </span>
        {type === 'basic' && (
          <button type="button" className="btn btn-ghost small" onClick={swap} aria-label="Swap term and definition (Alt+S)" title="Swap term and definition (Alt+S)">
            <ArrowLeftRight size={16} /> Swap
          </button>
        )}
        {actions}
      </div>
      <EditorToolbar editor={editors[field]} />
      <div className="sides">
        <div onFocusCapture={() => setField('front')}>
          <div className="side-label">{type === 'cloze' ? 'Text with {{blanks}}' : 'Term'}</div>
          <div className="side-box">
            <RichEditor
              key={`${card.id}-front-${ver}`}
              value={sides.front}
              placeholder={type === 'cloze' ? '{{Donald Trump}} was the 45th president' : 'Term'}
              autofocus={ver ? field === 'front' : focus === 'front'}
              focused={field === 'front'}
              onEditor={(e) => setEditors((x) => ({ ...x, front: e }))}
              onChange={setFrontAndType}
              onTab={() => setField('back')}
              onShiftTab={onShiftTabOut}
              onSwap={type === 'basic' ? swap : undefined}
              onToggleType={toggleType}
            />
          </div>
        </div>
        <div onFocusCapture={() => setField('back')}>
          <div className="side-label">{type === 'cloze' ? 'Extra info (optional)' : 'Definition'}</div>
          <div className="side-box">
            <RichEditor
              key={`${card.id}-back-${ver}`}
              value={sides.back}
              placeholder={type === 'cloze' ? 'Shown after flipping' : 'Definition'}
              autofocus={ver ? field === 'back' : focus === 'back'}
              focused={field === 'back'}
              onEditor={(e) => setEditors((x) => ({ ...x, back: e }))}
              onChange={(html) => {
                latest.current = { ...latest.current, back: html }
                save({ back: html })
              }}
              onTab={onTabOut}
              onShiftTab={() => setField('front')}
              onSwap={type === 'basic' ? swap : undefined}
              onToggleType={toggleType}
            />
          </div>
        </div>
      </div>
      {hint === null ? (
        <button type="button" className="btn btn-ghost small" style={{ marginTop: 8 }} onClick={() => setHint('')}>
          <Lightbulb size={16} /> Add hint
        </button>
      ) : (
        <label style={{ display: 'block', marginTop: 10 }}>
          <span className="side-label" style={{ display: 'block' }}>Hint</span>
          <input
            className="input"
            autoFocus={!card.hint}
            value={hint}
            placeholder="Left empty, the hint is the answer's first letters"
            onChange={(e) => {
              setHint(e.target.value)
              save({ hint: e.target.value.trim() || null })
            }}
          />
        </label>
      )}
      <CopiesNote card={card} />
    </div>
  )
}

/** Read-only view of a card's sides; tapping a side opens it for editing. */
export function CardPreview({ card, onOpen }: { card: Card; onOpen: (field: 'front' | 'back') => void }) {
  // Each side acts as a button, so keyboard users can Tab to it and open it with Enter or Space.
  const opens = (field: 'front' | 'back') => ({
    role: 'button',
    tabIndex: 0,
    onClick: () => onOpen(field),
    onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => {
      if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return
      e.preventDefault()
      onOpen(field)
    },
  })
  if (card.type === 'cloze')
    return (
      <div
        className="side-box rich"
        {...opens('front')}
        dangerouslySetInnerHTML={{ __html: renderMath(highlightClozeSource(card.front)) || '<span class="muted">Fill in the blank</span>' }}
      />
    )
  return (
    <div className="sides">
      <div>
        <div className="side-label">Term</div>
        <div
          className={`side-box rich ${card.front ? '' : 'placeholder'}`}
          {...opens('front')}
          dangerouslySetInnerHTML={{ __html: renderMath(card.front) || 'Term' }}
        />
      </div>
      <div>
        <div className="side-label">Definition</div>
        <div
          className={`side-box rich ${card.back ? '' : 'placeholder'}`}
          {...opens('back')}
          dangerouslySetInnerHTML={{ __html: renderMath(card.back) || 'Definition' }}
        />
      </div>
    </div>
  )
}

export interface EditCardSheetProps {
  card: Card
  onClose: () => void
  /** `card` is a fresh blank (quick add): it's removed on close if still empty. */
  fresh?: boolean
  /** Show a deck picker (library quick add); moving remembers the deck for next time. */
  pickDeck?: boolean
  /** Ids of the cards added in this sheet that weren't left empty, on close. */
  onAdded?: (ids: string[]) => void
}

/**
 * The "Edit card" sheet (deck page, quick add, search, study screens). "Add card" adds more cards right
 * after this one in the same sheet; the open card is editable and the others show as previews to tap.
 * New cards left empty are removed when the sheet closes.
 */
export function EditCardSheet({ card, onClose, fresh, pickDeck, onAdded }: EditCardSheetProps) {
  const [ids, setIds] = useState([card.id])
  const [active, setActive] = useState<{ id: string; field: 'front' | 'back' }>({ id: card.id, field: 'front' })
  const created = useRef<string[]>(fresh ? [card.id] : [])
  const live = useLiveQuery(() => db.cards.bulkGet(ids), [ids])
  const cards = ids.map((id, i) => live?.[i] ?? (id === card.id ? card : undefined)).filter((c): c is Card => !!c && !c.deleted_at)
  const deckId = cards[0]?.deck_id ?? card.deck_id
  const decks = useDecks()

  const moveTo = async (to: string) => {
    await moveCards(ids, to)
    setPrefs({ lastDeck: to })
  }

  const add = async () => {
    // Insert after the last card in this sheet, keeping the new cards together in the deck.
    const order = (await deckCards(deckId)).map((c) => c.id)
    const after = Math.max(...ids.map((id) => order.indexOf(id)))
    const c = await insertCardAt(deckId, after + 1)
    created.current.push(c.id)
    setIds((x) => [...x, c.id])
    setActive({ id: c.id, field: 'front' })
  }

  const remove = async (c: Card) => {
    if (!isBlankCard(c) && !confirm('Delete this card?')) return
    await deleteCard(c.id)
    const rest = cards.filter((x) => x.id !== c.id)
    if (!rest.length) return close()
    setIds((x) => x.filter((y) => y !== c.id))
    if (active.id === c.id) setActive({ id: rest[0].id, field: 'front' })
  }

  const deleteBtn = (c: Card) => (
    <button className="icon-btn sm" aria-label="Delete card" title="Delete card" onClick={() => void remove(c)}>
      <Trash2 size={16} />
    </button>
  )

  const close = async () => {
    // Let the open card's debounced save land before checking for empty new cards.
    setActive({ id: '', field: 'front' })
    await new Promise((r) => setTimeout(r, 100))
    const kept: string[] = []
    for (const id of created.current) {
      const c = await db.cards.get(id)
      if (c && !c.deleted_at && isBlankCard(c)) await deleteCard(id)
      else if (c && !c.deleted_at) kept.push(id)
    }
    if (pickDeck && getPrefs().lastDeck !== deckId) setPrefs({ lastDeck: deckId })
    if (kept.length) onAdded?.(kept)
    onClose()
  }

  return (
    <Sheet title={fresh ? (cards.length > 1 ? `New cards (${cards.length})` : 'New card') : cards.length > 1 ? `Edit ${cards.length} cards` : 'Edit card'} onClose={close}>
      {pickDeck && decks && (
        <label className="row" style={{ marginBottom: 10, gap: 8 }}>
          <span className="side-label" style={{ margin: 0 }}>Deck</span>
          <select className="input grow" value={deckId} onChange={(e) => void moveTo(e.target.value)} aria-label="Deck for these cards">
            {decks.decks
              .filter(alive)
              .sort((a, b) => a.title.localeCompare(b.title))
              .map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title || 'Untitled deck'}
                </option>
              ))}
          </select>
        </label>
      )}
      {cards.map((c, i) => (
        <div key={c.id} className={`sheet-card ${active.id === c.id ? 'active' : ''}`}>
          {cards.length > 1 && (
            <div className="row" style={{ marginBottom: 4 }}>
              <span className="side-label grow" style={{ margin: 0 }}>
                {i === 0 ? (fresh ? 'New card' : 'Card') : `New card ${i}`}
              </span>
              {deleteBtn(c)}
            </div>
          )}
          {active.id === c.id ? (
            <CardFields
              key={c.id}
              card={c}
              focus={active.field}
              actions={cards.length === 1 && deleteBtn(c)}
              onTabOut={() => {
                const next = cards[i + 1]
                if (next) setActive({ id: next.id, field: 'front' })
                else void add()
              }}
              onShiftTabOut={() => {
                const prev = cards[i - 1]
                if (prev) setActive({ id: prev.id, field: 'back' })
              }}
            />
          ) : (
            <CardPreview card={c} onOpen={(field) => setActive({ id: c.id, field })} />
          )}
        </div>
      ))}
      <button className="btn btn-block" style={{ marginTop: 12, borderStyle: 'dashed' }} onClick={() => void add()}>
        <Plus size={18} /> Add card
      </button>
      <button className="btn btn-primary btn-block" style={{ marginTop: 10 }} onClick={() => void close()}>
        Done
      </button>
    </Sheet>
  )
}
