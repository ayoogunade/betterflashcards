// How the library orders the decks inside a folder. Chosen per folder, kept per device.

import type { Deck } from './types'

export type DeckSort = 'az' | 'za' | 'studied' | 'newest' | 'oldest' | 'due' | 'cards'

export const DEFAULT_DECK_SORT: DeckSort = 'az'

export const DECK_SORTS: { id: DeckSort; label: string }[] = [
  { id: 'az', label: 'Name, A to Z' },
  { id: 'za', label: 'Name, Z to A' },
  { id: 'studied', label: 'Recently studied' },
  { id: 'newest', label: 'Newest first' },
  { id: 'oldest', label: 'Oldest first' },
  { id: 'due', label: 'Most due' },
  { id: 'cards', label: 'Most cards' },
]

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/** Natural order, ignoring case: "Lecture 2" before "Lecture 10". */
export const byName = (a: string, b: string) => collator.compare(a, b)

const title = (d: Deck) => d.title || 'Untitled deck'
const studied = (d: Deck) => d.last_studied_at ?? ''

/** A sorted copy. Ties fall back to A to Z, so the order never jumps around. */
export function sortDecks(decks: Deck[], sort: DeckSort, stats: { due: (d: Deck) => number; count: (d: Deck) => number }): Deck[] {
  const az = (a: Deck, b: Deck) => byName(title(a), title(b))
  const cmp: Record<DeckSort, (a: Deck, b: Deck) => number> = {
    az,
    za: (a, b) => az(b, a),
    studied: (a, b) => studied(b).localeCompare(studied(a)),
    newest: (a, b) => b.created_at.localeCompare(a.created_at),
    oldest: (a, b) => a.created_at.localeCompare(b.created_at),
    due: (a, b) => stats.due(b) - stats.due(a),
    cards: (a, b) => stats.count(b) - stats.count(a),
  }
  return decks.slice().sort((a, b) => cmp[sort](a, b) || az(a, b))
}
