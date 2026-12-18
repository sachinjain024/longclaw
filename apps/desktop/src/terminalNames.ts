/**
 * What a terminal is called (LC-291a 3.3; ticket § Terminals, _Naming_).
 *
 * A terminal is named automatically until someone names it. The automatic
 * name follows a title while the program that set it is still in front — the
 * host drops one its program left behind, so vim's goes when vim exits and a
 * prompt's gives way to the job it starts — and is otherwise `{command}`
 * (copy deck `term.name.auto`, 19.3): the command line of whatever is in the
 * foreground, which the host reads from the process itself, so `zsh` at a
 * prompt and `npm run dev` while that runs. The folder is left out, because
 * in a project's own list it is nearly always the project's and only takes
 * the sidebar's width; it names a terminal only when there is no command. A
 * name someone gives it sticks, and the title never overwrites it. Emptying
 * the name in a rename gives the automatic one back.
 */

import type { TerminalSummary } from "./api";

/** The name of a terminal the host has not described yet. */
export const UNNAMED = "Terminal";

type Described = Pick<TerminalSummary, "title" | "cwd" | "command">;

/** The automatic name, from what `terminal_list` says the terminal runs. */
export function automaticName(summary: Described | undefined): string {
  const title = summary?.title?.trim();
  if (title) return title;
  const command = summary?.command?.trim() || undefined;
  if (command) return command;
  const dir = summary?.cwd ? lastPart(summary.cwd) : undefined;
  return dir ?? UNNAMED;
}

/** The name a terminal goes by: the one given it, or the automatic one. */
export function terminalName(
  given: string | undefined,
  summary: Described | undefined,
): string {
  return given ?? automaticName(summary);
}

/**
 * What saving a rename leaves: `{ name }` to store, where an `undefined` name
 * restores the automatic one, or `undefined` when nothing changes. Saving the
 * field as it was shown changes nothing, so a Return on an automatic name does
 * not pin it and stop it following the shell.
 */
export function renameTo(
  typed: string,
  shown: string,
  automatic: string,
): { name: string | undefined } | undefined {
  const name = typed.trim();
  if (name === shown.trim()) return undefined;
  if (!name) return { name: undefined };
  // Typed back to the automatic name: the same as emptying the field.
  if (name === automatic) return { name: undefined };
  return { name };
}

function lastPart(path: string): string {
  const trimmed = path.replace(/\/+$/, "");
  if (!trimmed) return "/";
  return trimmed.slice(trimmed.lastIndexOf("/") + 1);
}
