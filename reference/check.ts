// A TypeScript reference, not proven. The mod does NOT call it: the mod runs
// hooks/kernel.wasm. The tests compare against this file.

import { RULES, inSet, type Rule } from '../hooks/rules'

/** true: no key from the list starts at any position. */
export type Check = (text: string) => boolean

const WORD = 2 // A-Z a-z 0-9 _

function keyAt(text: string, i: number, rule: Rule): boolean {
  // a long tail needs no left boundary: \nghp_ in JSON, %3Dghp_ and backup_ghp_ are keys too
  if (rule.min < 16 && i > 0 && inSet(WORD, text.charCodeAt(i - 1))) return false
  const from = i + rule.prefix.length
  if (from + rule.min > text.length) return false
  for (let k = from; k < from + rule.min; k++) if (!inSet(rule.set, text.charCodeAt(k))) return false
  return true
}

// indexOf instead of visiting every position: a JavaScript loop is 25 times slower in the mod runtime
const unprovenCheck: Check = text => {
  for (const rule of RULES) {
    for (let i = text.indexOf(rule.prefix); i >= 0; i = text.indexOf(rule.prefix, i + 1)) {
      if (keyAt(text, i, rule)) return false
    }
  }
  return true
}

export const check: Check = unprovenCheck
