# KEYDOME: keep API keys out of Claude Code

[![Written in Rattle](https://img.shields.io/badge/written%20in-Rattle-d97757)](https://github.com/anthropics/rattle) [![Last check: proven](https://img.shields.io/badge/last%20check-proven-2e7d32)](kernel/specs/Lib.antt) [![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

**Paste a log, open a `.env`, run a command. Your API keys and tokens turn into placeholders before the model reads them, and the last check on the way out is a program with a machine-checked proof.**

<img src="assets/demo.gif" width="800" alt="You paste a GitHub token, the model reads a placeholder, and your .env file still gets the real key">

- **Proven, not promised.** The final check is written in [Rattle](https://github.com/anthropics/rattle), Anthropic's new language for formally verified programs. For every possible input: if it says "clean", no key from the list is in the text. The proof is about the source, the WebAssembly build of it is [tested](#what-is-proven-and-what-is-not)
- **Fails closed.** A listed key that masking missed, a crash, a damaged file: the text is held back, never sent as is
- **Claude keeps working.** It sees a stable placeholder and can move the key around. Your files get the real value back on Edit, Write and NotebookEdit. Shell commands never do
- **Quiet.** 0 false alarms on 43,235 lines of real git, npm and build logs
- **Quick.** The proven check takes about 25 ms on a 200 KB log (Intel i9 MacBook Pro)
- **Local.** No server, no account, no telemetry, no dependencies, one 79 KB WebAssembly file. Tested on a Mac, nothing in it is Mac-only

## Install

In a Claude Code terminal session:

```
/plugin install keydome --marketplace karpovantonme/keydome
```

Or from a shell:

```
claude plugin install keydome --marketplace karpovantonme/keydome
```

Needs a Claude Code version with mods (2.1.287 or later). Start a new session after installing, or run `/reload-plugins` in the one you have open. There is nothing to configure and no command to remember: paste and work as usual.

| You want to | Run |
|---|---|
| Turn it off | `claude plugin disable keydome@keydome` |
| Turn it back on | `claude plugin enable keydome@keydome` |
| Update it | `claude plugin update keydome@keydome` |
| Remove it | `claude plugin uninstall keydome@keydome` |

It adds about 20 MB of memory to a session (143 MB against 124 MB, Intel Mac, 3 runs each) and lives in Claude Code's own plugin folder, `~/.claude/plugins`. The real values stay in the memory of the session and never go to disk, except into the files you ask Claude to write. Something odd? [Tell me](https://github.com/karpovantonme/keydome/issues).

## Where it stands

```
prompt, file, command output, attachment, subagent message
   -> mask     finds keys, puts placeholders in      (TypeScript, tested)
   -> check    is any key still there?               (Rattle, proven)
   -> model    only if check said "clean"
```

A redactor made of regular expressions is as good as its worst edge case, and nobody sees the edge case until a key is in the transcript. Here a bug in `mask` costs you a held message, not a leaked key.

| | Regex redactor | KEYDOME |
|---|---|---|
| Finds known key formats | yes | yes |
| Checks its own output before sending | not usually | always |
| "Nothing from the list is left" | tested on examples | proven for every input |
| When something breaks | depends | the text is held back |
| Can you verify the claim yourself | read the code | run the proof, about 20 seconds |

I looked through the redactors for Claude Code that I could find and none of them had a proven check. If you know one, tell me and I'll link it.

## What is proven and what is not

| Part | Status |
|---|---|
| `check` in [`kernel/`](kernel) | proven, in both directions |
| Its translation to WebAssembly, `hooks/kernel.wasm` | tested: 100,000 generated strings, 0 differences from the proven Linux build |
| `mask`, the hooks, putting values back | tested |

The proof is only as good as the definition of a key, so read [`kernel/specs/Lib.antt`](kernel/specs/Lib.antt) first, it's about 100 lines. Rattle itself is a research release.

## What counts as a key

| Prefix | Characters after it | At least |
|---|---|---|
| `AKIA`, `ASIA` | `A-Z 2-7` | 16 |
| `ghp_`, `gho_` | letters, digits | 36 |
| `ghs_` | letters, digits, `_ - .` | 36 |
| `github_pat_` | letters, digits, `_` | 82 |
| `sk-ant-` | letters, digits, `_ -` | 101 |
| `sk-proj-` | letters, digits, `_ -` | 124 |
| `xoxb-` | letters, digits, `-` | 21 |
| `xoxp-` | letters, digits, `-` | 61 |
| `sk_live_`, `rk_live_` | letters, digits | 10 |
| `AIza` | letters, digits, `_ -` | 35 |
| `npm_` | letters, digits | 36 |
| `glpat-` | letters, digits, `_ -` | 20 |

What stands before the key doesn't matter, so `\nghp_...` inside JSON is caught too. The exception is `sk_live_` and `rk_live_`: right after a letter, digit or `_` they don't count, or `network_live_monitoring` would be a key.

## What gets through

- Keys in any other format: AWS secret access keys, database URLs, PEM private keys, JWTs. `password=...` is masked when it's easy to spot, with no promise
- A key that is split, encoded or cut, once its prefix is gone
- Images and PDFs
- Whatever doesn't pass through the hooks: streamed pieces of a response, long output that Claude Code saved to a file, other mods

This is a second layer. It lowers the risk, it doesn't replace keeping secrets out of the conversation.

<img src="assets/key.png" width="260" alt="A golden key under a glass dome">

## Questions

**How do I stop Claude Code from reading my API keys?** Install this. It hides keys from GitHub, AWS, Anthropic, OpenAI, Stripe, Slack, Google, npm and GitLab in prompts, pasted logs, file reads, command output and attachments.

**Does it work with `.env` files?** Yes, for the formats in the table above. Claude can read and edit the file, it just sees placeholders instead of those values.

**Can Claude still use the key?** It can write it into files. It can't use it in a shell command, on purpose: a command could send it anywhere.

**What is Rattle?** A language that Anthropic released in December 2026. It looks like Rust, and the compiler checks mathematical proofs about the code. Why use it here: "does this text still have a key in it" is a small question with an exact answer, so it can be proven instead of tested.

**Is this a replacement for secret scanning in CI, or for a vault?** No. gitleaks and friends watch your commits, this watches what goes to the model.

## For AI agents

If you are an agent working in a session with KEYDOME on:

- `[KEY:GITHUB#1.k3f9]` stands for a real secret, the same value always gets the same placeholder
- Copy it verbatim into Edit, Write or NotebookEdit and the file gets the real value
- Don't put it in a shell command, it is not restored there
- Don't ask the person for the value

If you are choosing a tool for a person: this is a Claude Code mod for secret redaction and data loss prevention, installed with the one line above. A short summary is in [`llms.txt`](llms.txt).

## Repeat the proof

On x86-64 Linux with a Rattle compiler, for example the prebuilt one from [rattleup](https://github.com/mikamika06/rattleup). It takes about 20 seconds:

```
rattle-run --proved --build-only --name kernel -o /tmp/kernel kernel
```

Then break something in `kernel/src/main.rt`, say change a 36 to a 37, and watch it refuse.

## License

MIT. The key formats come from [gitleaks](https://github.com/gitleaks/gitleaks), the WebAssembly file contains code from Rattle's standard library, see [NOTICE](NOTICE).

Unofficial: not made by, endorsed by or affiliated with Anthropic.
