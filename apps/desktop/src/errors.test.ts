/**
 * A package's error, read in LongClaw's codes (LC-319p 1.4c).
 *
 * The updater plugin's commands answer the webview as the package wrote
 * them, so the table `core/error.rs` holds is held here as well. The fixture
 * pins the two together: Rust's half is
 * `a_packages_codes_join_longclaws_as_the_ipc_contract_pins`.
 */

import ipcContractJson from "../src-tauri/tests/fixtures/ipc-contract.json";
import { describe, expect, it } from "vitest";
import {
  PACKAGE_ERROR_CODES,
  isAppError,
  normalizeError,
  readAppError,
} from "./errors";

describe("a package's error", () => {
  it("joins LongClaw's codes by the table Rust holds", () => {
    expect(PACKAGE_ERROR_CODES).toEqual(ipcContractJson.packageErrorCodes);
  });

  it("is never reported as internal, and keeps its sentence and its context", () => {
    for (const code of Object.keys(ipcContractJson.packageErrorCodes)) {
      const thrown = {
        code,
        message: "This copy of LongClaw cannot update itself.",
        recoverable: false,
        context: { operation: "download", reason: "install" },
      };

      const read = normalizeError(thrown);

      expect(read.code).toBe(
        ipcContractJson.packageErrorCodes[
          code as keyof typeof ipcContractJson.packageErrorCodes
        ],
      );
      expect(read.code).not.toBe("internal");
      expect(read.message).toBe(thrown.message);
      expect(read.recoverable).toBe(false);
      expect(read.context).toEqual(thrown.context);
      expect(isAppError(read)).toBe(true);
    }
  });

  it("is LongClaw's own error untouched when it already is one", () => {
    const own = {
      code: "ticket_not_found",
      message: "Gone.",
      recoverable: true,
    };

    expect(readAppError(own)).toBe(own);
  });

  it("is nothing when the code is nobody's, or the shape is not the tagged one", () => {
    expect(
      readAppError({ code: "teapot", message: "No.", recoverable: true }),
    ).toBeUndefined();
    expect(readAppError({ code: "unsupported" })).toBeUndefined();
    expect(readAppError(new Error("unsupported"))).toBeUndefined();
    expect(readAppError(undefined)).toBeUndefined();
    // A name every object has is not a code a package has.
    expect(
      readAppError({ code: "toString", message: "No.", recoverable: true }),
    ).toBeUndefined();
    expect(normalizeError(new Error("broke")).code).toBe("internal");
  });
});
