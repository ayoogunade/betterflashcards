import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SavedRound } from './learn'

const store = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
})

const { clearRounds, loadRound, saveRound } = await import('./prefs')
const round = (at: number) => ({ round: {}, roundNo: 2, at }) as unknown as SavedRound

beforeEach(() => store.clear())
afterEach(() => vi.useRealTimers())

describe('saved Learn rounds', () => {
  it('resumes a round for a day, then drops it', () => {
    vi.useFakeTimers({ now: Date.parse('2026-12-26T09:00:00Z') })
    saveRound('deck:a', round(Date.now()))
    vi.setSystemTime(Date.parse('2026-12-27T08:59:00Z'))
    expect(loadRound('deck:a')?.roundNo).toBe(2)
    vi.setSystemTime(Date.parse('2026-12-27T09:00:00Z'))
    expect(loadRound('deck:a')).toBeNull()
  })

  it('keeps one round per key, and saving null removes only that one', () => {
    saveRound('deck:a', round(Date.now()))
    saveRound('all', round(Date.now()))
    saveRound('deck:a', null)
    expect(loadRound('deck:a')).toBeNull()
    expect(loadRound('all')).not.toBeNull()
    clearRounds()
    expect(loadRound('all')).toBeNull()
  })

  it('treats unreadable storage as no saved rounds', () => {
    store.set('bf-rounds', '{not json')
    expect(loadRound('deck:a')).toBeNull()
    saveRound('deck:a', round(Date.now()))
    expect(loadRound('deck:a')).not.toBeNull()
  })
})
