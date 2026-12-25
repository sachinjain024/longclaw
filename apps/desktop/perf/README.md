# The 5,000-ticket surface trace

`npm run perf:board` builds the app's own bundle as a plain web page, serves it,
and drives it in WebKit while measuring input → paint. It exists because the
Step 4 budget for _large-board keyboard/input → paint_ was the one line in the
spike's budget table with no number against it.

`npm run perf:list` is the same run against the issue list (V0-14). The scenarios
are written once and parameterised by selector, so the two numbers are comparable:
nothing but the surface changes between them. The list is the harder case — every
ticket in the project on one axis, rather than spread over six independent column
scrollers — so it is the one to run when the render path changes.

`npm run probe:header` is the one harness here that measures no time at all. It
drives a real write in WebKit and reads the content header's geometry back at
every width the window can be, because LC-149 — the control row breaking inside
itself while a write was in flight, stranding the ordering control — is a defect
about boxes that jsdom cannot lay out and a screenshot at one width cannot catch.
Run it when you touch the header, the disk-state indicator, or anything about how
those controls are sized. `--self-test` puts the pre-fix header back and expects
the run to go red.

`npm run probe:drag` is the other one that measures nothing, and it asks the
question every jsdom drag test is structurally unable to answer: not "did the
page accept the drop" but "did the ticket end up where it was let go". It drives
real mouse input in WebKit with the write commands served (`?rw=1`) and reads the
order back, one run per row of LC-174's checklist — between columns and between
groups on both surfaces, and a place inside one in Manual — plus the two Priority
controls that must be _refused_, because a probe that only checked what should
work would pass against a build that accepted everything. It found two defects
nothing else could see: LC-60's window flag (no `dragover` at all) and LC-174's
rank allocation (every event correct, the drop line in the right gap, and the row
still where it started). A fifth case is the ticket panel's checklist (LC-185) —
the third list here a pointer can rearrange, and the only one whose order is the
order of the lines in the file rather than a rank. A sixth scrolls the board
sideways and drops into the far-right column, which at six columns starts past
the right edge of a 1440px window: aiming at it unscrolled put the mouse-up
outside the window and read the missing `drop` as the app refusing one, which is
LC-190. A row this cannot reach is a row it must not report on, so eligibility
now bounds the pane a group scrolls sideways in as well as the scroller its rows
scroll in.
`--from=` and `--gap=` aim the two "place" cases, which
matters because that failure was directional. `--self-test` swallows `dragstart`
the way the window's own handler did and expects the run to go red.

`npm run perf:startup` is the third harness here and the odd one out: it drives
the **packaged app**, not a web page, because the Step 4 startup budget is on the
release bundle. It reads the app's own `startup_to_rendered_ms` diagnostic rather
than timing anything itself. Run `npm run build:app` first, or it will tell you
to. The warm budget is a p95, as every budget in the spike report is, so it
launches 21 times — the first, then 20 warm — and refuses a run with fewer
rather than judge it on its slowest launch (LC-298t 2.1).

```sh
npx playwright@1.62.1 install webkit   # once per machine
npm run perf:board                     # the shipped board
npm run perf:list                      # the shipped issue list
npm run perf:startup                   # process start → first painted board
npm run perf:startup -- --launches=41  # more samples (at least 21: p95 needs 20 warm)
npm run perf:startup -- --project=/a/real/project
sudo purge && npm run perf:startup -- --cold   # the cold budget, one sample only
npm run perf:board -- --nav=Tab        # the pre-roving-focus baseline
npm run perf:board -- --order=manual   # the Manual comparator (ADR 0003)
npm run perf:board -- --filter="storage"  # a different query in the filter trace
npm run probe:header                   # the content header, mid-write, 1440→760
npm run probe:header -- --self-test    # the pre-LC-149 header, expecting red
node perf/header-probe.mjs --widths=1300  # one width, after a build
npm run probe:drag                     # every drag LC-174's checklist names
npm run probe:drag -- --self-test      # LC-60's swallowed dragstart, expecting red
node perf/drag-probe.mjs --case=list-place-manual --from=1 --gap=5
```

`--order=manual` clicks the real ordering control before measuring. Manual is the
heavier comparator — the fixture writes no ranks, so every comparison falls
through to priority — and it is the one to run after touching the sort. Run these
two from `apps/desktop`: at the repository root, `npm run perf:board -- --x` hands
the flag to npm rather than to the harness.

It prints a `PERF-UI` line next to the Rust harness's `PERF` line, a p50/p95/max
table for the four interactions, and the same numbers as JSON.

The filter scenario (V0-15) types a query in one character at a time and deletes
it again, once per keystroke. The default query is the worst shape the fixture
allows: every ticket is titled `Searchable storage ticket N`, so the leading
characters match all 5,000 rows — a full pass that removes nothing — and only the
last few narrow it to one. Deleting is the heavier half, because it puts every row
back. Watch the floor column here rather than the absolute number: if filtering
ever starts scaling with the project, this is the row that shows it.

The external-write scenario writes to a different ticket per surface, named in
`SURFACES`: it has to land on a row the surface is already drawing, or the number
would describe a write the window was free not to paint. The probe assertion is
what catches getting that wrong — it did, for the list, before the target moved.

It also runs every scenario against a small board first — `--floor=600`, 0 to skip
— and reports that beside the full one, because the budget's p50 line cannot be
read literally. One frame at 60 Hz is 16.7 ms, so no input → paint measurement can
come in under 16 ms however little work the board does. The question that can be
answered is whether 5,000 tickets cost anything a small board does not, so the run
fails when a p95 exceeds 50 ms, or when a median runs more than 4 ms behind the
same interaction on the small board.

## What is real and what is stubbed

Everything above the IPC boundary is the shipping code: `src/main.tsx`'s mount,
the real `App` with its store subscriptions, the real `Board` or `IssueList`
(reached by clicking the real view toggle), the real stylesheet. Only the three
Tauri modules are swapped, in `perf/vite.config.ts`:

| Module                      | Stub              | Serves                               |
| --------------------------- | ----------------- | ------------------------------------ |
| `@tauri-apps/api/core`      | `stubs/core.ts`   | 5,000 rows, and records the probe    |
| `@tauri-apps/api/event`     | `stubs/event.ts`  | one project-event listener           |
| `@tauri-apps/plugin-dialog` | `stubs/dialog.ts` | nothing; the harness picks no folder |

`stubs/core.ts` throws on any command it was not asked for, so a measurement
cannot quietly run through an invented command. The rows come from
`perf/fixture.ts`, which generates the same ticket shape
`src-tauri/tests/performance.rs` writes to disk, so the render numbers and the
storage numbers describe the same 5,000-ticket project.

The build is a production build. A development build double-renders under
`StrictMode` and would measure work the product never does.

Two things `edit_ticket` writes are remembered rather than answered from the
fixture: the order a checklist move settled on, and the items an append added. A
stub
that bumped the card's count and left the served list alone would let a probe
type an item and never see the row it made, which is the difference between
watching a write and watching an optimistic update decay (LC-193).

## How a sample is timed

Wholly inside the page:

- **starts** at the `timeStamp` WebKit put on the trusted input event — the
  moment the input existed, not the moment the driver got around to it;
- **ends** in a `setTimeout(0)` scheduled from inside a `requestAnimationFrame`
  callback. rAF runs _before_ the paint, so the timer is the first thing that can
  observe the pixels.

That is the animation-frame boundary the app's own `reportVisibleUi` probe
(`lib.rs:213`, `api.ts:153`) reports on, which is why the harness reuses the
probe rather than inventing a second definition of "painted": the external-write
scenario fails unless the probe fires and names the row that was just written.

The filter scenario fails unless the field comes back empty and the rows return,
which is what caught a real defect: both surfaces re-focus their roving row when
it changes, and a query changes it, so typing pulled focus off the header field
and onto a card. WebKit then read the next backspace as "go back".

The keyboard scenario fails unless focus actually moves to a different card, so
a key that has become a no-op reads as a broken run rather than as a fast one.

## The terminal page

`perf/terminal.html` is a second page in the same build: one `TerminalView`
(LC-291a) over a stub session, because nothing in `App` opens a terminal until
⌘T lands. Its snapshot is a test card, one row per ANSI colour, and
`npm run matrix` reads each colour back off the **pixels** xterm.js drew, after
stamping the axis on `<html>` the way `App` does, and compares them with the
palette's hex in the token file. The palette is one fixed dark theme, so the
answer is the same on every axis: a palette that moved with the switch, a token
xterm could not parse, or a renderer that fell back from WebGL all fail the run.

`?icons` draws the prompt icons instead (LC-309v, `perf/promptIcons.ts`). The
matrix opens it with the icon font loaded, blocked and late: every symbol must
draw, and with the font blocked most must be found missing.

## The server every harness shares

`perf/preview-server.mjs` is where all seven of them get one, and none of them
knows a port. Each run asks the kernel for a free one, so two worktrees can take
traces at the same time, and none of them waits on a fixed
`http://localhost:4173` — which is what let a `vite preview` left running in
another checkout answer the readiness probe and hand a harness a build it never
loaded. `matrix` and `a11y:audit` are release gates, so that was a gate that
could report green against the wrong code (LC-157).

The control that makes it hold: nothing is probed until the server this run
started has itself printed the URL it is serving, and that port is checked
against the one it was told to take. So a run either drives its own build, or
fails saying what the server said — it cannot quietly drive somebody else's.

## The dependency

`playwright-core`, pinned to `1.62.1`, is the only thing this adds.

- **A real engine is not optional.** jsdom neither lays out nor paints, so it
  cannot produce an input → paint number at all. The budget is stated against
  WebKit because the shipped webview is WKWebView.
- **`playwright-core`, not `playwright`.** The `playwright` package downloads
  every browser on install, so `npm ci` in CI would pull about 300 MB it never
  uses. `playwright-core` is 13 MB and downloads nothing; the WebKit build is
  installed on demand by whoever takes a trace, and `perf:board` is not part of
  `npm run verify`.
- **Not `safaridriver`.** It needs a one-time `safaridriver --enable` with admin
  rights and drives a visible Safari window, so it cannot run unattended.
- **Not hand-rolled.** Dispatching trusted input needs a browser automation
  protocol. Speaking WebKit's inspector protocol directly is more code than a
  pinned client and breaks on engine updates without telling you.

`npm run probe:update` is the one harness here that touches no webview. It puts
the bundle replacement (LC-267r) to a real built `LongClaw.app` in four cases —
a refused swap, a good one, the release archive, a FAT32 volume — and calls a
bundle intact only if it is the expected version, passes `codesign --verify
--deep --strict`, runs its own `longclaw --help`, and has nothing but the
`._` files a FAT volume keeps beside it. The cases are an ignored integration
test, `src-tauri/tests/update_probe.rs`, behind the `update-probe` feature; this
directory holds only the wrapper that finds the bundle and the archive. A case
whose bundle is not intact _before_ the update is skipped, and a skip fails the
run without `--allow-skip`. `--self-test` drives the plugin's own order through
the same failure and passes only if the probe sees the app lost.

`npm run probe:terminal` touches no webview either. It drives the terminal host
(LC-291a) over its socket: a shell running a counter is handed from one host
build to another (`--old`, `--new`, both this checkout's by default), and the
run passes only if the shell kept its pid, the old host exited cleanly, the new
one serves the socket, and the counter carried on with no tick lost or repeated
between the snapshot and the stream. A second case loads the host as the
LaunchAgent the app will, in your own `gui` domain under a label of the probe's
own, and passes only if launchd restarts a host killed with `SIGKILL`, leaves
down one that exited 0 after a handover, and the handed-over shell survives;
it boots the job out when it is done. The cases are ignored tests in
`src-tauri/terminal-host/tests/terminal_probe.rs`. `--self-test` has the old
host close each PTY before sending it, and passes only if the probe sees the
shell lost.

Its restart case (LC-291a 4.3) is the app quitting and opening again: every
connection the app had goes at once while a shell runs a counter, and a new
one reattaches 1.5 s later. It passes only if the shell kept its pid, the
counter kept going while nothing was attached, the stream carries on from the
snapshot's last tick, and the screen matches — replayed into a screen model,
the snapshot holds exactly the lines the app's pane held when it quit,
scrollback included, then the ticks it missed. `--self-test` runs it twice:
with a host that closes a terminal's PTY when the connection attached to it
goes, where the case must see the shell lost, and with a host whose reattach
snapshot leaves the scrollback out, where the shell survives and the
screen-match row alone must go red.

`npm run perf:terminal` (LC-291a 4.3) is the spec's throughput-and-reattach
gate, plus the typing latency of a pane whose session sends input one command
at a time (PR #125). It runs in two halves. The host half,
`src-tauri/tests/terminal_performance.rs`, drives a release host process
through the app's own `HostClient` and makes every frame the message the pane's
Channel carries: 20 terminals filled past the 10,000-line scrollback are left by
one client and attached at once by the next to measure host capacity; keys are typed at a bash prompt one at a time and in a 100 keys/s
burst sent one command at a time; and 400,000 lines of output (about 27 MB)
are timed to the Channel. The webview half, `terminal-trace.tsx`, mounts 20 real
`TerminalView`s over the real `terminalSession` (one shown, the rest
`hidden`, as in `App`) with only the IPC stubbed. Each pane is handed the
snapshot the host half took, as Channel JSON, with a device-attributes query
at its end, so xterm's answer through the pane's input says the snapshot is
drawn without instrumenting the product. The stub answers each attach
independently and fails the run if a hidden pane attaches before the shown
pane answers that query. Keys are typed with real key events
through the session's queue, the stub answering after the host half's own
input round trip and echoing after its echo, and output messages of the host
half's average size are timed through the shown pane.

Both halves also type beside output (LC-309v 12): the host half while a program
writes about 1 MB/s to the same terminal and while another terminal writes as
fast as it can, the webview half with 1 MB/s going to the shown pane and to
another, and one key behind a 1 MB paste, which must be sent after it. The
webview half types on a page of 16 panes, not 20: WebKit keeps 16 WebGL
contexts and drops the oldest, and a pane that lost its own redraws every row
as it scrolls, even hidden, which holds the whole page up (LC-327h). The run fails if a
pane on that page lost WebGL, and `--typing-panes=20` shows it. An echo is timed to
where xterm has parsed it as well as to the frame that draws it, because the
first does not depend on the frame rate.

The spec names this gate and no numbers, so its budgets were decided with it,
each from an existing one:

| Measurement                           | Budget        | From                                             |
| ------------------------------------- | ------------- | ------------------------------------------------ |
| Host: all 20 snapshots at the Channel | ≤ 750 ms      | the warm-start budget                            |
| Host: keystroke → echo, both ways     | ≤ 16.7 ms p95 | one 60 Hz frame, leaving the rest to the webview |
| Host and webview: throughput          | ≥ 10 MB/s     | a 10 MB build log through in a second            |
| Webview: the shown pane painted       | ≤ 750 ms      | the warm-start budget                            |
| Webview: all 20 panes drawn           | ≤ 2,500 ms    | the large-project load budget                    |
| Webview: keydown → echo painted       | ≤ 50 ms p95   | the input → paint budget                         |
| Webview: keydown → echo parsed        | ≤ 33 ms p95   | the same, less one 60 Hz frame                   |
| Webview: keydown → its command sent   | ≤ 16.7 ms p95 | one frame; the run says if keys queue            |

The host half also reports how long a burst key waited behind the one before
it, and holds it to no budget: the queue that makes keys wait is the
webview's (`terminalSession.ts`), so the batch-input decision is the last row
above, the one measured where the queue lives.

The one hop neither half holds is the WKWebView IPC transport, which only a
real Tauri window can time. One was built for LC-309v 12 and thrown away: on an
M1 Pro at 60 Hz, a key took 1 to 3 ms (p95 up to 6) to reach its command, and
its echo under 1 ms to come back. Output sent as it came, as arrays of numbers,
took about 4 s to draw 30 MB, 3 s of it crossing in about 48,000 messages;
joined and sent as bytes (`join.rs`), 1.2 s. In Low Power Mode raw bytes alone
changed nothing, and joined arrays held keys up for a second. `--round-trip=<ms>` adds a figure for it to the stub's
round trip; keys queue behind each other only once a round trip outlasts the
gap between them, and `--round-trip=15` is the run going red to show the wait
row can. `--panes=1` draws the shown pane's snapshot alone. Like `perf:board`,
it reports the animation-frame cadence and calls a run that is not at 60 Hz
not comparable.
