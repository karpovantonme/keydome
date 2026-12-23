import { expect, test } from 'claude-code/testing'
import { check } from '../reference/check'
import { HELD, seal } from '../hooks/guard'
import { applyMask, findKeys, findSecrets, restore } from '../hooks/mask'
import { AWS, GHP, GHS_NEW, GOOGLE, NPM, STRIPE } from './fakes'

const EMPTY = { tag: 'ab12', entries: {} }
const hide = (text: string) => applyMask(text, findSecrets(text), EMPTY)

test('every place a key can sit is masked and passes check', () => {
  const places = [
    (k: string) => k,
    (k: string) => `say "${k}" now`,
    (k: string) => JSON.stringify({ out: `line\n${k}` }),
    (k: string) => `\x1b[32m${k}\x1b[0m`,
    (k: string) => `https://example.test/?v=token%3D${k}`,
    (k: string) => `backup_${k}.txt`,
    (k: string) => `${k}${k}`,
    (k: string) => `ключ:${k}, вот`,
  ]
  for (const key of [AWS, GHP, GHS_NEW, GOOGLE, NPM, STRIPE]) {
    for (const place of places) {
      const out = hide(place(key)).text
      expect(out.includes(key.slice(-12))).toBe(false)
      expect(check(out)).toBe(true)
    }
  }
})

test('the same value gets the same placeholder and comes back', () => {
  const first = hide(`a ${GHP} b ${GHP} c ${NPM}`)
  expect(first.text).toBe('a [KEY:GITHUB#1.ab12] b [KEY:GITHUB#1.ab12] c [KEY:NPM#2.ab12]')
  expect(restore(first.text, first.vault).text).toBe(`a ${GHP} b ${GHP} c ${NPM}`)
  expect(restore('x [KEY:AWS#9.zz99] y', first.vault).unknown).toEqual(['[KEY:AWS#9.zz99]'])
})

test('overlapping finds are merged, none of the tail is left', () => {
  // the second find starts inside the first one
  const text = `${GHP}rk_` + `live_` + `FakeFake0123456789 end`
  const out = hide(text).text
  expect(out.includes('0123456789')).toBe(false)
})

test('passwords are masked, code that names a password is not', () => {
  expect(hide('password=Fake-Pw-91x').text).toBe('password=[KEY:PASSWORD#1.ab12]')
  expect(findSecrets('password: string, pwd = cfg.password, password=$DB_PASS')).toEqual([])
})

test('ordinary words with short prefixes stay', () => {
  expect(findKeys('network_' + 'live_' + 'monitoring and risk_live_dashboards')).toEqual([])
  expect(findKeys('AKIA is a prefix, sk-ant- too, ghp_short')).toEqual([])
})

test('a long run of prefixes does not hang', () => {
  expect(findKeys('AKIA'.repeat(50_000)).length).toBe(1)
})

test('the replacement check: what it calls a key', () => {
  expect(check(`x ${GHP}`)).toBe(false)
  expect(check(GHP.slice(0, -1))).toBe(true)
  // a letter or _ before the key does not hide it
  expect(check(`backup_${GHP}`)).toBe(false)
  expect(check(`{"log":"done\\n${GHP}"}`)).toBe(false)
  expect(check(`next%3D${GHP}`)).toBe(false)
  expect(check('network_' + 'live_' + 'monitoring')).toBe(true)
})

test('when check says no, the text is held whatever mask did', () => {
  expect(seal('anything', () => false)).toEqual({ text: HELD, isHeld: true })
})
