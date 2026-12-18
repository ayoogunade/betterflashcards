import { useLiveQuery } from 'dexie-react-hooks'
import { Copy, RefreshCw, Share2, Unlink } from 'lucide-react'
import { useState } from 'react'
import { db } from '../lib/db'
import { refreshFollows, shareLink, startSharing, stopSharing, unfollow } from '../lib/share'
import { useSyncStatus } from '../lib/sync'

const errText = (e: unknown) => (e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e))

/** Share or follow controls in the Edit folder sheet. */
export function FolderShare({ folderId, onDone }: { folderId: string; onDone: (msg: string) => void }) {
  const folder = useLiveQuery(() => db.folders.get(folderId), [folderId])
  const { email } = useSyncStatus()
  const [busy, setBusy] = useState(false)
  if (!folder) return null

  const run = async (job: () => Promise<string | void>) => {
    setBusy(true)
    try {
      const msg = await job()
      if (msg) onDone(msg)
    } catch (e) {
      onDone(navigator.onLine ? errText(e) : 'You are offline')
    } finally {
      setBusy(false)
    }
  }
  const send = async (link: string) => {
    if (navigator.share) {
      try {
        await navigator.share({ title: folder.name, text: `${folder.name} flashcards`, url: link })
        return
      } catch {
        // Cancelled, or no share target: fall back to copying.
      }
    }
    await navigator.clipboard.writeText(link)
    return 'Link copied'
  }

  if (folder.follow)
    return (
      <div className="panel" style={{ marginTop: 14 }}>
        <p className="small muted" style={{ marginTop: 0 }}>
          Shared with you. The owner's edits arrive when you open the app; your progress and your own cards stay.
        </p>
        <div className="row wrap" style={{ gap: 10 }}>
          <button
            className="btn"
            disabled={busy}
            onClick={() => run(async () => ((await refreshFollows()) ? 'Updated to the latest version' : 'Already up to date'))}
          >
            <RefreshCw size={16} /> Check for updates
          </button>
          <button
            className="btn"
            disabled={busy}
            onClick={() =>
              confirm('Stop following? You keep the decks as they are now, and the owner\'s later edits no longer reach them.') &&
              run(async () => (await unfollow(folderId), 'No longer following'))
            }
          >
            <Unlink size={16} /> Stop following
          </button>
        </div>
      </div>
    )

  if (folder.share_code) {
    const link = shareLink(folder.share_code)
    return (
      <div className="panel" style={{ marginTop: 14 }}>
        <p className="small muted" style={{ marginTop: 0 }}>
          Anyone with this link can add the folder. Your edits reach them when you sync.
        </p>
        <input className="input" readOnly value={link} aria-label="Share link" onFocus={(e) => e.target.select()} />
        <div className="row wrap" style={{ gap: 10, marginTop: 10 }}>
          <button className="btn btn-primary" disabled={busy} onClick={() => run(() => send(link))}>
            <Share2 size={16} /> Send link
          </button>
          <button className="btn" disabled={busy} onClick={() => run(async () => (await navigator.clipboard.writeText(link), 'Link copied'))}>
            <Copy size={16} /> Copy
          </button>
          <button
            className="btn"
            disabled={busy}
            onClick={() =>
              confirm('Stop sharing? The link stops working. People who added the folder keep their copy, but it stops updating.') &&
              run(async () => (await stopSharing(folderId), 'Stopped sharing'))
            }
          >
            <Unlink size={16} /> Stop sharing
          </button>
        </div>
      </div>
    )
  }

  return (
    <div style={{ marginTop: 10 }}>
      <button
        className="btn btn-block"
        disabled={busy || !email}
        onClick={() =>
          run(async () => {
            const link = await startSharing(folderId)
            // Safari may refuse to share or copy this long after the tap; the link is then on screen.
            return send(link).catch(() => 'Link ready')
          })
        }
      >
        <Share2 size={18} /> Share folder with a link
      </button>
      {!email && <div className="small muted" style={{ marginTop: 6 }}>Sign in under Settings to share folders.</div>}
    </div>
  )
}
