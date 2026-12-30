/**
 * The hosts the update path may speak to (ADR 0014), for the scripts.
 *
 * The app's own list is `ALLOWED_HOSTS` in `src-tauri/src/update.rs`: the
 * updater plugin refuses an update address or a download on any other host
 * before a request is made. `release-audit.mjs` fails unless that list is
 * this one, so the scripts that read this file agree with the built app:
 * the audit, for where the updater is pointed, and `update-manifest.mjs`, for
 * the archive address a manifest names.
 */

import { URL } from "node:url";

export const ALLOWED_UPDATE_HOSTS = Object.freeze([
  "github.com",
  "objects.githubusercontent.com",
]);

/**
 * Whether the app would ask `address` for anything. The plugin compares the
 * address's host name, without its port, with each name in the list, and
 * this is the same comparison.
 */
export function onAllowedUpdateHost(address) {
  try {
    return ALLOWED_UPDATE_HOSTS.includes(new URL(address).hostname);
  } catch {
    return false;
  }
}
