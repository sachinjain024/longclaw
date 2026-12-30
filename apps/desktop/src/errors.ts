import type { AppError, ErrorCode } from "./types";

const ERROR_CODES = new Set<ErrorCode>([
  "cancelled",
  "invalid_project",
  "project_unavailable",
  "ticket_not_found",
  "parse_failed",
  "unsupported_version",
  "conflict",
  "permission_denied",
  "io",
  "internal",
  "too_large",
  "unsupported_media_type",
  "not_found",
]);

/**
 * The codes a Longshell package answers in, and the code of LongClaw's each
 * one is here (LC-319p 1.4c).
 *
 * A package has its own, smaller set. Most of what a package refuses reaches
 * the webview through LongClaw's own commands, and `core/error.rs` has joined
 * it to LongClaw's set by then. The updater plugin's commands are the
 * plugin's, so its errors arrive as the package wrote them, and this is the
 * same table for them: the one `core/error.rs` holds, pinned to it by
 * `ipc-contract.json` § `packageErrorCodes`. Without it `unsupported` and
 * `restarting` are codes this file does not know, and an error that carried
 * one would be reported as `internal`, a fault nobody chose.
 */
export const PACKAGE_ERROR_CODES = {
  conflict: "conflict",
  permission_denied: "permission_denied",
  io: "io",
  unsupported: "io",
  restarting: "io",
} as const satisfies Record<string, ErrorCode>;

/**
 * A package's error as LongClaw's: its code joined to LongClaw's set, and its
 * sentence, its `recoverable` and its `context` as they came. Undefined for
 * anything that is not the tagged shape, or whose code no package has.
 */
function fromPackage(error: unknown): AppError | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const candidate = error as Partial<AppError> & { code?: unknown };
  if (
    typeof candidate.code !== "string" ||
    !Object.hasOwn(PACKAGE_ERROR_CODES, candidate.code) ||
    typeof candidate.message !== "string" ||
    typeof candidate.recoverable !== "boolean"
  )
    return undefined;
  return {
    ...(candidate as AppError),
    code: PACKAGE_ERROR_CODES[
      candidate.code as keyof typeof PACKAGE_ERROR_CODES
    ],
  };
}

/**
 * The tagged error in `error`, in LongClaw's codes: LongClaw's own as it is,
 * and a package's through `PACKAGE_ERROR_CODES`. Undefined for anything else.
 */
export function readAppError(error: unknown): AppError | undefined {
  return isAppError(error) ? error : fromPackage(error);
}

export function isAppError(error: unknown): error is AppError {
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as Partial<AppError>;
  return (
    typeof candidate.code === "string" &&
    ERROR_CODES.has(candidate.code as ErrorCode) &&
    typeof candidate.message === "string" &&
    typeof candidate.recoverable === "boolean"
  );
}

/**
 * Rust rejects a command with the tagged error shape (ADR 0010). Anything else
 * reaching here is a frontend fault, and it is reported as one rather than being
 * dressed up as an expected failure.
 */
export function normalizeError(error: unknown): AppError {
  const tagged = readAppError(error);
  if (tagged) return tagged;
  return {
    code: "internal",
    message: error instanceof Error ? error.message : String(error),
    recoverable: false,
  };
}
