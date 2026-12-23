import type { ApiContentBlock, EngineInterface, Register } from 'claude-code'
import { atom, read, update } from 'claude-code'
import type { Vault } from '../types'
import { loadCheck } from './check'
import { HELD, seal, type Guarded } from './guard'
import { applyMask, findSecrets, restore } from './mask'

// The placeholder-to-value map lives in session state only: no files, no $.store.
const vault = atom({ plugin: 'keydome', key: 'vault' } as const, { tag: '', entries: {} } as Vault)

const NOTE = [
  'KEYDOME replaced some secrets with placeholders like [KEY:AWS#1.ab12] before you saw them.',
  'Pass a placeholder verbatim in Edit, Write or NotebookEdit and the real value is put back.',
  'Never use a placeholder in a shell command (it is not restored there), and do not ask for the value.',
].join(' ')

const REASON = 'KEYDOME: a key is still in the text, so it was not sent'
const FAILED = 'KEYDOME: the check did not run, so the text was not sent'

// Edit/Write/NotebookEdit calls whose result record holds the real value.
const dirtyRecords = new Set<string>()
const TRIMMED = '[KEYDOME: the tool got the real values, this record keeps only placeholders]'

const newTag = () => Math.random().toString(36).slice(2, 6).padEnd(4, '0')

async function hide($: EngineInterface, text: string): Promise<Guarded> {
  const check = await loadCheck($)
  const spans = findSecrets(text)
  if (spans.length === 0) return seal(text, check)
  let masked = text
  await update($, vault, kept => {
    const result = applyMask(text, spans, kept.tag ? kept : { ...kept, tag: newTag() })
    masked = result.text
    return result.vault
  })
  $.ui.log(`KEYDOME: values hidden: ${spans.length}`)
  return seal(masked, check)
}

const isTextDocument = (block: ApiContentBlock) =>
  block.type === 'document' && (block.source as { type?: string } | undefined)?.type === 'text'

/** null: nothing to change. The engine stores an untouched row as it is. */
async function hideBlocks($: EngineInterface, blocks: readonly ApiContentBlock[]): Promise<ApiContentBlock[] | null> {
  const out: ApiContentBlock[] = []
  let isChanged = false
  const clean = async (text: string) => {
    const safe = (await hide($, text)).text
    isChanged ||= safe !== text
    return safe
  }
  for (const block of blocks) {
    if (block.type === 'text' && typeof block.text === 'string') {
      out.push({ ...block, text: await clean(block.text) })
    } else if (block.type === 'tool_result') {
      let content = block.content
      if (typeof content === 'string') content = await clean(content)
      else if (Array.isArray(content)) {
        const inner = await hideBlocks($, content as ApiContentBlock[])
        isChanged ||= inner !== null
        content = inner ?? content
      }
      if (dirtyRecords.delete(block.tool_use_id as string)) {
        isChanged = true
        content = Array.isArray(content) ? [...content, { type: 'text', text: TRIMMED }] : `${content ?? ''}\n${TRIMMED}`
      }
      out.push({ ...block, content } as ApiContentBlock)
    } else if (isTextDocument(block) && findSecrets(JSON.stringify(block.source)).length > 0) {
      // such a block can only be dropped
      isChanged = true
    } else {
      // the engine keeps tool_use and thinking as they were, a mod cannot rewrite them
      out.push(block)
    }
  }
  return isChanged ? out : null
}

function withhold(blocks: readonly ApiContentBlock[]): ApiContentBlock[] {
  return blocks.filter(block => !isTextDocument(block)).map(block => {
    if (block.type === 'text') return { ...block, text: HELD }
    if (block.type === 'tool_result') return { ...block, content: HELD }
    return block
  })
}

/** The only place values come back. null: the text has a placeholder with no known value. */
async function unhide($: EngineInterface, texts: readonly string[]): Promise<string[] | null> {
  const kept = await read($, vault)
  const restored = texts.map(text => restore(text, kept))
  return restored.some(r => r.unknown.length > 0) ? null : restored.map(r => r.text)
}

const UNKNOWN =
  'KEYDOME: a placeholder here has no value in this session (after /clear or resume). ' +
  'Writing it would destroy the real key in the file. Re-read the file, or ask the person to make this edit.'

export const register: Register = on => {
  on('prompt.submit', async ($, e, next) => {
    const safe = await hide($, e.text)
    if (safe.isHeld) return { drop: REASON }
    // two kinds the engine does not let a mod rewrite: a command, and a service prompt that opens a turn
    const isFixed = e.command || (e.isMeta && (!e.turnId || e.origin.kind === 'auto-continuation'))
    if (isFixed && safe.text !== e.text) return { drop: REASON }
    let context = e.context
    if (context) {
      const cleaned: string[] = []
      for (const entry of context) cleaned.push((await hide($, entry)).text)
      context = cleaned
    }
    return next({ ...e, text: safe.text, ...(context && { context }) })
  }).catch(($, e, next) => (next.called ? next(e) : { drop: FAILED }))

  on('session.append', async ($, e, next) => {
    const content = await hideBlocks($, e.message.content)
    const data = e.message.data
    const isDataDirty = data !== undefined && findSecrets(JSON.stringify(data) ?? '').length > 0
    if (!content && !isDataDirty) return next(e)
    const message = { ...e.message, content: content ?? e.message.content }
    if (isDataDirty) delete message.data
    return next({ ...e, message })
  }).catch(($, e, next) => {
    if (next.called) return next(e)
    const message = { ...e.message, content: withhold(e.message.content) }
    delete message.data
    return next({ ...e, message })
  })

  on('command.run', async ($, e, next) => {
    const safe = await hide($, e.args)
    return safe.isHeld ? { text: REASON } : next({ ...e, args: safe.text })
  }).catch(($, e, next) => (next.called ? next(e) : { text: FAILED }))

  on('skill.prompt', async ($, e, next) => {
    const safe = await hide($, e.text)
    return next({ ...e, text: safe.text })
  }).catch(($, e, next) => (next.called ? next(e) : { text: HELD }))

  on('prompt.attachment', async ($, e, next) => {
    const safe = await hide($, e.text)
    return next({ ...e, text: safe.text })
  }).catch(($, e, next) => (next.called ? next(e) : { text: HELD }))

  on('session.send', async ($, e, next) => {
    const safe = await hide($, e.text)
    return safe.isHeld ? { isDelivered: false, reason: REASON } : next({ ...e, text: safe.text })
  }).catch(($, e, next) => (next.called ? next(e) : { isDelivered: false, reason: FAILED }))

  // The value went back into the file, and the result record (kept on disk) would hold a copy.
  // The engine trims the record only of a row whose text was rewritten, so mark the call.
  const markRecord = (id: string | undefined, outcome: unknown) => {
    if (id && findSecrets(JSON.stringify(outcome) ?? '').length > 0) dirtyRecords.add(id)
  }

  on('tool.call', { tool: 'Edit' }, async ($, e, next) => {
    const real = await unhide($, [e.old_string, e.new_string])
    if (!real) return { deny: UNKNOWN }
    const outcome = await next({ ...e, old_string: real[0]!, new_string: real[1]! })
    markRecord(e.tool_use_id, outcome)
    return outcome
  }).catch(($, e, next) => (next.called ? next(e) : { deny: FAILED }))

  on('tool.call', { tool: 'Write' }, async ($, e, next) => {
    const real = await unhide($, [e.content])
    if (!real) return { deny: UNKNOWN }
    const outcome = await next({ ...e, content: real[0]! })
    markRecord(e.tool_use_id, outcome)
    return outcome
  }).catch(($, e, next) => (next.called ? next(e) : { deny: FAILED }))

  on('tool.call', { tool: 'NotebookEdit' }, async ($, e, next) => {
    const real = await unhide($, [e.new_source])
    if (!real) return { deny: UNKNOWN }
    const outcome = await next({ ...e, new_source: real[0]! })
    markRecord(e.tool_use_id, outcome)
    return outcome
  }).catch(($, e, next) => (next.called ? next(e) : { deny: FAILED }))

  on('prompt.section', { name: 'env_info_simple' }, async ($, e, next) => {
    const section = await next(e)
    return { text: section.text ? `${section.text}\n\n${NOTE}` : NOTE }
  })
}
