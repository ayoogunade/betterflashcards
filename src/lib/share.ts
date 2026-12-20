// Shared folders. The owner publishes a snapshot of one folder to `bf_shares` under a random code
// and republishes it whenever sync sees it changed. Anyone with the link gets a copy that keeps
// following: the owner's edits overwrite theirs, while their progress, stars and own cards stay.

import { exportDeck, type SharedDeck } from './backup'
import { alive, db, now, syncStates, uid } from './db'
import { getPrefs } from './prefs'
import { supabase } from './supabase'
import { DEFAULT_DECK_SETTINGS, type Card, type Deck, type Folder } from './types'

export interface SharedFolder {
  app: 'betterflashcards'
  kind: 'folder'
  version: 1
  name: string
  decks: SharedDeck[]
}

export const shareLink = (code: string) => `${location.origin}/s/${code}`

/** Pull the code out of a pasted link (or a bare code). */
export function codeFromLink(text: string): string | null {
  const m = text.trim().match(/(?:\/s\/)?([0-9a-f]{32})\/?$/i)
  return m ? m[1].toLowerCase() : null
}

/**
 * Copies get ids derived from the share code and the owner's ids, so every later version finds
 * the same rows again, and a card the friend added (a plain id) is never touched.
 */
const prefix = (code: string) => `${code.slice(0, 12)}-`
export const localId = (code: string, sourceId: string) => prefix(code) + sourceId
export const folderIdFor = (code: string) => localId(code, 'folder')

export async function folderSnapshot(folder: Folder): Promise<SharedFolder> {
  const decks = (await db.decks.where('folder_id').equals(folder.id).toArray()).filter(alive).sort((a, b) => a.created_at.localeCompare(b.created_at))
  return { app: 'betterflashcards', kind: 'folder', version: 1, name: folder.name, decks: await Promise.all(decks.map((d) => exportDeck(d, true))) }
}

/** Short fingerprint of a snapshot, so sync republishes only what changed. */
export function fingerprint(text: string): string {
  let h = 5381
  for (let i = 0; i < text.length; i++) h = (h * 33) ^ text.charCodeAt(i)
  return `${text.length}:${(h >>> 0).toString(36)}`
}

// ---- Owner ----

async function publish(folder: Folder, force = false) {
  const code = folder.share_code!
  const data = await folderSnapshot(folder)
  const print = fingerprint(JSON.stringify(data))
  const metaKey = `shared:${code}`
  if (!force && (await db.meta.get(metaKey))?.value === print) return
  const { error } = await supabase!.from('bf_shares').upsert({ code, folder_id: folder.id, data })
  if (error) throw error
  await db.meta.put({ key: metaKey, value: print })
}

/** Republish every shared folder that changed since it was last published. Runs after each sync push. */
export async function publishShares() {
  for (const f of await db.folders.toArray()) if (alive(f) && f.share_code) await publish(f)
}

/** Start sharing a folder (or reuse its code) and return the link. Needs a signed-in account. */
export async function startSharing(folderId: string): Promise<string> {
  const folder = await db.folders.get(folderId)
  if (!folder) throw new Error('Folder not found')
  const code = folder.share_code ?? uid().replace(/-/g, '')
  const shared = { ...folder, share_code: code, updated_at: now() }
  await publish(shared, true)
  await db.folders.put(shared)
  return shareLink(code)
}

/** Remove the shared copy from the server. Friends keep what they have; it stops updating. */
export async function stopSharing(folderId: string) {
  const folder = await db.folders.get(folderId)
  if (!folder?.share_code) return
  const { error } = await supabase!.from('bf_shares').delete().eq('code', folder.share_code)
  if (error) throw error
  await db.meta.delete(`shared:${folder.share_code}`)
  await db.folders.update(folderId, { share_code: null, updated_at: now() })
}

// ---- Friend ----

/** null when no such share exists (wrong link, or the owner stopped sharing). `data` is null when `since` is current. */
export async function fetchShare(code: string, since?: string | null): Promise<{ data: SharedFolder | null; updated_at: string } | null> {
  if (!supabase) throw new Error('Sharing needs the online version of the app')
  const { data, error } = await supabase.rpc('bf_get_share', { share_code: code, since: since ?? null })
  if (error) throw error
  return (data as { data: SharedFolder | null; updated_at: string }[] | null)?.[0] ?? null
}

export interface ApplyResult {
  added: number
  updated: number
  removed: number
}

/**
 * Add a shared folder or bring a followed one up to date. Decks and cards the owner edited since
 * the last applied version overwrite the copy; ones they removed go to the friend's Trash.
 * Study progress, stars, suspensions, deck options and cards the friend added are left alone.
 */
export async function applyShare(code: string, data: SharedFolder, at: string): Promise<ApplyResult> {
  const fid = folderIdFor(code)
  const t = now()
  const res: ApplyResult = { added: 0, updated: 0, removed: 0 }
  await db.transaction('rw', [db.folders, db.decks, db.cards, db.cardStates, db.tombstones], async () => {
    const prev = await db.folders.get(fid)
    const since = prev?.follow?.code === code ? prev.follow.stamp : ''
    const newer = (u?: string) => !since || (u ?? '') > since
    let stamp = since
    const keepDecks = new Set<string>()

    for (const sd of data.decks) {
      if (!sd.id) continue
      const did = localId(code, sd.id)
      keepDecks.add(did)
      if (sd.u && sd.u > stamp) stamp = sd.u
      const deck = await db.decks.get(did)
      const { title, description, tags } = sd.deck
      if (!deck) {
        const fresh: Deck = {
          id: did,
          title,
          description: description ?? '',
          tags: tags ?? [],
          folder_id: fid,
          pinned: false,
          settings: { ...DEFAULT_DECK_SETTINGS, ...getPrefs().deckDefaults, ...sd.deck.settings, examDate: null },
          created_at: t,
          updated_at: t,
          last_studied_at: null,
          deleted_at: null,
        }
        await db.decks.add(fresh)
      } else if (newer(sd.u)) {
        await db.decks.update(did, { title, description: description ?? '', tags: tags ?? [], deleted_at: null, updated_at: t })
      }

      const ids = sd.cards.filter((c) => c.id).map((c) => localId(code, c.id!))
      const existing = await db.cards.bulkGet(ids)
      const keepCards = new Set(ids)
      let i = 0
      for (const [k, sc] of sd.cards.filter((c) => c.id).entries()) {
        if (sc.u && sc.u > stamp) stamp = sc.u
        const row = { type: sc.type, front: sc.front ?? '', back: sc.back ?? '', hint: sc.hint ?? null, sort_order: i++ }
        const mine = existing[k]
        let card: Card | undefined
        if (!mine) {
          card = { ...row, id: ids[k], deck_id: did, starred: false, created_at: t, updated_at: t, deleted_at: null }
          await db.cards.add(card)
          res.added++
        } else if (newer(sc.u)) {
          // deck_id too: a card the owner moved to another deck in the folder keeps its id.
          await db.cards.update(mine.id, { ...row, deck_id: did, deleted_at: null, updated_at: t })
          if (mine.deck_id !== did) await db.cardStates.where('card_id').equals(mine.id).modify({ deck_id: did, updated_at: t })
          card = { ...mine, ...row, deck_id: did, deleted_at: null }
          res.updated++
        }
        if (card) await syncStates(card)
      }

      // Cards the owner removed. The friend's own cards have plain ids and never match.
      const gone = (await db.cards.where('deck_id').equals(did).toArray()).filter((c) => alive(c) && c.id.startsWith(prefix(code)) && !keepCards.has(c.id))
      if (gone.length) await db.cards.bulkUpdate(gone.map((c) => ({ key: c.id, changes: { deleted_at: t, updated_at: t } })))
      res.removed += gone.length
    }

    // Decks the owner removed from the folder go to Trash, where the friend can still restore them.
    const goneDecks = (await db.decks.where('folder_id').equals(fid).toArray()).filter((d) => alive(d) && d.id.startsWith(prefix(code)) && !keepDecks.has(d.id))
    for (const d of goneDecks) await db.decks.update(d.id, { deleted_at: t, updated_at: t })

    await db.folders.put({
      id: fid,
      parent_id: null,
      sort_order: prev?.sort_order ?? Date.now(),
      name: data.name,
      share_code: null,
      follow: { code, at, stamp },
      updated_at: t,
      deleted_at: null,
    })
  })
  return res
}

/** Stop following: the folder becomes an ordinary one the friend fully owns. */
export async function unfollow(folderId: string) {
  await db.folders.update(folderId, { follow: null, updated_at: now() })
}

/** Check every followed folder for a newer version. Never throws: offline or a failed check waits for the next one. */
export async function refreshFollows(): Promise<number> {
  if (!supabase || !navigator.onLine) return 0
  let changed = 0
  for (const f of await db.folders.toArray()) {
    if (!alive(f) || !f.follow) continue
    try {
      const share = await fetchShare(f.follow.code, f.follow.at)
      if (!share) await unfollow(f.id)
      else if (share.data) {
        await applyShare(f.follow.code, share.data, share.updated_at)
        changed++
      }
    } catch {
      // Try again next time.
    }
  }
  return changed
}

const CHECK_EVERY_MS = 15 * 60_000
const MIN_GAP_MS = 2 * 60_000
let lastCheck = 0

/** Check followed folders on open, when the app comes back to the foreground (at most every 2 min), and every 15 min. */
export function startFollowing() {
  if (!supabase) return
  const check = () => {
    if (Date.now() - lastCheck < MIN_GAP_MS) return
    lastCheck = Date.now()
    void refreshFollows()
  }
  check()
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && check())
  window.addEventListener('online', check)
  setInterval(() => document.visibilityState === 'visible' && check(), CHECK_EVERY_MS)
}
