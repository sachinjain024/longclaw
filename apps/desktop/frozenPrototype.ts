import MagicString from "magic-string";
import type { Plugin } from "vite";

/**
 * xterm.js, made to load in a window whose `Object.prototype` is frozen
 * (LC-291a 7.2c).
 *
 * `tauri.conf.json` sets `freezePrototype`, so Tauri runs
 * `Object.freeze(Object.prototype)` before the page's first script. That makes
 * every property of `Object.prototype` read-only, and JavaScript's "override
 * mistake" then forbids _assigning_ a property of the same name to any plain
 * object that inherits it: `({}).toString = f` throws a TypeError in strict
 * code, and an ES module is strict code. `@xterm/xterm` and
 * `@xterm/addon-webgl` each compile a TypeScript namespace from VS Code's
 * `KeyCodeUtils` that does exactly that, `o.toString = s`, as the module is
 * evaluated. So the terminal chunk threw while it loaded, `React.lazy` rethrew
 * it, and with no error boundary the whole window went blank.
 *
 * The fix keeps the freeze and changes the library's code: each such
 * assignment becomes `Object.defineProperty`, which defines an own property
 * and is not an assignment, so the frozen prototype is never consulted. The
 * result is the same object the library meant to build.
 *
 * A rewrite that matches nothing is no fix, so after rewriting, any assignment
 * to a name `Object.prototype` holds that is still in an xterm module fails the
 * build, naming the file. A new xterm release that spells the namespace
 * differently is a red build here, not a blank window in the app.
 * `a11y:audit` freezes the prototype the way Tauri does, which is the check
 * that the whole app loads under it, not only xterm.
 */

/** The xterm packages the app imports (`src/TerminalView.tsx`). */
const XTERM_PACKAGES = [
  "@xterm/xterm",
  "@xterm/addon-fit",
  "@xterm/addon-search",
  "@xterm/addon-unicode11",
  "@xterm/addon-web-links",
  "@xterm/addon-webgl",
];

/** The modules rewritten: the xterm core and every add-on. */
const XTERM_MODULE = /[\\/]node_modules[\\/]@xterm[\\/][^?]*\.m?js(?:\?|$)/;

/** `Object.prototype`'s own names, other than the `__proto__` accessor. */
const PROTOTYPE_NAMES = Object.getOwnPropertyNames(Object.prototype).filter(
  (name) => name !== "__proto__",
);

const NAMES = PROTOTYPE_NAMES.join("|");

/**
 * `target.name = value;` where both sides are identifiers, as a compiled
 * namespace writes it. Only a statement-position assignment is rewritten,
 * since `Object.defineProperty` returns the object rather than the value.
 * Statement position is approximated by what comes before the target: the
 * module's start, `;`, `{` or `}`, and never whitespace, so
 * `return o.toString=s;` and `a = o.toString=s;` fall through to `LEFTOVER`
 * and fail the build (LC-291a 13.2). Two expression positions those
 * characters also precede are excluded the same way: a `for` header's
 * condition, `for(;o.toString=s;)`, and a template's interpolation,
 * `${o.toString=s}`. The `for` test refuses a target when the only `;`
 * since the nearest `for(` keyword is the one right before it, and a `for`
 * after `.`, `$` or a word character is a name, not the keyword, so
 * `Symbol.for(n);o.toString=s;` still rewrites. It also refuses real
 * statements that meet that rule: one after a one-line `for` body,
 * `for(x of a)g(x);o.toString=s;`, and a later one inside a `for…in` or
 * `for…of` block body, `for(k in o){g(k);o.toString=s;}`. A refusal is a red
 * build, never a changed value. xterm's two shapes follow a `}`.
 */
const ASSIGNMENT = new RegExp(
  `(?<=^|;|(?<!\\$)\\{|\\})(?<!(?<![\\w$.])for\\s*\\([^;]*;)([A-Za-z_$][\\w$]*)\\.(${NAMES})=([A-Za-z_$][\\w$]*)(?=[;}\\n])`,
  "g",
);

/** Any assignment to one of those names that the rewrite did not reach. */
const LEFTOVER = new RegExp(`\\.(?:${NAMES})\\s*=(?![=>])`);

/**
 * Rewrites one module's source in place, so each rewrite carries its own
 * place in the source map. Returns `null` when there was nothing to rewrite;
 * throws when an assignment is left that would throw under a frozen
 * `Object.prototype`.
 */
function rewrite(code: string, id: string): MagicString | null {
  const source = new MagicString(code);
  for (const match of code.matchAll(ASSIGNMENT)) {
    const [whole, target, name, value] = match;
    source.overwrite(
      match.index,
      match.index + whole.length,
      `Object.defineProperty(${target},"${name}",{value:${value},writable:true,enumerable:true,configurable:true})`,
    );
  }
  const rewritten = source.toString();
  const leftover = LEFTOVER.exec(rewritten);
  if (leftover) {
    const at = leftover.index;
    throw new Error(
      `${id}: \`${rewritten.slice(Math.max(0, at - 40), at + 40)}\` assigns a ` +
        "name Object.prototype holds, which throws under Tauri's " +
        "freezePrototype; extend frozenPrototype.ts to rewrite it (LC-291a 7.2c)",
    );
  }
  return source.hasChanged() ? source : null;
}

/**
 * Rewrites one module's source. Returns the new source, or `null` when there
 * was nothing to rewrite; throws when an assignment is left that would throw
 * under a frozen `Object.prototype`.
 */
export function rewriteFrozenPrototypeAssignments(
  code: string,
  id: string,
): string | null {
  return rewrite(code, id)?.toString() ?? null;
}

/**
 * The plugin's transform: the rewritten source and a map back to the
 * module's own. Each rewrite lengthens a line of a minified one-line module,
 * so a `null` map would shift every column after it, and a breakpoint or a
 * stack frame in xterm would point at the wrong code in `npm run dev`
 * (LC-291a 13.3). `boundary` maps each word rather than each character,
 * which is enough for a frame and keeps a large module's map small.
 */
export function transformFrozenPrototype(code: string, id: string) {
  const source = rewrite(code, id);
  return source === null
    ? null
    : {
        code: source.toString(),
        map: source.generateMap({ hires: "boundary", source: id }),
      };
}

export function frozenPrototype(): Plugin {
  return {
    name: "longclaw:frozen-prototype",
    enforce: "pre",
    // A dependency the dev server pre-bundles never reaches `transform`, so
    // xterm is left out of pre-bundling and is rewritten in `npm run dev` too.
    // Its modules import nothing, so there is nothing to pre-bundle.
    config: () => ({ optimizeDeps: { exclude: XTERM_PACKAGES } }),
    transform(code, id) {
      if (!XTERM_MODULE.test(id)) return null;
      return transformFrozenPrototype(code, id);
    },
  };
}
