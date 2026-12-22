import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { addCard, createDeck, createFolder, db, deleteCard, deleteFolder, deletedCards, isSkipped, recordReview, restoreCards, setCardsDeleted, tomorrow, undoReview, updateCard, updateDeck } from './db'
import { studyStates } from './hooks'
import { LEECH_AT, answerRound, matchesFilter, restoreRound, startRound } from './learn'
import { plural } from './plural'

const basic = (n: number) => ({ type: 'basic' as const, front: `<p>T${n}</p>`, back: `<p>D${n}</p>` })

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()))
})

describe('resuming a Learn round', () => {
  it('keeps the position, misses and queue', () => {
    const round = answerRound(startRound(['a', 'b', 'c']), false)
    expect(restoreRound(round, new Set(['a', 'b', 'c']))).toEqual(round)
  })

  it('drops cards that can no longer be studied, and gives up when none are left', () => {
    const round = answerRound(startRound(['a', 'b', 'c']), true)
    expect(restoreRound(round, new Set(['a', 'c']))).toMatchObject({ queue: ['a', 'c'], pos: 1 })
    expect(restoreRound(round, new Set(['a']))).toBeNull()
  })
})

describe('skip until tomorrow', () => {
  it('leaves the card out of study until then', async () => {
    const deck = await createDeck('A')
    const card = await addCard(deck.id, basic(1))
    await addCard(deck.id, basic(2))
    await updateCard(card.id, { skip_until: tomorrow() })
    const data = { deck, cards: await db.cards.toArray(), states: await db.cardStates.toArray() }
    expect(studyStates(data, false).map((s) => s.card_id)).not.toContain(card.id)
    expect(studyStates(data, false)).toHaveLength(1)
    expect(isSkipped({ skip_until: new Date(Date.now() - 1000).toISOString() })).toBe(false)
  })
})

describe('deleted cards', () => {
  it('are listed for 30 days and come back with their progress', async () => {
    const deck = await createDeck('A')
    const card = await addCard(deck.id, basic(1))
    const old = await addCard(deck.id, basic(2))
    await db.cardStates.update(`${card.id}:0`, { status: 'mastered', streak: 2 })
    await deleteCard(card.id)
    await updateCard(old.id, { deleted_at: new Date(Date.now() - 31 * 86_400_000).toISOString() })
    expect((await deletedCards()).map((c) => c.id)).toEqual([card.id])
    await restoreCards([card.id])
    expect(await deletedCards()).toEqual([])
    expect((await db.cardStates.get(`${card.id}:0`))?.status).toBe('mastered')
  })
})

describe('folders', () => {
  it('deleting one keeps its decks, and undo puts them back', async () => {
    const f = await createFolder('F')
    const deck = await createDeck('A')
    await updateDeck(deck.id, { folder_id: f.id })
    const undo = await deleteFolder(f.id)
    expect((await db.decks.get(deck.id))?.folder_id).toBeNull()
    await undo()
    expect((await db.decks.get(deck.id))?.folder_id).toBe(f.id)
    expect((await db.folders.get(f.id))?.deleted_at).toBeNull()
  })
})

it('filters match by status, star and leech', async () => {
  const deck = await createDeck('A')
  const card = await addCard(deck.id, basic(1))
  const st = (await db.cardStates.get(`${card.id}:0`))!
  expect(matchesFilter('new', st, card)).toBe(true)
  expect(matchesFilter('starred', st, card)).toBe(false)
  expect(matchesFilter('starred', st, { starred: true })).toBe(true)
  expect(matchesFilter('leech', { ...st, lapses: LEECH_AT }, card)).toBe(true)
})

describe('recording an answer', () => {
  it('saves the state and log, and undo takes both back', async () => {
    const deck = await createDeck('D')
    const card = await addCard(deck.id, basic(1))
    const prev = (await db.cardStates.where('card_id').equals(card.id).first())!
    const logId = await recordReview({ ...prev, know_pile: 'know' }, 'flashcards', 'know', Date.now() - 500)
    const log = (await db.reviewLogs.get(logId))!
    expect(log).toMatchObject({ card_id: card.id, deck_id: deck.id, sub_index: prev.sub_index, mode: 'flashcards', rating: 'know' })
    expect(log.duration_ms).toBeGreaterThanOrEqual(500)
    expect((await db.cardStates.get(prev.key))!.know_pile).toBe('know')
    expect((await db.decks.get(deck.id))!.last_studied_at).toBeTruthy()
    await undoReview(prev, logId)
    expect(await db.cardStates.get(prev.key)).toEqual(prev)
    expect(await db.reviewLogs.get(logId)).toBeUndefined()
  })
})

describe('bulk deleting cards', () => {
  it('soft-deletes and restores without touching other cards', async () => {
    const deck = await createDeck('D')
    const [a, b] = [await addCard(deck.id, basic(1)), await addCard(deck.id, basic(2))]
    await setCardsDeleted([a.id], true)
    expect((await db.cards.get(a.id))!.deleted_at).toBeTruthy()
    expect((await db.cards.get(b.id))!.deleted_at).toBeFalsy()
    await setCardsDeleted([a.id], false)
    expect((await db.cards.get(a.id))!.deleted_at).toBeNull()
  })
})

describe('plural', () => {
  it('uses the singular only for exactly one', () => {
    expect([plural(0, 'card'), plural(1, 'card'), plural(2, 'copy', 'copies')]).toEqual(['0 cards', '1 card', '2 copies'])
  })
})
