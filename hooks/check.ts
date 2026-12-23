// The last check: the Rattle program from kernel/, compiled to WebAssembly.
//
// Proven: the function check in kernel/src/main.rt. NOT proven: the translation to WebAssembly
// (rattle-wasm), the input splitting in main, and this file. Those are covered by tests.
// Any failure here is an exception, and the hooks turn an exception into held text.

import type { EngineInterface } from 'claude-code'

/** true: no key from the list starts at any position. */
export type Check = (text: string) => boolean

const NO_DESCRIPTOR = -9n

/** One run of the program: text in, "1" (clean) or "0" (has a key) out. */
export function runKernel(module: WebAssembly.Module, input: Uint8Array): { status: number; output: string } {
  let memory: WebAssembly.Memory
  let at = 0
  let output = ''
  const slice = (pointer: bigint, size: bigint) =>
    new Uint8Array(memory.buffer, Number(pointer & 0xffffffffn), Number(size))
  const stop = (why: string) => () => {
    throw new Error(`KEYDOME kernel: ${why}`)
  }
  const instance = new WebAssembly.Instance(module, {
    rattle: { abort: stop('abort'), trap: stop('trap'), remainder: stop('remainder') },
    sys: {
      read(fd: bigint, pointer: bigint, size: bigint) {
        if (fd !== 0n) return NO_DESCRIPTOR
        const chunk = input.subarray(at, at + Number(size))
        slice(pointer, BigInt(chunk.length)).set(chunk)
        at += chunk.length
        return BigInt(chunk.length)
      },
      write(fd: bigint, pointer: bigint, size: bigint) {
        if (fd !== 1n) return NO_DESCRIPTOR
        for (const byte of slice(pointer, size)) output += String.fromCharCode(byte)
        return size
      },
      report: stop('report'),
    },
  })
  const exports = instance.exports as unknown as { memory: WebAssembly.Memory; _start: () => number }
  memory = exports.memory
  const status = exports._start() & 0xff
  if (at !== input.length) throw new Error('KEYDOME kernel: the text was not read to the end')
  return { status, output }
}

export function kernelCheck(module: WebAssembly.Module): Check {
  const encoder = new TextEncoder()
  return text => {
    if (text === '') return true
    // byte 0 separates texts, so there can be several answers: clean only if all of them are "1"
    const { status, output } = runKernel(module, encoder.encode(text))
    if (status === 0 && /^1+\n$/.test(output)) return true
    if (status === 1 && /^[01]*0[01]*\n$/.test(output)) return false
    throw new Error('KEYDOME kernel: unexpected answer')
  }
}

let loading: Promise<Check> | undefined

/** Compiled once. If it does not load, every call fails and the next one tries again. */
export function loadCheck($: EngineInterface): Promise<Check> {
  loading ??= $.wasm.compile('./kernel.wasm').then(kernelCheck)
  loading.catch(() => (loading = undefined))
  return loading
}
