import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { addCard, cardSaves, createDeck, db, deckCards, moveId, removeBlankCards, updateCard } from './db'

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()))
})

describe('leaving the deck editor', () => {
  it('keeps a card whose typing is still being saved', async () => {
    const deck = await createDeck('A')
    const card = await addCard(deck.id, { type: 'basic', front: '', back: '' })
    // Unmounting runs the editor's cleanup first, then the open card flushes its debounced save.
    const removing = cardSaves().then(() => removeBlankCards(deck.id))
    const saving = updateCard(card.id, { front: '<p>typed</p>' })
    expect(await removing).toBe(0)
    await saving
    expect((await deckCards(deck.id)).map((c) => c.front)).toEqual(['<p>typed</p>'])
  })

  it('still removes cards left empty', async () => {
    const deck = await createDeck('A')
    await addCard(deck.id, { type: 'basic', front: '', back: '' })
    expect(await removeBlankCards(deck.id)).toBe(1)
    expect(await deckCards(deck.id)).toEqual([])
  })
})

describe('dragging a card onto another', () => {
  it('lands where the target was, in both directions', () => {
    expect(moveId(['a', 'b', 'c'], 'a', 'b')).toEqual(['b', 'a', 'c'])
    expect(moveId(['a', 'b', 'c'], 'a', 'c')).toEqual(['b', 'c', 'a'])
    expect(moveId(['a', 'b', 'c'], 'c', 'a')).toEqual(['c', 'a', 'b'])
    expect(moveId(['a', 'b', 'c'], 'b', 'b')).toEqual(['a', 'b', 'c'])
  })
})
