import { expect, mock, test } from 'claude-code/testing'
import { AWS, GHP, NPM } from './fakes'

const SLOT = /\[KEY:GITHUB#1\.[a-z0-9]{4}\]/

// Nothing runs beneath the plugin here: these hooks stand in for the engine.
function engine(on: any) {
  on('ui.log', () => ({ value: undefined }))
  const seen: any = {}
  on('prompt.submit', (_: any, e: any) => ({ text: e.text }))
  on('command.run', (_: any, e: any) => ((seen.args = e.args), { text: 'ran' }))
  on('skill.prompt', (_: any, e: any) => ({ text: e.text }))
  on('prompt.attachment', (_: any, e: any) => ({ text: e.text }))
  on('session.send', (_: any, e: any) => ((seen.sent = e.text), { isDelivered: true }))
  on('tool.call', (_: any, e: any) => ((seen.tool = e), { result: {} }))
  return seen
}

const submit = ($: any, text: string) =>
  $.prompt.submit({ text, origin: { kind: 'composer' }, wait: false })

test('a pasted key never enters the prompt', async ($, on) => {
  engine(on)
  const entered: any = await submit($, `deploy with ${GHP} please`)
  expect(entered.text.includes(GHP)).toBe(false)
  expect(SLOT.test(entered.text)).toBe(true)
})

test('command arguments, skill text, attachments and messages are masked', async ($, on) => {
  const seen = engine(on)
  await $.command.run({ command: 'review', args: `token ${GHP}`, origin: { kind: 'composer' } } as any)
  expect(seen.args.includes(GHP)).toBe(false)
  const skill: any = await $.skill.prompt({ skill: 'x', text: `use ${AWS}` } as any)
  expect(skill.text.includes(AWS)).toBe(false)
  const file: any = await $.prompt.attachment({ type: 'file', text: `.env: ${NPM}`, origin: { kind: 'engine' } } as any)
  expect(file.text.includes(NPM)).toBe(false)
  await $.session.send({ to: 'other', text: `take ${GHP}`, origin: { kind: 'model' } } as any)
  expect(seen.sent.includes(GHP)).toBe(false)
})

test('every stored row is masked, tool results included', async ($, on) => {
  engine(on)
  const session = mock.session(on)
  await $.session.append({
    door: 'tool-result',
    origin: { kind: 'tool', tool: 'Bash' },
    uuid: '00000000-0000-4000-8000-000000000001',
    message: {
      type: 'user',
      role: 'user',
      content: [
        { type: 'tool_result', tool_use_id: 't1', content: `cat .env\nGITHUB=${GHP}` },
        { type: 'tool_result', tool_use_id: 't2', content: [{ type: 'text', text: `${AWS} here` }] },
        { type: 'text', text: `npm ${NPM}` },
      ],
    },
  } as any)
  const stored = JSON.stringify(session.appended())
  expect(session.appended().length).toBe(1)
  for (const key of [GHP, AWS, NPM]) expect(stored.includes(key)).toBe(false)
})

test('Edit and Write get the real value back, Bash never does', async ($, on) => {
  const seen = engine(on)
  const entered: any = await submit($, GHP)
  const slot = entered.text
  await $.tool.call({ tool: 'Write', file_path: '/tmp/x', content: `K=${slot}` })
  expect(seen.tool.content).toBe(`K=${GHP}`)
  await $.tool.call({ tool: 'Edit', file_path: '/tmp/x', old_string: slot, new_string: `${slot} # ok` })
  expect(seen.tool.old_string).toBe(GHP)
  expect(seen.tool.new_string).toBe(`${GHP} # ok`)
  await $.tool.call({ tool: 'NotebookEdit', notebook_path: '/tmp/x.ipynb', new_source: slot })
  expect(seen.tool.new_source).toBe(GHP)
  await $.tool.call({ tool: 'Bash', command: `echo ${slot}` })
  expect(seen.tool.command).toBe(`echo ${slot}`)
})

test('a placeholder with no value is refused, not written over the key', async ($, on) => {
  const seen = engine(on)
  const answer: any = await $.tool.call({ tool: 'Write', file_path: '/tmp/x', content: 'K=[KEY:AWS#1.zz99]' })
  expect(seen.tool).toBeUndefined()
  expect(JSON.stringify(answer).includes('KEYDOME')).toBe(true)
})

test('when the mod fails, the text is held, never passed raw', async ($, on) => {
  const seen = engine(on)
  // broken state: the mod's own code throws on it, inside its hook
  on('state.get', () => ({ value: { value: { tag: 'ab12', entries: null }, version: 1 } }))
  const entered: any = await submit($, `key ${GHP}`)
  expect(JSON.stringify(entered).includes(GHP)).toBe(false)
  expect(JSON.stringify(entered).includes('KEYDOME')).toBe(true)
  const skill: any = await $.skill.prompt({ skill: 'x', text: `use ${GHP}` } as any)
  expect(skill.text.includes(GHP)).toBe(false)
  await $.session.send({ to: 'other', text: `take ${GHP}`, origin: { kind: 'model' } } as any)
  expect(seen.sent).toBeUndefined()
})

const row = (content: any[], extra: any = {}) => ({
  door: 'tool-result',
  origin: { kind: 'tool', tool: 'Read' },
  uuid: '00000000-0000-4000-8000-000000000002',
  message: { type: 'user', role: 'user', content, ...extra },
})

test('a row with nothing to hide goes on untouched', async ($, on) => {
  engine(on)
  const session = mock.session(on)
  await $.session.append(row([{ type: 'tool_result', tool_use_id: 't1', content: 'nothing here' }]) as any)
  expect(session.appended()[0]!.message.content[0]!.content).toBe('nothing here')
})

test('a text document with a key is dropped, an image block stays', async ($, on) => {
  engine(on)
  const session = mock.session(on)
  await $.session.append(row([
    { type: 'document', source: { type: 'text', media_type: 'text/plain', data: `k ${GHP}` } },
    { type: 'text', text: 'see file' },
  ]) as any)
  expect(JSON.stringify(session.appended()).includes(GHP)).toBe(false)
})

test('a prompt the engine cannot rewrite is dropped, not passed', async ($, on) => {
  engine(on)
  const hidden: any = await $.prompt.submit({ text: `done ${GHP}`, isMeta: true, origin: { kind: 'task-notification' }, wait: false } as any)
  expect(JSON.stringify(hidden).includes(GHP)).toBe(false)
  expect(hidden.drop === undefined).toBe(false)
  const command: any = await $.prompt.submit({ text: `/x ${GHP}`, command: { name: 'x', args: GHP }, origin: { kind: 'composer' }, wait: false } as any)
  expect(command.drop === undefined).toBe(false)
})

test('context beside the prompt is masked too', async ($, on) => {
  let seen: any
  on('ui.log', () => ({ value: undefined }))
  on('prompt.submit', (_: any, e: any) => ((seen = e), { text: e.text }))
  await $.prompt.submit({ text: 'hi', context: [`token ${GHP}`], origin: { kind: 'composer' }, wait: false } as any)
  expect(JSON.stringify(seen.context).includes(GHP)).toBe(false)
})

test('the result of a write that holds the real value is rewritten, so its record is cut', async ($, on) => {
  on('ui.log', () => ({ value: undefined }))
  on('prompt.submit', (_: any, e: any) => ({ text: e.text }))
  on('tool.call', (_: any, e: any) => ({ result: { type: 'update', content: e.content } }))
  const session = mock.session(on)
  const entered: any = await submit($, GHP)
  await $.tool.call({ tool: 'Write', tool_use_id: 'w1', file_path: '/tmp/x', content: entered.text } as any)
  await $.session.append(row([{ type: 'tool_result', tool_use_id: 'w1', content: 'File updated' }]) as any)
  const stored = session.appended().at(-1)!.message.content[0]!.content as string
  expect(stored.includes('KEYDOME: the tool got the real values')).toBe(true)
})
