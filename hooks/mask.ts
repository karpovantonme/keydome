// Finds keys and puts placeholders in. Not proven, tests only.
// Slightly wider than the promise: also hides sk_live_ and rk_live_ after a letter if the tail looks random.

import type { Vault } from '../types'
import { RULES, inSet, type Rule } from './rules'

export type Span = { start: number; end: number; label: string }

// Markup that can stand right before a key and look like a letter.
const ESCAPE_BEFORE = /(?:\\[nrt]|%[0-9A-Fa-f]{2}|\x1b\[[0-9;]*m)$/

function startsHere(text: string, at: number, rule: Rule, tail: number, coveredTo: number): boolean {
  // a long tail after such a prefix is never an ordinary word
  if (rule.min >= 16) return true
  // short ones (sk_live_, rk_live_): network_live_monitoring is not a key
  if (at <= coveredTo || at === 0 || !/[A-Za-z]/.test(text.charAt(at - 1))) return true
  if (ESCAPE_BEFORE.test(text.slice(Math.max(0, at - 12), at))) return true
  // a random tail nearly always has a digit or a scatter of capitals, a word from code does not
  const body = text.slice(at + rule.prefix.length, at + rule.prefix.length + tail)
  return /[0-9]/.test(body) || (body.match(/[A-Z]/g)?.length ?? 0) >= 5
}

/** Every place where some prefix stands, left to right. */
function prefixHits(text: string): { at: number; rule: Rule }[] {
  const hits: { at: number; rule: Rule }[] = []
  for (const rule of RULES) {
    for (let at = text.indexOf(rule.prefix); at >= 0; at = text.indexOf(rule.prefix, at + 1)) hits.push({ at, rule })
  }
  return hits.sort((a, b) => a.at - b.at)
}

export function findKeys(text: string): Span[] {
  const spans: Span[] = []
  // where the current run of allowed characters ends, per set: without it AKIAAKIA... is quadratic
  const runFrom: number[] = []
  const runEnd: number[] = []
  for (const { at, rule } of prefixHits(text)) {
    const from = at + rule.prefix.length
    let end = runEnd[rule.set] ?? -1
    if (!(from >= (runFrom[rule.set] ?? Infinity) && from <= end)) {
      end = from
      while (end < text.length && inSet(rule.set, text.charCodeAt(end))) end++
      runFrom[rule.set] = from
      runEnd[rule.set] = end
    }
    const last = spans[spans.length - 1]
    if (end - from < rule.min || !startsHere(text, at, rule, end - from, last?.end ?? -1)) continue
    // overlapping finds are merged: dropping the second one would leave the tail of a key in the open
    if (last && at < last.end) last.end = Math.max(last.end, end)
    else spans.push({ start: at, end, label: rule.label })
  }
  return spans
}

// password=... is not part of the promise, just extra help.
const PASSWORD = /(?:password|passwd|pwd)["']?[ \t]{0,3}[:=][ \t]{0,3}["']?([^\s"'\[\],;&<>{}()]{6,200})/gi

export function findPasswords(text: string): Span[] {
  const spans: Span[] = []
  for (const m of text.matchAll(PASSWORD)) {
    const value = m[1]!
    // words like string or cfg.password are code, not a password
    if (value.startsWith('$') || !/[0-9!@#%^*+=]/.test(value)) continue
    const end = m.index! + m[0].length
    spans.push({ start: end - value.length, end, label: 'PASSWORD' })
  }
  return spans
}

export function findSecrets(text: string): Span[] {
  const all = [...findKeys(text), ...findPasswords(text)].sort((a, b) => a.start - b.start)
  const merged: Span[] = []
  for (const span of all) {
    const last = merged[merged.length - 1]
    if (last && span.start < last.end) last.end = Math.max(last.end, span.end)
    else merged.push({ ...span })
  }
  return merged
}

export const PLACEHOLDER = /\[KEY:[A-Z]+#\d+\.[a-z0-9]{4}\]/g

export function applyMask(text: string, spans: readonly Span[], vault: Vault): { text: string; vault: Vault } {
  const entries = { ...vault.entries }
  const byValue = new Map(Object.entries(entries).map(([slot, value]) => [value, slot]))
  let out = ''
  let last = 0
  for (const span of spans) {
    const value = text.slice(span.start, span.end)
    let slot = byValue.get(value)
    if (slot === undefined) {
      slot = `[KEY:${span.label}#${byValue.size + 1}.${vault.tag}]`
      byValue.set(value, slot)
      entries[slot] = value
    }
    out += text.slice(last, span.start) + slot
    last = span.end
  }
  return { text: out + text.slice(last), vault: { tag: vault.tag, entries } }
}

/** Puts real values back. `unknown`: placeholders whose values this session does not have. */
export function restore(text: string, vault: Vault): { text: string; unknown: string[] } {
  const unknown: string[] = []
  const out = text.replace(PLACEHOLDER, slot => {
    const value = vault.entries[slot]
    if (value === undefined) unknown.push(slot)
    return value ?? slot
  })
  return { text: out, unknown }
}
