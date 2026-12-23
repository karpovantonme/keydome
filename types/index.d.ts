export type Vault = { tag: string; entries: Record<string, string> }

declare module 'claude-code' {
  interface PluginState {
    keydome: { vault: Vault }
  }
}
