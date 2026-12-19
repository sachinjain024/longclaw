---
format: longclaw.ticket/v1
id: ca70d4dc-d360-49b5-a144-c74c4b687311
key: LC-302k
title: "Board: delete the old card shape the terminals flag left behind"
status: todo
priority: p3
labels:
  - frontend
  - ready-for-agent
created_at: 2026-12-19T21:50:20.974Z
updated_at: 2026-12-19T21:50:20.974Z
---

Follow-up to LC-291a 8.3, which deleted the terminals flag. The board card's rebuilt rows (3.7: a status row and a labels row) were drawn only with the flag on, and the old card, with its properties row (`card-second`) and its one footer, only with it off. With the flag gone, `CARD_ROWS` is a plain `true` (`boardGeometry.ts`) and nothing renders the old card any more. Its code is still there:

- `boardCard.ts`: the `rows` parameter, the `second` field and the old-card branch of `presentCard`;
- `Board.tsx`: `CardFooter`, the `has-properties` class and the `row.rows` switch;
- `boardGeometry.ts`: `CARD_ROWS`, the `rows` parameters of `isTallCard` and `cardStrides`, and `CARD_HEIGHT_PROPERTIES` and `ACKNOWLEDGED_CARD_HEIGHT_PROPERTIES` with their strides;
- `styles.css`: `.card-second` and `.ticket-row.has-properties`;
- the tokens `--lc-size-board-card-properties` and its acknowledged twin, in `design-tokens.json` and `.css`;
- `scripts/card-height-guard.mjs`'s properties-row invariants;
- `boardGeometry.test.ts`'s two cases that pass `rows: false` by hand.

Delete them together, keep `card-height-guard` counting the heights that remain, and run `npm run matrix` and `perf:board` before and after.

## Activity

<!-- longclaw:event
id: evt_23575fae
kind: create
occurred_at: 2026-12-19T21:50:20.974Z
actor:
  type: agent
  id: claude-code
  name: Claude Code
-->
### Claude Code created this ticket
<!-- /longclaw:event -->
