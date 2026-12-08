import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { addCard, createDeck, db, linkedCopies, updateCard, updateDeck } from './db'

async function twoDecks(tagsA: string[], tagsB: string[]) {
  const a = await createDeck('A')
  const b = await createDeck('B')
  await updateDeck(a.id, { tags: tagsA })
  await updateDeck(b.id, { tags: tagsB })
  const x = await addCard(a.id, { type: 'basic', front: '<p>Term</p>', back: '<p>Def</p>' })
  const y = await addCard(b.id, { type: 'basic', front: '<p>Term </p>', back: '<p><strong>Def</strong></p>' })
  return { x, y }
}

describe('linked copies across decks with a shared tag', () => {
  beforeEach(async () => {
    await Promise.all(db.tables.map((t) => t.clear()))
  })

  it('edits, stars, suspends and deletes carry over both ways', async () => {
    const { x, y } = await twoDecks(['os'], ['os', 'other'])
    expect((await linkedCopies(x)).map((c) => c.id)).toEqual([y.id])
    await updateCard(x.id, { back: '<p>New def</p>', starred: true })
    expect((await db.cards.get(y.id))?.back).toBe('<p>New def</p>')
    expect((await db.cards.get(y.id))?.starred).toBe(true)
    await updateCard(y.id, { front: '<p>Term 2</p>', suspended: true })
    expect((await db.cards.get(x.id))?.front).toBe('<p>Term 2</p>')
    expect((await db.cards.get(x.id))?.suspended).toBe(true)
    await updateCard(x.id, { deleted_at: new Date().toISOString() })
    expect((await db.cards.get(y.id))?.deleted_at).toBeTruthy()
    await updateCard(x.id, { deleted_at: null })
    expect((await db.cards.get(y.id))?.deleted_at).toBeNull()
  })

  it('keeps order, deck and progress per copy', async () => {
    const { x, y } = await twoDecks(['os'], ['os'])
    await updateCard(x.id, { sort_order: 9, front: '<p>T</p>' })
    const copy = await db.cards.get(y.id)
    expect(copy?.sort_order).toBe(y.sort_order)
    expect(copy?.front).toBe('<p>T</p>')
  })

  it('does not link without a shared tag, or different text, or blank cards', async () => {
    const { x } = await twoDecks(['os'], ['math'])
    expect(await linkedCopies(x)).toEqual([])
    await updateDeck(x.deck_id, { tags: ['math'] })
    const other = await addCard(x.deck_id, { type: 'basic', front: '<p>Term</p>', back: '<p>Other</p>' })
    expect(await linkedCopies(other)).toEqual([])
    const blankA = await addCard(x.deck_id, { type: 'basic', front: '', back: '' })
    const decks = await db.decks.toArray()
    await addCard(decks.find((d) => d.id !== x.deck_id)!.id, { type: 'basic', front: '', back: '' })
    expect(await linkedCopies(blankA)).toEqual([])
  })
})
