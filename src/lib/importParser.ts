import { hasCloze } from './cloze'

export type TermSeparator = 'tilde' | 'tab' | 'comma' | 'custom'
export type RowSeparator = 'star' | 'newline' | 'semicolon' | 'custom'

const TERM_SEPS: Record<Exclude<TermSeparator, 'custom'>, string> = { tilde: '~', tab: '\t', comma: ',' }
const ROW_SEPS: Record<Exclude<RowSeparator, 'custom'>, string> = { star: '*', newline: '\n', semicolon: ';' }

export interface ImportOptions {
  termSep: TermSeparator
  rowSep: RowSeparator
  customTermSep?: string
  customRowSep?: string
}

export interface ParsedCard {
  type: 'basic' | 'cloze'
  front: string
  back: string
}

/** Turns `\n`, `\t` typed literally in a custom separator box into the real characters. */
function unescape(sep: string): string {
  return sep.replace(/\\n/g, '\n').replace(/\\t/g, '\t')
}

function resolve(opts: ImportOptions): { term: string; row: string } {
  const term = opts.termSep === 'custom' ? unescape(opts.customTermSep ?? '') : TERM_SEPS[opts.termSep]
  const row = opts.rowSep === 'custom' ? unescape(opts.customRowSep ?? '') : ROW_SEPS[opts.rowSep]
  return { term, row }
}

/**
 * Parse pasted text into cards. A row containing `{{...}}` becomes a cloze card (the whole row
 * before the term separator is the cloze text; anything after it is extra info). Rows with no
 * term separator become basic cards with an empty back, so nothing pasted is silently dropped.
 */
export function parseImport(text: string, opts: ImportOptions): ParsedCard[] {
  const { term, row } = resolve(opts)
  if (!row) return []
  const rows = text.replace(/\r\n?/g, '\n').split(row)
  const cards: ParsedCard[] = []
  for (const raw of rows) {
    if (!raw.trim()) continue
    const idx = term ? raw.indexOf(term) : -1
    const front = (idx >= 0 ? raw.slice(0, idx) : raw).trim()
    const back = (idx >= 0 ? raw.slice(idx + term.length) : '').trim()
    if (!front && !back) continue
    cards.push({ type: hasCloze(front) ? 'cloze' : 'basic', front, back })
  }
  return cards
}

/** Escape plain text for storage as editor HTML, keeping line breaks. */
export function textToHtml(text: string): string {
  const esc = text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  return `<p>${esc.replace(/\n/g, '<br>')}</p>`
}

/** One field as plain text for export: line breaks become " / " so each card stays on one row. */
function fieldText(html: string): string {
  return html
    .replace(/<br\s*\/?>|<\/(p|li|div|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .split('\n')
    .map((l) => l.replace(/[\t ]+/g, ' ').trim())
    .filter(Boolean)
    .join(' / ')
}

/**
 * Tab-separated term/definition rows that Anki ("Import File") and Quizlet ("Import", tab +
 * new line) both read. Fill-in-the-blank cards become "____" on the front and the answers on the back.
 */
export function exportTsv(cards: { type: 'basic' | 'cloze'; front: string; back: string }[]): string {
  return cards
    .map((c) => {
      if (c.type === 'basic') return `${fieldText(c.front)}\t${fieldText(c.back)}`
      const answers = [...c.front.matchAll(/\{\{(?:c\d+::)?([\s\S]*?)\}\}/g)].map((m) => fieldText(m[1]))
      const front = fieldText(c.front.replace(/\{\{(?:c\d+::)?[\s\S]*?\}\}/g, '____'))
      return `${front}\t${[answers.join(', '), fieldText(c.back)].filter(Boolean).join(' / ')}`
    })
    .filter((row) => row.replace(/\t/g, '').trim())
    .join('\n')
}
