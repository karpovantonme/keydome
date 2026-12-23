// The list of formats for TypeScript. The only definition is kernel/specs/Lib.antt,
// this is a copy of it.

export type CharSet = 0 | 1 | 2 | 3 | 4 | 5
export type Rule = { prefix: string; set: CharSet; min: number; label: string }

export const RULES: readonly Rule[] = [
  { prefix: 'AKIA', set: 0, min: 16, label: 'AWS' },
  { prefix: 'ASIA', set: 0, min: 16, label: 'AWS' },
  { prefix: 'ghp_', set: 1, min: 36, label: 'GITHUB' },
  { prefix: 'gho_', set: 1, min: 36, label: 'GITHUB' },
  { prefix: 'ghs_', set: 5, min: 36, label: 'GITHUB' },
  { prefix: 'github_pat_', set: 2, min: 82, label: 'GITHUB' },
  { prefix: 'sk-ant-', set: 3, min: 101, label: 'ANTHROPIC' },
  { prefix: 'sk-proj-', set: 3, min: 124, label: 'OPENAI' },
  { prefix: 'xoxb-', set: 4, min: 21, label: 'SLACK' },
  { prefix: 'xoxp-', set: 4, min: 61, label: 'SLACK' },
  { prefix: 'sk_live_', set: 1, min: 10, label: 'STRIPE' },
  { prefix: 'rk_live_', set: 1, min: 10, label: 'STRIPE' },
  { prefix: 'AIza', set: 3, min: 35, label: 'GOOGLE' },
  { prefix: 'npm_', set: 1, min: 36, label: 'NPM' },
  { prefix: 'glpat-', set: 3, min: 20, label: 'GITLAB' },
]

const isUpper = (c: number) => c >= 65 && c <= 90
const isDigit = (c: number) => c >= 48 && c <= 57
const isAlnum = (c: number) => isUpper(c) || (c >= 97 && c <= 122) || isDigit(c)

export function inSet(set: CharSet, c: number): boolean {
  if (set === 0) return isUpper(c) || (c >= 50 && c <= 55)
  if (set === 1) return isAlnum(c)
  if (set === 2) return isAlnum(c) || c === 95
  if (set === 3) return isAlnum(c) || c === 95 || c === 45
  if (set === 4) return isAlnum(c) || c === 45
  return isAlnum(c) || c === 95 || c === 45 || c === 46
}
