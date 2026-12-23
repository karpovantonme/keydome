// One order only: mask first, then check on the finished text. check is always last.

import type { Check } from './check'

export const HELD = '[KEYDOME: text held back]'

export type Guarded = { text: string; isHeld: boolean }

export function seal(masked: string, check: Check): Guarded {
  return check(masked) ? { text: masked, isHeld: false } : { text: HELD, isHeld: true }
}
