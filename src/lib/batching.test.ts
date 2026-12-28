import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { beforeEach, describe, expect, it } from 'vitest'
import { importDeck } from './backup'
import { addCard, copyIntoNewDeck, createDeck, createFolder, db, deckCards, deleteCard, deleteFolder, restoreCards, updateCard, updateDeck } from './db'

// Every committed write makes every live query (the library loads all cards) run again, so a
// multi-row edit should commit once, not once per row.
let commits = 0
Dexie.on('storagemutated', () => commits++)
const flush = () => new Promise((r) => setTimeout(r, 20))
async function countCommits(fn: () => Promise<unknown>) {
  await flush()
  commits = 0
  await fn()
  await flush()
  return commits
}
const basic = (n: number) => ({ type: 'basic' as const, front: `<p>T${n}</p>`, back: `<p>D${n}</p>` })

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()))
})

describe('bulk edits commit once', () => {
  it('copies, restores and imports a deck in one transaction', async () => {
    const deck = await createDeck('A')
    for (let i = 0; i < 5; i++) await addCard(deck.id, basic(i), i)
    expect(await countCommits(() => copyIntoNewDeck([deck.id], 'B'))).toBe(1)
    const cards = await deckCards(deck.id)
    for (const c of cards) await deleteCard(c.id)
    expect(await countCommits(() => restoreCards(cards.map((c) => c.id)))).toBe(1)
    expect(await deckCards(deck.id)).toHaveLength(5)
    const shared = { app: 'betterflashcards', kind: 'deck', version: 1, deck: { title: 'S', description: '', tags: [], settings: deck.settings }, cards: [basic(1), basic(2)] }
    expect(await countCommits(() => importDeck(shared as never))).toBe(1)
  })

  it('adds and edits a single card in one transaction', async () => {
    const deck = await createDeck('A')
    let id = ''
    expect(await countCommits(async () => (id = (await addCard(deck.id, basic(1))).id))).toBe(1)
    expect(await countCommits(() => updateCard(id, { front: '<p>new</p>' }))).toBe(1)
  })

  it('deletes and restores a folder in one transaction each', async () => {
    const f = await createFolder('F')
    for (let i = 0; i < 3; i++) await updateDeck((await createDeck(`d${i}`)).id, { folder_id: f.id })
    let undo: () => Promise<void> = async () => {}
    expect(await countCommits(async () => (undo = await deleteFolder(f.id)))).toBe(1)
    expect(await countCommits(undo)).toBe(1)
    expect(await db.decks.where('folder_id').equals(f.id).count()).toBe(3)
  })
})
