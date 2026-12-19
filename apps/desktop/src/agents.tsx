import type { ReactNode } from "react";
import type { HookedAgent } from "./api";
import type { TerminalState } from "./terminalStatus";

/*
 * The vendor marks below are the monochrome glyphs of Lobe Icons 1.107.0
 * (@lobehub/icons-static-svg, github.com/lobehub/lobe-icons), under this
 * licence. The marks themselves are their owners' trademarks.
 *
 * MIT License
 *
 * Copyright (c) 2023 LobeHub
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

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
 * The marks are the vendors' own, so an agent is known by the mark its
 * makers gave it: the monochrome glyphs of Lobe Icons (@lobehub/icons,
 * MIT; the marks themselves are their owners' trademarks), filled on a
 * 24-unit grid in `currentColor`, so they take the ink of whatever they sit
 * in and never a brand colour. Aider, Crush and Factory Droid publish no
 * mark Lobe Icons or Simple Icons carry, and keep LongClaw's own stand-in,
 * a line drawing on a 16-unit grid ([`Drawn`]). They replaced the
 * prototype's stand-ins, which read as other things at 14px: Grok's was a
 * circle with a slash, the sign for "stop".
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
  /**
   * The mark: filled paths inside a 24×24 viewBox, or a stand-in wrapped
   * in [`Drawn`].
   */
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
      <path d="M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z" />
    ),
  },
  {
    id: "codex",
    name: "Codex",
    // @openai/codex: bin `codex` → bin/codex.js, run by node.
    commands: ["codex"],
    mark: (
      <path d="M9.205 8.658v-2.26c0-.19.072-.333.238-.428l4.543-2.616c.619-.357 1.356-.523 2.117-.523 2.854 0 4.662 2.212 4.662 4.566 0 .167 0 .357-.024.547l-4.71-2.759a.797.797 0 00-.856 0l-5.97 3.473zm10.609 8.8V12.06c0-.333-.143-.57-.429-.737l-5.97-3.473 1.95-1.118a.433.433 0 01.476 0l4.543 2.617c1.309.76 2.189 2.378 2.189 3.948 0 1.808-1.07 3.473-2.76 4.163zM7.802 12.703l-1.95-1.142c-.167-.095-.239-.238-.239-.428V5.899c0-2.545 1.95-4.472 4.591-4.472 1 0 1.927.333 2.712.928L8.23 5.067c-.285.166-.428.404-.428.737v6.898zM12 15.128l-2.795-1.57v-3.33L12 8.658l2.795 1.57v3.33L12 15.128zm1.796 7.23c-1 0-1.927-.332-2.712-.927l4.686-2.712c.285-.166.428-.404.428-.737v-6.898l1.974 1.142c.167.095.238.238.238.428v5.233c0 2.545-1.974 4.472-4.614 4.472zm-5.637-5.303l-4.544-2.617c-1.308-.761-2.188-2.378-2.188-3.948A4.482 4.482 0 014.21 6.327v5.423c0 .333.143.571.428.738l5.947 3.449-1.95 1.118a.432.432 0 01-.476 0zm-.262 3.9c-2.688 0-4.662-2.021-4.662-4.519 0-.19.024-.38.047-.57l4.686 2.71c.286.167.571.167.856 0l5.97-3.448v2.26c0 .19-.07.333-.237.428l-4.543 2.616c-.619.357-1.356.523-2.117.523zm5.899 2.83a5.947 5.947 0 005.827-4.756C22.287 18.339 24 15.84 24 13.296c0-1.665-.713-3.282-1.998-4.448.119-.5.19-.999.19-1.498 0-3.401-2.759-5.947-5.946-5.947-.642 0-1.26.095-1.88.31A5.962 5.962 0 0010.205 0a5.947 5.947 0 00-5.827 4.757C1.713 5.447 0 7.945 0 10.49c0 1.666.713 3.283 1.998 4.448-.119.5-.19 1-.19 1.499 0 3.401 2.759 5.946 5.946 5.946.642 0 1.26-.095 1.88-.309a5.96 5.96 0 004.162 1.713z" />
    ),
  },
  {
    id: "grok",
    name: "Grok",
    // A native binary, ~/.grok/bin/grok (10.5).
    commands: ["grok"],
    mark: (
      <path d="M9.27 15.29l7.978-5.897c.391-.29.95-.177 1.137.272.98 2.369.542 5.215-1.41 7.169-1.951 1.954-4.667 2.382-7.149 1.406l-2.711 1.257c3.889 2.661 8.611 2.003 11.562-.953 2.341-2.344 3.066-5.539 2.388-8.42l.006.007c-.983-4.232.242-5.924 2.75-9.383.06-.082.12-.164.179-.248l-3.301 3.305v-.01L9.267 15.292M7.623 16.723c-2.792-2.67-2.31-6.801.071-9.184 1.761-1.763 4.647-2.483 7.166-1.425l2.705-1.25a7.808 7.808 0 00-1.829-1A8.975 8.975 0 005.984 5.83c-2.533 2.536-3.33 6.436-1.962 9.764 1.022 2.487-.653 4.246-2.34 6.022-.599.63-1.199 1.259-1.682 1.925l7.62-6.815" />
    ),
  },
  {
    id: "gemini",
    name: "Gemini CLI",
    // @google/gemini-cli: bin `gemini` → bundle/gemini.js, run by node.
    commands: ["gemini"],
    mark: (
      <>
        <path d="M16.793 10.358v3.867L7.236 18.82v-2.8l7.751-3.728-7.75-3.728V5.763l9.556 4.595z" />
        <path d="M19.608 0A4.392 4.392 0 0124 4.392v15.216A4.392 4.392 0 0119.608 24H4.392A4.392 4.392 0 010 19.608V4.392A4.392 4.392 0 014.392 0h15.216zM4.26 1.444A2.816 2.816 0 001.444 4.26v15.48a2.816 2.816 0 002.816 2.816h15.48a2.816 2.816 0 002.816-2.816V4.26a2.816 2.816 0 00-2.816-2.816H4.26z" />
      </>
    ),
  },
  {
    id: "antigravity",
    name: "Antigravity",
    // A native binary, ~/.local/bin/agy.
    commands: ["agy"],
    mark: (
      <path d="M21.751 22.607c1.34 1.005 3.35.335 1.508-1.508C17.73 15.74 18.904 1 12.037 1 5.17 1 6.342 15.74.815 21.1c-2.01 2.009.167 2.511 1.507 1.506 5.192-3.517 4.857-9.714 9.715-9.714 4.857 0 4.522 6.197 9.714 9.715z" />
    ),
  },
  {
    id: "cursor",
    name: "Cursor",
    // cursor.com/install links both `agent` and `cursor-agent`; `agent` is
    // too common a word to take for Cursor's, so only the long name counts.
    commands: ["cursor-agent"],
    mark: (
      <path d="M22.106 5.68L12.5.135a.998.998 0 00-.998 0L1.893 5.68a.84.84 0 00-.419.726v11.186c0 .3.16.577.42.727l9.607 5.547a.999.999 0 00.998 0l9.608-5.547a.84.84 0 00.42-.727V6.407a.84.84 0 00-.42-.726zm-.603 1.176L12.228 22.92c-.063.108-.228.064-.228-.061V12.34a.59.59 0 00-.295-.51l-9.11-5.26c-.107-.062-.063-.228.062-.228h18.55c.264 0 .428.286.296.514z" />
    ),
  },
  {
    id: "opencode",
    name: "OpenCode",
    // opencode-ai: bin `opencode`, a native executable.
    commands: ["opencode"],
    mark: <path d="M16 6H8v12h8V6zm4 16H4V2h16v20z" />,
  },
  {
    id: "minimax",
    name: "MiniMax Code",
    // @minimax-ai/code: bin `mcode` → cli.js, run by node.
    commands: ["mcode"],
    mark: (
      <path d="M16.278 2c1.156 0 2.093.927 2.093 2.07v12.501a.74.74 0 00.744.709.74.74 0 00.743-.709V9.099a2.06 2.06 0 012.071-2.049A2.06 2.06 0 0124 9.1v6.561a.649.649 0 01-.652.645.649.649 0 01-.653-.645V9.1a.762.762 0 00-.766-.758.762.762 0 00-.766.758v7.472a2.037 2.037 0 01-2.048 2.026 2.037 2.037 0 01-2.048-2.026v-12.5a.785.785 0 00-.788-.753.785.785 0 00-.789.752l-.001 15.904A2.037 2.037 0 0113.441 22a2.037 2.037 0 01-2.048-2.026V18.04c0-.356.292-.645.652-.645.36 0 .652.289.652.645v1.934c0 .263.142.506.372.638.23.131.514.131.744 0a.734.734 0 00.372-.638V4.07c0-1.143.937-2.07 2.093-2.07zm-5.674 0c1.156 0 2.093.927 2.093 2.07v11.523a.648.648 0 01-.652.645.648.648 0 01-.652-.645V4.07a.785.785 0 00-.789-.78.785.785 0 00-.789.78v14.013a2.06 2.06 0 01-2.07 2.048 2.06 2.06 0 01-2.071-2.048V9.1a.762.762 0 00-.766-.758.762.762 0 00-.766.758v3.8a2.06 2.06 0 01-2.071 2.049A2.06 2.06 0 010 12.9v-1.378c0-.357.292-.646.652-.646.36 0 .653.29.653.646V12.9c0 .418.343.757.766.757s.766-.339.766-.757V9.099a2.06 2.06 0 012.07-2.048 2.06 2.06 0 012.071 2.048v8.984c0 .419.343.758.767.758.423 0 .766-.339.766-.758V4.07c0-1.143.937-2.07 2.093-2.07z" />
    ),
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
      <path d="M19.245 5.364c1.322 1.36 1.877 3.216 2.11 5.817.622 0 1.2.135 1.592.654l.73.964c.21.278.323.61.323.955v2.62c0 .339-.173.669-.453.868C20.239 19.602 16.157 21.5 12 21.5c-4.6 0-9.205-2.583-11.547-4.258-.28-.2-.452-.53-.453-.868v-2.62c0-.345.113-.679.321-.956l.73-.963c.392-.517.974-.654 1.593-.654l.029-.297c.25-2.446.81-4.213 2.082-5.52 2.461-2.54 5.71-2.851 7.146-2.864h.198c1.436.013 4.685.323 7.146 2.864zm-7.244 4.328c-.284 0-.613.016-.962.05-.123.447-.305.85-.57 1.108-1.05 1.023-2.316 1.18-2.994 1.18-.638 0-1.306-.13-1.851-.464-.516.165-1.012.403-1.044.996a65.882 65.882 0 00-.063 2.884l-.002.48c-.002.563-.005 1.126-.013 1.69.002.326.204.63.51.765 2.482 1.102 4.83 1.657 6.99 1.657 2.156 0 4.504-.555 6.985-1.657a.854.854 0 00.51-.766c.03-1.682.006-3.372-.076-5.053-.031-.596-.528-.83-1.046-.996-.546.333-1.212.464-1.85.464-.677 0-1.942-.157-2.993-1.18-.266-.258-.447-.661-.57-1.108-.32-.032-.64-.049-.96-.05zm-2.525 4.013c.539 0 .976.426.976.95v1.753c0 .525-.437.95-.976.95a.964.964 0 01-.976-.95v-1.752c0-.525.437-.951.976-.951zm5 0c.539 0 .976.426.976.95v1.753c0 .525-.437.95-.976.95a.964.964 0 01-.976-.95v-1.752c0-.525.437-.951.976-.951zM7.635 5.087c-1.05.102-1.935.438-2.385.906-.975 1.037-.765 3.668-.21 4.224.405.394 1.17.657 1.995.657h.09c.649-.013 1.785-.176 2.73-1.11.435-.41.705-1.433.675-2.47-.03-.834-.27-1.52-.63-1.813-.39-.336-1.275-.482-2.265-.394zm6.465.394c-.36.292-.6.98-.63 1.813-.03 1.037.24 2.06.675 2.47.968.957 2.136 1.104 2.776 1.11h.044c.825 0 1.59-.263 1.995-.657.555-.556.765-3.187-.21-4.224-.45-.468-1.335-.804-2.385-.906-.99-.088-1.875.058-2.265.394zM12 7.615c-.24 0-.525.015-.84.044.03.16.045.336.06.526l-.001.159a2.94 2.94 0 01-.014.25c.225-.022.425-.027.612-.028h.366c.187 0 .387.006.612.028-.015-.146-.015-.277-.015-.409.015-.19.03-.365.06-.526a9.29 9.29 0 00-.84-.044z" />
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
    mark: (
      <>
        <path d="M15.087 23.18L12.03 24l-2.097-7.823-5.738 5.738-2.251-2.251 5.718-5.719-7.769-2.082.82-3.057 11.294 3.08 3.08 11.295z" />
        <path d="M19.505 18.762l-3.057.82-2.564-9.573-9.572-2.564.819-3.057 11.295 3.079 3.08 11.295z" />
        <path d="M23.893 14.374l-3.057.82-2.565-9.572L8.7 3.057 9.52 0l11.295 3.08 3.079 11.294z" />
      </>
    ),
  },
  {
    id: "aider",
    name: "Aider",
    // aider-chat (PyPI): the `aider` script, run by its venv's python.
    commands: ["aider"],
    // No published mark to draw from: LongClaw's stand-in, on the 16-unit grid.
    mark: (
      <Drawn>
        <path d="M3 13l.9-3.4 7-7 2.5 2.5-7 7zM9.4 4.1l2.5 2.5" />
      </Drawn>
    ),
  },
  {
    id: "qwen",
    name: "Qwen Code",
    // @qwen-code/qwen-code: bin `qwen` → cli-entry.js, run by node.
    commands: ["qwen"],
    mark: (
      <path d="M19.713 2.825h-5.907c0-.251-.066-.503-.196-.728L12.819.728A1.46 1.46 0 0 0 11.559 0h-1.58c-.52 0-1 .275-1.26.728l-2.42 4.19a1.45 1.45 0 0 0 0 1.453l.791 1.37c.26.448.74.727 1.26.727h11.36c.52 0 1-.275 1.26-.728l.79-1.37a1.45 1.45 0 0 0 0-1.451l-.79-1.37a1.46 1.46 0 0 0-1.26-.728zM.195 9.905l2.951 5.115a1.46 1.46 0 0 0-.531.531l-.791 1.37a1.45 1.45 0 0 0 0 1.452l.79 1.37c.26.448.74.727 1.26.727h4.84c.52 0 1-.275 1.26-.728l.79-1.37a1.45 1.45 0 0 0 0-1.451L5.086 7.083a1.46 1.46 0 0 0-1.26-.728h-1.58c-.52 0-1 .276-1.26.728l-.79 1.37a1.45 1.45 0 0 0 0 1.452m15.888 13.367 2.951-5.115c.217.125.469.196.728.196h1.582c.52 0 1-.275 1.26-.728l.79-1.37a1.45 1.45 0 0 0 0-1.451l-2.42-4.191a1.46 1.46 0 0 0-1.259-.728h-1.582c-.52 0-1 .276-1.259.728l-5.678 9.838a1.45 1.45 0 0 0 0 1.452l.79 1.37c.26.448.74.727 1.26.727h1.582c.52 0 1-.275 1.26-.728z" />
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
      <path d="M21.595 23.61c1.167-.254 2.405-.944 2.405-.944l-2.167-1.784a12.124 12.124 0 01-2.695-3.131 12.127 12.127 0 00-3.97-4.049l-.794-.462a1.115 1.115 0 01-.488-.815.844.844 0 01.154-.575c.413-.582 2.548-3.115 2.94-3.44.503-.416 1.065-.762 1.586-1.159.074-.056.148-.112.221-.17.003-.002.007-.004.009-.007.167-.131.325-.272.45-.438.453-.524.563-.988.59-1.193-.061-.197-.244-.639-.753-1.148.319.02.705.272 1.056.569.235-.376.481-.773.727-1.171.165-.266-.08-.465-.086-.471h-.001V3.22c-.007-.007-.206-.25-.471-.086-.567.35-1.134.702-1.639 1.021 0 0-.597-.012-1.305.599a2.464 2.464 0 00-.438.45l-.007.009c-.058.072-.114.147-.17.221-.397.521-.743 1.083-1.16 1.587-.323.391-2.857 2.526-3.44 2.94a.842.842 0 01-.574.153 1.115 1.115 0 01-.815-.488l-.462-.794a12.123 12.123 0 00-4.049-3.97 12.133 12.133 0 01-3.13-2.695L1.332 0S.643 1.238.39 2.405c.352.428 1.27 1.49 2.34 2.302C1.58 4.167.73 3.75.06 3.4c-.103.765-.063 1.92.043 2.816.726.317 1.961.806 3.219 1.066-1.006.236-2.11.278-2.961.262.15.554.358 1.119.64 1.688.119.263.25.52.39.77.452.125 2.222.383 3.164.171l-2.51.897a27.776 27.776 0 002.544 2.726c2.031-1.092 2.494-1.241 4.018-2.238-2.467 2.008-3.108 2.828-3.8 3.67l-.483.678c-.25.351-.469.725-.65 1.117-.61 1.31-1.47 4.1-1.47 4.1-.154.486.202.842.674.674 0 0 2.79-.861 4.1-1.47.392-.182.766-.4 1.118-.65l.677-.483c.227-.187.453-.37.701-.586 0 0 1.705 2.02 3.458 3.349l.896-2.511c-.211.942.046 2.712.17 3.163.252.142.509.272.772.392.569.28 1.134.49 1.688.64-.016-.853.026-1.956.261-2.962.26 1.258.75 2.493 1.067 3.219.895.106 2.051.146 2.816.043a73.87 73.87 0 01-1.308-2.67c.811 1.07 1.874 1.988 2.302 2.34h-.001z" />
    ),
  },
  {
    id: "crush",
    name: "Crush",
    // @charmland/crush: bin `crush` → run-crush.js, which starts the native
    // binary; brew installs the binary as `crush` itself.
    commands: ["crush"],
    scripts: ["run-crush"],
    // No published mark to draw from: LongClaw's stand-in, on the 16-unit grid.
    mark: (
      <Drawn>
        <path d="M8 13.2S2.5 9.8 2.5 6.2a2.8 2.8 0 0 1 5.5-.8 2.8 2.8 0 0 1 5.5.8c0 3.6-5.5 7-5.5 7z" />
      </Drawn>
    ),
  },
  {
    id: "droid",
    name: "Factory Droid",
    // @factory/cli (and `droid` on npm): bin `droid`.
    commands: ["droid"],
    // No published mark to draw from: LongClaw's stand-in, on the 16-unit grid.
    mark: (
      <Drawn>
        <rect x="3" y="5" width="10" height="8" rx="2" />
        <path d="M8 5V2.5M6 9h.01M10 9h.01" />
      </Drawn>
    ),
  },
  {
    id: "kiro",
    name: "Kiro",
    // kiro.dev/docs/cli: `kiro-cli`, alone or as `kiro-cli chat`.
    commands: ["kiro-cli"],
    mark: (
      <path d="M4.594 6.677C6.67-2.226 18.746-2.211 21.16 6.632c.353 1.297 1.725 7.582-1.673 13.747-1.545 2.797-5.841 5.49-6.99 1.883C8.6 25.477 3.315 24.1 5.789 18.609l-.318.143c-3.57 1.305-3.863-1.208-3.173-2.513.45-.84.727-1.335.937-1.897.353-.975.458-1.568.593-2.498.27-1.837.277-3.607.765-5.167zm8.37.01a.92.92 0 00-.81.428c-.217.323-.33.825-.33 1.462 0 .705.15 1.89 1.14 1.89h.008c.757 0 1.214-.705 1.214-1.89 0-.622-.127-1.125-.367-1.455a1.014 1.014 0 00-.855-.435zm4.08 0a.92.92 0 00-.81.428c-.217.323-.33.825-.33 1.462 0 .705.15 1.89 1.14 1.89h.008c.757 0 1.215-.705 1.215-1.89 0-.622-.128-1.125-.368-1.455a1.014 1.014 0 00-.855-.435z" />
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
        viewBox="0 0 24 24"
        fill="currentColor"
        fillRule="evenodd"
      >
        {knownAgent(props.agent).mark}
      </svg>
    </span>
  );
}

/**
 * A stand-in mark, for an agent that publishes none: a line drawing on a
 * 16-unit grid, scaled into the vendors' 24-unit one. The stroke scales with
 * it, so 1.5 here is the 1.5 it was drawn at.
 */
function Drawn(props: { children: ReactNode }) {
  return (
    <g
      transform="scale(1.5)"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {props.children}
    </g>
  );
}
