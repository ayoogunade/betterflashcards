import { describe, expect, it } from 'vitest'
import { sortDecks } from './deckSort'
import { DEFAULT_DECK_SETTINGS, type Deck } from './types'

const deck = (title: string, extra: Partial<Deck> = {}): Deck => ({
  id: title,
  title,
  description: '',
  tags: [],
  pinned: false,
  settings: DEFAULT_DECK_SETTINGS,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  ...extra,
})

const stats = { due: (d: Deck) => (d.title === 'b' ? 5 : 0), count: (d: Deck) => d.title.length }
const titles = (ds: Deck[]) => ds.map((d) => d.title)

describe('deck sort', () => {
  it('A to Z is natural and ignores case', () => {
    const ds = [deck('Lecture 10'), deck('lecture 2'), deck('Algebra')]
    expect(titles(sortDecks(ds, 'az', stats))).toEqual(['Algebra', 'lecture 2', 'Lecture 10'])
    expect(titles(sortDecks(ds, 'za', stats))).toEqual(['Lecture 10', 'lecture 2', 'Algebra'])
  })
  it('recently studied puts never-studied decks last, A to Z', () => {
    const ds = [deck('z'), deck('a'), deck('m', { last_studied_at: '2026-02-01T00:00:00Z' })]
    expect(titles(sortDecks(ds, 'studied', stats))).toEqual(['m', 'a', 'z'])
  })
  it('newest and oldest use the creation date', () => {
    const ds = [deck('old'), deck('new', { created_at: '2026-03-01T00:00:00Z' })]
    expect(titles(sortDecks(ds, 'newest', stats))).toEqual(['new', 'old'])
    expect(titles(sortDecks(ds, 'oldest', stats))).toEqual(['old', 'new'])
  })
  it('most due and most cards, ties A to Z', () => {
    const ds = [deck('c'), deck('a'), deck('b')]
    expect(titles(sortDecks(ds, 'due', stats))).toEqual(['b', 'a', 'c'])
    expect(titles(sortDecks([deck('bb'), deck('ccc'), deck('a')], 'cards', stats))).toEqual(['ccc', 'bb', 'a'])
  })
})
