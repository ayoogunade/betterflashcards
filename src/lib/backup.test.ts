import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { exportAll, exportDeck, importBackup, importFile } from './backup'
import { addCard, createDeck, db, deckCards, updateCard, updateDeck } from './db'

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()))
})

describe('full backup', () => {
  it('restores every table into an empty device and marks it for a full push', async () => {
    const d = await createDeck('Chemistry')
    const c = await addCard(d.id, { type: 'basic', front: 'H2O', back: 'Water' })
    await db.reviewLogs.add({ id: 'r1', card_id: c.id, deck_id: d.id, sub_index: 0, mode: 'learn', rating: 'got', duration_ms: 900, reviewed_at: '2026-12-26T10:00:00.000Z' })
    const text = JSON.stringify(await exportAll())

    await Promise.all(db.tables.map((t) => t.clear()))
    await db.meta.put({ key: 'pushedAt', value: '2026-12-26T00:00:00.000Z' })
    // Deck, card, the card's study state and the review.
    expect(await importBackup(text)).toBe(4)
    expect((await db.decks.get(d.id))!.title).toBe('Chemistry')
    expect((await deckCards(d.id)).map((x) => x.back)).toEqual(['Water'])
    expect((await db.reviewLogs.get('r1'))!.rating).toBe('got')
    expect(await db.cardStates.where('card_id').equals(c.id).count()).toBe(1)
    expect(await db.meta.get('pushedAt')).toBeUndefined()
  })

  it('an old backup never overwrites newer edits', async () => {
    const d = await createDeck('Old title')
    const c = await addCard(d.id, { type: 'basic', front: 'Q', back: 'old' })
    const text = JSON.stringify(await exportAll())
    await new Promise((r) => setTimeout(r, 5))
    await updateDeck(d.id, { title: 'New title' })
    await updateCard(c.id, { back: 'new' })

    await importBackup(text)
    expect((await db.decks.get(d.id))!.title).toBe('New title')
    expect((await db.cards.get(c.id))!.back).toBe('new')
  })

  it('rejects files from other apps', async () => {
    await expect(importBackup(JSON.stringify({ tables: {} }))).rejects.toThrow('Not a BetterFlashcards file')
    await expect(importFile(JSON.stringify({ app: 'other', kind: 'deck', deck: {} }))).rejects.toThrow('Not a BetterFlashcards file')
    await expect(importBackup('not json')).rejects.toThrow()
  })
})

describe('shared deck file', () => {
  it('leaves out the exam date and ids unless asked, and skips blank cards with ids', async () => {
    const d = await createDeck('Bio')
    await updateDeck(d.id, { tags: ['cells'], settings: { ...d.settings, examDate: '2027-01-10', roundSize: 5 } })
    await addCard(d.id, { type: 'basic', front: 'Cell', back: 'Unit of life', hint: 'small' }, 0)
    await addCard(d.id, { type: 'basic', front: '<p></p>', back: '' }, 1)
    const deck = (await db.decks.get(d.id))!

    const plain = await exportDeck(deck)
    expect(plain.id).toBeUndefined()
    expect(plain.deck).toMatchObject({ title: 'Bio', tags: ['cells'], settings: { examDate: null, roundSize: 5 } })
    expect(plain.cards).toHaveLength(2)
    expect(plain.cards[0]).toEqual({ type: 'basic', front: 'Cell', back: 'Unit of life', hint: 'small' })

    const withIds = await exportDeck(deck, true)
    expect(withIds).toMatchObject({ id: d.id, u: deck.updated_at })
    expect(withIds.cards).toHaveLength(1)
    expect(withIds.cards[0].id).toBeTruthy()
    expect(withIds.cards[0].u).toBeTruthy()
  })

  it('imports as a new deck with fresh ids, so importing twice makes two decks', async () => {
    const d = await createDeck('Spanish')
    await updateDeck(d.id, { description: 'Verbs', settings: { ...d.settings, roundSize: 3 } })
    await addCard(d.id, { type: 'basic', front: 'ser', back: 'to be' }, 0)
    await addCard(d.id, { type: 'basic', front: 'tener', back: 'to have' }, 1)
    const text = JSON.stringify(await exportDeck((await db.decks.get(d.id))!))

    expect(await importFile(text)).toBe('Added "Spanish" (2 cards)')
    await importFile(text)
    const decks = await db.decks.toArray()
    expect(decks).toHaveLength(3)
    const copy = decks.find((x) => x.id !== d.id)!
    expect(copy).toMatchObject({ description: 'Verbs', settings: { roundSize: 3 } })
    const cards = await deckCards(copy.id)
    expect(cards.map((c) => c.front)).toEqual(['ser', 'tener'])
    expect(cards.every((c) => c.deck_id === copy.id)).toBe(true)
  })

  it('fills gaps in a hand-written deck file', async () => {
    const msg = await importFile(JSON.stringify({ app: 'betterflashcards', kind: 'deck', version: 1, deck: { title: '' }, cards: [{ type: 'basic', back: 'only a back' }] }))
    expect(msg).toBe('Added "Shared deck" (1 card)')
    const deck = (await db.decks.toArray())[0]
    expect(deck).toMatchObject({ description: '', tags: [] })
    expect((await deckCards(deck.id))[0]).toMatchObject({ front: '', back: 'only a back' })
  })
})
