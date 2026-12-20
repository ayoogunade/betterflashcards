import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { addCard, createDeck, createFolder, db, deckCards, moveCards, updateCard, updateDeck } from './db'
import { applyShare, codeFromLink, folderIdFor, folderSnapshot, localId, type SharedFolder } from './share'

const CODE = '0123456789abcdef0123456789abcdef'

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()))
})

/** The owner's folder, as a snapshot; the owner's rows are then cleared so the DB plays the friend's device. */
async function ownerFolder() {
  const f = await createFolder('Biology')
  const d = await createDeck('Cells', f.id)
  const a = await addCard(d.id, { type: 'basic', front: '<p>mitochondria</p>', back: '<p>powerhouse</p>', starred: true })
  const b = await addCard(d.id, { type: 'basic', front: '<p>osmosis</p>', back: '<p>water</p>' })
  const e = await createDeck('Genes', f.id)
  await addCard(e.id, { type: 'basic', front: '<p>allele</p>', back: '<p>gene variant</p>' })
  return { f, d, a, b, e }
}

async function asFriend(snap: SharedFolder, at = '2026-12-18T00:00:00Z') {
  const owner = JSON.parse(JSON.stringify(snap)) as SharedFolder
  return applyShare(CODE, owner, at)
}

describe('shared folders', () => {
  it('finds the code in a pasted link', () => {
    expect(codeFromLink(`https://betterflashcards.vercel.app/s/${CODE}`)).toBe(CODE)
    expect(codeFromLink(` ${CODE.toUpperCase()} `)).toBe(CODE)
    expect(codeFromLink('https://example.com/deck/abc')).toBeNull()
  })

  it('adds the folder with its decks and cards, without stars or study data', async () => {
    const { f } = await ownerFolder()
    const snap = await folderSnapshot((await db.folders.get(f.id))!)
    await Promise.all(db.tables.map((t) => t.clear()))

    const res = await asFriend(snap)
    expect(res.added).toBe(3)
    const folder = (await db.folders.get(folderIdFor(CODE)))!
    expect(folder.name).toBe('Biology')
    expect(folder.follow?.code).toBe(CODE)
    const decks = await db.decks.where('folder_id').equals(folder.id).toArray()
    expect(decks.map((d) => d.title).sort()).toEqual(['Cells', 'Genes'])
    const cards = await deckCards(decks.find((d) => d.title === 'Cells')!.id)
    expect(cards.map((c) => c.front)).toEqual(['<p>mitochondria</p>', '<p>osmosis</p>'])
    expect(cards.every((c) => !c.starred)).toBe(true)
    expect(await db.cardStates.count()).toBe(3)
  })

  it("an update applies the owner's edits and keeps the friend's progress and own cards", async () => {
    const { f, d, a, b, e } = await ownerFolder()
    const v1 = await folderSnapshot((await db.folders.get(f.id))!)

    // Owner edits after sharing: one card changed, one removed, one added, a deck removed.
    await new Promise((r) => setTimeout(r, 5))
    await updateCard(a.id, { back: '<p>makes ATP</p>' })
    await updateCard(b.id, { deleted_at: new Date().toISOString() })
    await addCard(d.id, { type: 'basic', front: '<p>ribosome</p>', back: '<p>makes protein</p>' })
    await updateDeck(e.id, { folder_id: null })
    const v2 = await folderSnapshot((await db.folders.get(f.id))!)
    await Promise.all(db.tables.map((t) => t.clear()))

    // Friend adds it, studies a card, stars one, adds their own card.
    await asFriend(v1)
    const fa = localId(CODE, a.id)
    const fb = localId(CODE, b.id)
    const fd = localId(CODE, d.id)
    await db.cardStates.update(`${fa}:0`, { status: 'mastered', streak: 3 })
    await db.cards.update(fa, { starred: true })
    const own = await addCard(fd, { type: 'basic', front: '<p>my card</p>', back: '<p>mine</p>' })

    const res = await asFriend(v2, '2026-12-19T00:00:00Z')
    expect(res).toEqual({ added: 1, updated: 1, removed: 1 })
    const cards = await deckCards(fd)
    expect(cards.find((c) => c.id === fa)?.back).toBe('<p>makes ATP</p>')
    expect(cards.find((c) => c.id === fa)?.starred).toBe(true)
    expect((await db.cardStates.get(`${fa}:0`))?.status).toBe('mastered')
    expect(cards.some((c) => c.id === fb)).toBe(false)
    expect(cards.some((c) => c.id === own.id)).toBe(true)
    expect(cards.some((c) => c.front === '<p>ribosome</p>')).toBe(true)
    expect((await db.decks.get(localId(CODE, e.id)))?.deleted_at).toBeTruthy()
    expect((await db.folders.get(folderIdFor(CODE)))?.follow?.at).toBe('2026-12-19T00:00:00Z')
  })

  it("leaves a friend's edit alone until the owner changes that card", async () => {
    const { f, a } = await ownerFolder()
    const snap = await folderSnapshot((await db.folders.get(f.id))!)
    await Promise.all(db.tables.map((t) => t.clear()))
    await asFriend(snap)
    const fa = localId(CODE, a.id)
    await db.cards.update(fa, { back: '<p>friend wording</p>' })
    await asFriend(snap, '2026-12-19T00:00:00Z')
    expect((await db.cards.get(fa))?.back).toBe('<p>friend wording</p>')
  })

  it("follows a card the owner moved to another deck, and a deck moved back out of the friend's Trash", async () => {
    const { f, d, a, e } = await ownerFolder()
    const v1 = await folderSnapshot((await db.folders.get(f.id))!)
    await new Promise((r) => setTimeout(r, 5))
    await updateDeck(e.id, { folder_id: null })
    const v2 = await folderSnapshot((await db.folders.get(f.id))!)
    await new Promise((r) => setTimeout(r, 5))
    await updateDeck(e.id, { folder_id: f.id })
    await moveCards([a.id], e.id)
    const v3 = await folderSnapshot((await db.folders.get(f.id))!)
    await Promise.all(db.tables.map((t) => t.clear()))

    await asFriend(v1)
    await asFriend(v2, '2026-12-19T00:00:00Z')
    const fe = localId(CODE, e.id)
    expect((await db.decks.get(fe))?.deleted_at).toBeTruthy()
    await asFriend(v3, '2026-12-20T00:00:00Z')
    expect((await db.decks.get(fe))?.deleted_at).toBeNull()
    const fa = localId(CODE, a.id)
    expect((await deckCards(fe)).some((c) => c.id === fa)).toBe(true)
    expect((await deckCards(localId(CODE, d.id))).some((c) => c.id === fa)).toBe(false)
    expect((await db.cardStates.get(`${fa}:0`))?.deck_id).toBe(fe)
  })
})
