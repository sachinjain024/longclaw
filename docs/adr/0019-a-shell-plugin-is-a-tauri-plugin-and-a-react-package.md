# A Longshell plugin is a Tauri plugin and a React package, and the app does the composing

**Status:** accepted 2026-12-26, for [LC-319p](../../.longclaw/tickets/LC-319p/ticket.md).

LongClaw's reusable desktop foundation is being extracted as Longshell, an open-source framework for other developers. Each capability is a **plugin**: its Rust half is a standard Tauri plugin, which brings its own commands, state, startup hooks and permissions, and its React half exports components and hooks that the app places in its own layout. A plugin may have only one of the halves, and knows nothing about tickets or projects.

## Considered options

- **Plain crates and React packages**, with the app registering every command, permission and piece of state. Workable for LongClaw, but tedious and easy to get wrong for a developer new to it.
- **Plugins Longshell loads**, each declaring its panes, palette entries, shortcuts and settings for Longshell to assemble. Easiest to adopt, but a large contract to design and support that only LongClaw would have tested.

Tauri's contract is already defined and documented, so choosing it leaves no backend contract to invent. Longshell may still gain declared extension points later, where real plugins show the need.

## Consequences

- A command that moves into a plugin is renamed: `update_status` becomes `plugin:<name>|update_status`. `api.ts`, the test and probe stubs, and the capabilities file change with each extraction.
- An app grants each plugin's permissions in its own capabilities file, so what the webview may ask of Rust stays readable in one place.
