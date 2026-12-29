/**
 * The types of `tokens.mjs`, for the TypeScript tests that read the merged
 * tokens. Only what they read is spelled out.
 */

/** The merged token set, in the format of the two files. */
export interface MergedTokens {
  space: Record<string, number>;
  size: Record<string, number | string>;
  [section: string]: unknown;
}

/** The merged token set: LongClaw's file over Longshell's base tokens. */
export function readTokens(path?: string): MergedTokens;
