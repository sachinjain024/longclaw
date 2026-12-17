/**
 * Settings → Agents (LC-291a 6.2; prototype scene G; copy deck
 * `settings.agents.*`).
 *
 * LongClaw adds its hook to each installed agent's own settings without
 * asking, and checks it on every launch and whenever the file changes. This
 * pane is only where to turn one off. It is app-wide, because an agent's
 * settings are the user's, not a project's.
 *
 * Every string comes from `AGENT_COPY`, the settled deck's rows.
 */

import { useEffect, useState } from "react";
import {
  listenForAgentHooks,
  readAgentHooks,
  setAgentHook,
  type AgentHookRow,
  type HookedAgent,
} from "./api";
import { normalizeError } from "./errors";
import { useMutationStore } from "./mutations";
import { AGENT_NAMES } from "./terminalStatus";

/** The pane's copy, one row of the deck each. */
export const AGENT_COPY = {
  /** `settings.agents.intro` */
  intro:
    "LongClaw adds a small hook to each agent's own settings, so it knows which session runs in which terminal and when an agent needs you. Nothing leaves your Mac.",
  /** `settings.agents.does` */
  does: "Resume after a restart and show when it needs you.",
  /** `settings.agents.does.status` (Antigravity) */
  doesStatus:
    "Shows when it is working and when it is done. LongClaw can't resume it after a restart yet.",
  /** `settings.agents.nohook` (Cursor) */
  noHook:
    "LongClaw can't add a hook to it yet. Its terminal shows that it is running.",
  /** `settings.agents.file`, around the file's path. */
  fileBefore: "Its hook is in ",
  fileAfter: ".",
  /** `settings.agents.codex.review` */
  codexReview:
    "Codex asks you to review LongClaw's hook the first time it starts after the hook is added.",
  /** `settings.agents.unreadable`, around the file's path. */
  unreadableBefore: "LongClaw can't read ",
  unreadableAfter:
    ", so it has left it alone. Once the file is fixed, LongClaw adds its hook again.",
  /** `settings.agents.missing` */
  missing: "Not installed.",
  /** `settings.agents.switch.aria` */
  switchLabel: (agent: string) => `Resume ${agent} and show its status`,
  /** `settings.agents.switch.aria.status` (Antigravity) */
  switchLabelStatus: (agent: string) => `Show ${agent}'s status`,
  /** `settings.agents.without` */
  without:
    "Without the hook, an agent comes back as a plain shell after a restart, and its terminal only shows that it is running.",
} as const;

export function AgentsSection() {
  const [rows, setRows] = useState<AgentHookRow[]>([]);
  useEffect(() => {
    let live = true;
    // Reading checks and repairs, so the pane opens on what is true now.
    void readAgentHooks().then(
      (next) => live && setRows(next),
      () => {},
    );
    const unlisten = listenForAgentHooks((next) => live && setRows(next));
    return () => {
      live = false;
      void unlisten.then((stop) => stop()).catch(() => {});
    };
  }, []);

  function toggle(agent: HookedAgent, on: boolean) {
    void setAgentHook(agent, on).then(setRows, (error: unknown) =>
      useMutationStore
        .getState()
        .raise({ message: normalizeError(error).message, tone: "danger" }),
    );
  }

  return (
    <>
      <p className="settings-subhead">{AGENT_COPY.intro}</p>
      {rows.map((row) => (
        <AgentRow key={row.agent} row={row} onToggle={toggle} />
      ))}
      <p className="settings-note">{AGENT_COPY.without}</p>
    </>
  );
}

function AgentRow(props: {
  row: AgentHookRow;
  onToggle: (agent: HookedAgent, on: boolean) => void;
}) {
  const { row } = props;
  const name = AGENT_NAMES[row.agent];
  if (!row.hookable || row.agent === "cursor") {
    return (
      <div className="agent-row">
        <h3>{name}</h3>
        <p>{AGENT_COPY.noHook}</p>
      </div>
    );
  }
  const agent = row.agent;
  const on = row.on && row.installed;
  const file = <code>{row.file}</code>;
  // Antigravity reports its status but cannot be resumed.
  const statusOnly = agent === "antigravity";
  return (
    <div className="agent-row">
      <h3>{name}</h3>
      <button
        type="button"
        tabIndex={0}
        className="switch"
        role="switch"
        aria-checked={on}
        aria-label={
          statusOnly
            ? AGENT_COPY.switchLabelStatus(name)
            : AGENT_COPY.switchLabel(name)
        }
        disabled={!row.installed}
        onClick={() => props.onToggle(agent, !row.on)}
      />
      {row.installed ? (
        <p>
          {statusOnly ? AGENT_COPY.doesStatus : AGENT_COPY.does}
          {on && (
            <>
              <br />
              {row.unreadable ? (
                <>
                  {AGENT_COPY.unreadableBefore}
                  {file}
                  {AGENT_COPY.unreadableAfter}
                </>
              ) : (
                <>
                  {AGENT_COPY.fileBefore}
                  {file}
                  {AGENT_COPY.fileAfter}
                </>
              )}
            </>
          )}
          {on && agent === "codex" && (
            <>
              <br />
              {AGENT_COPY.codexReview}
            </>
          )}
        </p>
      ) : (
        <p>{AGENT_COPY.missing}</p>
      )}
    </div>
  );
}
