import type { ReactNode } from "react";
import type { HookedAgent } from "./api";
import type { TerminalState } from "./terminalStatus";

/**
 * The agents LongClaw knows when it sees one running (LC-291a 19.1; ticket
 * § Agent integration, spec story 52): the running agent's own mark leads its
 * terminal's row, its header and its row in the palette's Tabs group, and the
 * terminal glyph does otherwise. It is known from the foreground process
 * alone, so it shows without a hook, and in a ticket terminal whose name is
 * fixed. Modelled on Orca, which swaps a row's icon for the agent's while it
 * runs.
 *
 * One row per agent. Adding one is a row here: its id, the name Settings and
 * the statuses give it, the command names that start it, the script names an
 * interpreter runs it as, and its mark. Every command name was checked
 * against a real install or the agent's own package or docs (the PR for 19.1
 * lists how); a name that could not be is left out rather than guessed. A
 * name another common program also installs is narrowed by the argument
 * after it where the two can be told apart that way (21.1), and the row says
 * what is left that cannot be.
 *
 * The marks are LongClaw's own line drawings, not the vendors' logos: one
 * stroke weight on a 16-unit grid, drawn in `currentColor`, so they take the
 * ink of whatever they sit in and never a brand colour (the prototype's
 * stand-ins for the six it drew, and the same hand for the rest).
 */
export interface KnownAgent {
  id: AgentId;
  /** As Settings and the statuses name it (copy deck `settings.agents.*`). */
  name: string;
  /** The program names that start it, as the foreground's first word reads. */
  commands: readonly string[];
  /**
   * Any other script an interpreter runs it as, by its file name without the
   * extension: Crush's `node …/run-crush.js`. A command name is always one
   * already and is not repeated here, since an npm bin is a link named for
   * the command (`node …/bin/codex`) and its file is often named so too
   * (`node …/codex.js`). Absent, its commands are its only scripts.
   */
  scripts?: readonly string[];
  /**
   * For a name another program shares: whether a command line whose first
   * argument is `first` (`undefined` when it has none) is this agent's
   * rather than the other's. Absent, every one is.
   */
  takes?: (first: string | undefined) => boolean;
  /** The mark's drawing, inside a 16×16 viewBox. */
  mark: ReactNode;
}

export type AgentId =
  | HookedAgent
  | "cursor"
  | "opencode"
  | "minimax"
  | "copilot"
  | "amp"
  | "aider"
  | "qwen"
  | "goose"
  | "crush"
  | "droid"
  | "kiro";

// DeepSeek is left out (21.4). Its first-party CLI, `dsh` (DeepSeek Harness,
// @deepseek-ai/dsh), is a browser-first harness in developer preview with no
// interactive terminal mode; add it once one ships. `dsh` is also the old
// distributed shell, so its row will need a `takes`. The community DeepSeek
// CLIs (`deepcode`, `deepseek-tui`, `deepseek`) are not first-party.
export const AGENTS: readonly KnownAgent[] = [
  {
    id: "claude",
    name: "Claude Code",
    // A native binary (~/.local/bin/claude); @anthropic-ai/claude-code's bin
    // is a native executable too.
    commands: ["claude"],
    mark: (
      <path d="M8 2.5v3.5M8 10v3.5M2.5 8H6M10 8h3.5M4.1 4.1l2.5 2.5M9.4 9.4l2.5 2.5M4.1 11.9l2.5-2.5M9.4 6.6l2.5-2.5" />
    ),
  },
  {
    id: "codex",
    name: "Codex",
    // @openai/codex: bin `codex` → bin/codex.js, run by node.
    commands: ["codex"],
    mark: (
      <>
        <path d="M8 1.8l5.4 3.1v6.2L8 14.2l-5.4-3.1V4.9z" />
        <path d="M6 6.6L7.6 8 6 9.4M8.6 9.6h1.6" />
      </>
    ),
  },
  {
    id: "grok",
    name: "Grok",
    // A native binary, ~/.grok/bin/grok (10.5).
    commands: ["grok"],
    mark: (
      <>
        <circle cx="8" cy="8" r="5.5" />
        <path d="M4.4 11.6l7.2-7.2" />
      </>
    ),
  },
  {
    id: "gemini",
    name: "Gemini CLI",
    // @google/gemini-cli: bin `gemini` → bundle/gemini.js, run by node.
    commands: ["gemini"],
    mark: (
      <path d="M8 2c.6 3.2 2.8 5.4 6 6-3.2.6-5.4 2.8-6 6-.6-3.2-2.8-5.4-6-6 3.2-.6 5.4-2.8 6-6z" />
    ),
  },
  {
    id: "antigravity",
    name: "Antigravity",
    // A native binary, ~/.local/bin/agy.
    commands: ["agy"],
    mark: <path d="M3 13L8 3l5 10M5.2 9h5.6" />,
  },
  {
    id: "cursor",
    name: "Cursor",
    // cursor.com/install links both `agent` and `cursor-agent`; `agent` is
    // too common a word to take for Cursor's, so only the long name counts.
    commands: ["cursor-agent"],
    mark: (
      <>
        <path d="M8 1.8l5.4 3.1v6.2L8 14.2l-5.4-3.1V4.9z" />
        <path d="M5.5 5.6l5.5 2.4-5.5 2.4z" />
      </>
    ),
  },
  {
    id: "opencode",
    name: "OpenCode",
    // opencode-ai: bin `opencode`, a native executable.
    commands: ["opencode"],
    mark: <path d="M5.5 3H3.5v10h2M10.5 3h2v10h-2M7 10.5h2" />,
  },
  {
    id: "minimax",
    name: "MiniMax Code",
    // @minimax-ai/code: bin `mcode` → cli.js, run by node.
    commands: ["mcode"],
    mark: <path d="M2.5 12.5v-9L8 9.5l5.5-6v9" />,
  },
  {
    id: "copilot",
    name: "GitHub Copilot CLI",
    // @github/copilot: bin `copilot` → npm-loader.js, run by node; brew's
    // copilot-cli cask installs a native `copilot`. AWS Copilot CLI's binary
    // is `copilot` too, and its long runs (`copilot deploy`, `svc logs`,
    // `run local`) would show this mark, so its own subcommands are refused.
    // GitHub's flags take values (`--model gpt-5`), so only a refusal can
    // work here. What both name (`app`, `init`, `version`, `completion`)
    // stays GitHub's: the mark is decoration, and the row still names the
    // command.
    commands: ["copilot"],
    takes: (first) => !AWS_COPILOT.has(first ?? ""),
    mark: (
      <>
        <circle cx="5" cy="8.5" r="2.5" />
        <circle cx="11" cy="8.5" r="2.5" />
        <path d="M7.5 8.5h1M2.5 8.5V6.5M13.5 8.5V6.5" />
      </>
    ),
  },
  {
    id: "amp",
    name: "Amp",
    // @ampcode/cli: bin `amp`, a native executable (@sourcegraph/amp's was
    // dist/main.js, run by node, until mid-2026). The amp text editor
    // (amp.rs, brew `amp`) is `amp` too, run as `amp [path]`; Amp's first
    // argument is a flag or a subcommand (`-x`, `login`, `threads`). A flag
    // is Amp's whatever it holds (`--settings-file=~/x`, 22.1); any other
    // word holding a `/`, `.` or `~` is a path, so the editor's. A path with
    // none (`amp Makefile`) cannot be told from a subcommand and keeps the
    // mark, as a bare `amp` does: Amp is the far commoner of the two, and
    // brew counts ~560 editor installs a year.
    commands: ["amp"],
    takes: (first) => !first || first.startsWith("-") || !/[./~]/.test(first),
    mark: <path d="M9.2 1.8L4 9h4l-1.2 5.2L12 7H8z" />,
  },
  {
    id: "aider",
    name: "Aider",
    // aider-chat (PyPI): the `aider` script, run by its venv's python.
    commands: ["aider"],
    mark: <path d="M3 13l.9-3.4 7-7 2.5 2.5-7 7zM9.4 4.1l2.5 2.5" />,
  },
  {
    id: "qwen",
    name: "Qwen Code",
    // @qwen-code/qwen-code: bin `qwen` → cli-entry.js, run by node.
    commands: ["qwen"],
    mark: (
      <>
        <rect x="2.5" y="2.5" width="10" height="10" rx="3.5" />
        <path d="M9.5 9.5l4 4" />
      </>
    ),
  },
  {
    id: "goose",
    name: "Goose",
    // block/goose: the install script puts a native `goose` binary in
    // ~/.local/bin; brew's block-goose-cli does too. pressly/goose, the
    // database migration tool, is `goose` as well (brew `goose`, or `go
    // install`), and its runs (`goose up`, `goose -dir db postgres … up`)
    // would show this mark. Goose takes no flag before its subcommand, and
    // the migration tool's commands and drivers are none of Goose's, so only
    // a bare `goose` or one of Goose's own subcommands counts. GOOSE is an
    // allowlist that follows block/goose's cli.rs, so it must be updated
    // when Goose adds a subcommand, or that subcommand loses the mark.
    commands: ["goose"],
    takes: (first) => first === undefined || GOOSE.has(first),
    mark: (
      <>
        <path d="M7 9V4.5a2.2 2.2 0 0 1 4.4 0v.2l2.3.9-2.3.9v3a4 4 0 0 1-4 4H2.5C2.5 11 4.5 9 7 9z" />
        <path d="M9.2 4.3h.01" />
      </>
    ),
  },
  {
    id: "crush",
    name: "Crush",
    // @charmland/crush: bin `crush` → run-crush.js, which starts the native
    // binary; brew installs the binary as `crush` itself.
    commands: ["crush"],
    scripts: ["run-crush"],
    mark: (
      <path d="M8 13.2S2.5 9.8 2.5 6.2a2.8 2.8 0 0 1 5.5-.8 2.8 2.8 0 0 1 5.5.8c0 3.6-5.5 7-5.5 7z" />
    ),
  },
  {
    id: "droid",
    name: "Factory Droid",
    // @factory/cli (and `droid` on npm): bin `droid`.
    commands: ["droid"],
    mark: (
      <>
        <rect x="3" y="5" width="10" height="8" rx="2" />
        <path d="M8 5V2.5M6 9h.01M10 9h.01" />
      </>
    ),
  },
  {
    id: "kiro",
    name: "Kiro",
    // kiro.dev/docs/cli: `kiro-cli`, alone or as `kiro-cli chat`.
    commands: ["kiro-cli"],
    mark: (
      <>
        <path d="M3.5 13.5V7.5a4.5 4.5 0 0 1 9 0v6l-1.5-1.2-1.5 1.2L8 12.3l-1.5 1.2L5 12.3z" />
        <path d="M6.5 7.5h.01M9.5 7.5h.01" />
      </>
    ),
  },
];

/**
 * AWS Copilot CLI's subcommands that GitHub Copilot CLI has no command of its
 * own for (aws/copilot-cli cmd/copilot/main.go; docs.github.com, Copilot CLI
 * command reference). Its local run is `copilot run local`, two words, and
 * GitHub's only `run` is `copilot workflow run`, so `run` alone is AWS's.
 */
const AWS_COPILOT = new Set([
  "docs",
  "env",
  "svc",
  "job",
  "task",
  "run",
  "storage",
  "secret",
  "pipeline",
  "deploy",
]);

/**
 * Goose's subcommands and their aliases, an allowlist copied from block/goose
 * (goose-cli's cli.rs). A subcommand Goose adds later is not in it, so
 * `goose <new>` loses the mark and no test fails: update this list when Goose
 * adds one (22.2).
 */
const GOOSE = new Set([
  "configure",
  "info",
  "doctor",
  "mcp",
  "acp",
  "roam",
  "serve",
  "session",
  "s",
  "run",
  "recipe",
  "skills",
  "plugin",
  "schedule",
  "sched",
  "gateway",
  "gw",
  "update",
  "term",
  "local-models",
  "lm",
  "completion",
  "validate-extensions",
  "mcp-probe",
]);

const BY_ID = new Map(AGENTS.map((agent) => [agent.id, agent]));

/** The agent with id `id`. */
export function knownAgent(id: AgentId): KnownAgent {
  return BY_ID.get(id)!;
}

/**
 * The interpreters an agent may run under, so the foreground's first word is
 * theirs and the agent is the script after it: `node …/codex.js`,
 * `bun …/opencode`, `python3.12 …/bin/aider`. Exactly `node`, `nodejs`, `bun`,
 * `python`, `pythonN` and `pythonN.M`, the names the terminal host's
 * `is_interpreter` (protocol.rs) accepts; both test suites read one table of
 * them, `src-tauri/tests/fixtures/interpreters.json`, so they cannot drift (21.3).
 */
const INTERPRETER = /^(node|nodejs|bun|python(\d+(\.\d+)?)?)$/;

/** A path's last part, without a script's extension. */
function scriptName(word: string): string {
  const base = word.slice(word.lastIndexOf("/") + 1);
  return base.replace(/\.(c|m)?(js|ts)$|\.py$/, "");
}

/**
 * The agent a foreground command line runs (`zsh`, `claude --resume s1`,
 * `node /opt/…/codex.js`), or `undefined` when it runs none. The program is
 * matched by its own name; an interpreter is looked past, to the first
 * argument that is not one of its flags, matched by its script name. The
 * argument after either is checked against the row's `takes`.
 *
 * A flag's value is not skipped, so a value given as its own word is taken
 * for the script: `python -W ignore -m aider` and `node -r dotenv/config
 * …/codex.js` name no agent, and fall back to the hook's agent or the
 * terminal glyph (21.5). `--require=dotenv/config` is one word and is
 * skipped. That is deliberate: which flags take a value differs per
 * interpreter and version, and a missed agent only falls back, where a wrong
 * one would be shown. `Agent::of_command` in protocol.rs has the same
 * limit, and both suites pin it from `interpreters.json`.
 */
export function agentOf(
  command: string | null | undefined,
): KnownAgent | undefined {
  const words = command?.trim().split(/\s+/) ?? [];
  if (!words[0]) return undefined;
  const program = words[0].slice(words[0].lastIndexOf("/") + 1);
  const named = AGENTS.find((agent) => agent.commands.includes(program));
  if (named) return takes(named, words[1]);
  if (!INTERPRETER.test(program)) return undefined;
  const at = words.findIndex((word, i) => i > 0 && !word.startsWith("-"));
  if (at < 0) return undefined;
  const name = scriptName(words[at]);
  const scripted = AGENTS.find(
    (agent) => agent.commands.includes(name) || agent.scripts?.includes(name),
  );
  return scripted && takes(scripted, words[at + 1]);
}

/** `agent`, unless the argument after its command says it is another's. */
function takes(
  agent: KnownAgent,
  first: string | undefined,
): KnownAgent | undefined {
  return (agent.takes?.(first) ?? true) ? agent : undefined;
}

/**
 * The agent whose mark leads a terminal in `state` whose foreground runs
 * `command`: only while something runs on it, and then whatever the
 * foreground names, or else the agent whose hook is reporting on it (an
 * agent run some way the table does not know).
 */
export function runningAgent(
  state: TerminalState | undefined,
  command: string | null | undefined,
): AgentId | undefined {
  if (state?.kind !== "agent" && state?.kind !== "running") return undefined;
  const named = agentOf(state.kind === "running" ? state.command : command);
  if (named) return named.id;
  return state.kind === "agent" ? state.agent : undefined;
}

/**
 * What leads a terminal's row, its header and its palette row: the running
 * agent's mark, or the terminal glyph. Decoration only: the row's words name
 * the terminal and what it is doing.
 */
export function TerminalGlyph(props: { agent?: AgentId; className: string }) {
  if (!props.agent)
    return (
      <span className={props.className} aria-hidden="true">
        ›_
      </span>
    );
  return (
    <span
      className={`${props.className} agent`}
      aria-hidden="true"
      data-agent={props.agent}
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {knownAgent(props.agent).mark}
      </svg>
    </span>
  );
}
