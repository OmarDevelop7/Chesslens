# UI 4.0: moving the base layer into the design files

Status: **the move is done, the deletion is open.** `index.html` no longer carries a style
block: block 0 and the 43-rule remnant now live in `app/css/base.css`, loaded before the design
files, and the 32-state sweep is byte-identical. What is still open is deleting the rules inside
it that do nothing: that needs capture states this app never renders in a sweep, and three
attempts at it moved the board.

The reason all of this exists is the one he gave: everything went into `index.html`. One file
held the markup, the stylesheets, the fonts, the engine and the logic, so nothing could be
removed without measuring the whole page, and the measuring was always one state short.

## What was measured

- The legacy styling was 1,233 rules in three sheets: block 0 inline (693), `apple4` inline
  (287), and the `fgcss` sheet injected by `clui.js` (253).
- 1,180 of them match no element in any captured state.
- 262 match something. Of those, **83 change a computed property when removed on their own**.
- With the `fgcss` injection gone first, `apple4`'s real set is 29 rules; block 0's is **78**.
  Those two numbers are the ones to trust: each sheet had been masking the other.

## The rule for a correct keep-set

Keep a rule if **any** of these holds:

1. It matches at least one element in any captured state.
2. Its selector carries a dynamic pseudo-class (`:hover`, `:focus`, `:active`, `:checked`,
   `:disabled`, `:focus-visible`, `:empty`, `:target`, `:placeholder-shown`).
3. **Its selector contains `::before`, `::after`, `::placeholder` or `::-webkit-*`.**
4. It is `@font-face` or `@keyframes`.

Never delete a rule because an ablation says it changes nothing. The ablation compares a
fixed list of properties on **elements**, so it cannot see:

- anything a pseudo-element draws — the board's own overlays are `.sq.h::before`,
  `.sq.s::before`, `.sq.an::before`, `.sq.t::after`, `.sq.tc::after`;
- properties outside that list, such as `container-type`, `aspect-ratio`, `inset-inline`.

25 of the 26 pseudo-element rules in block 0 were dropped by a keep-set built from the
ablation alone, and the board lost 244,000 pixels.

## What was tried

| Attempt | Keep-set | Result |
| --- | --- | --- |
| 1 | rules matching by selector text | every screen shifted at the header; 700 rules dropped |
| 2 | the 78 effective + hover + fonts | board and editor lost 244,000 px |
| 3 | everything that ever matched, plus pseudo and fonts (545 dropped) | board, editor and game still moved ~41,000 px |
| 4 | every rule whose classes appear in the app's own source, plus pseudo, hover, tag selectors and fonts | **0 of 32 states differ**; it keeps 771 rules, so it is a move, not a deletion |

Attempt 3 is the important one: even keeping every rule that matched in the captured states,
the board still moves. So some rules match only in states that were never captured — a board
with a live game, a dialog open over it, hover states, the editor's palette.

## Where attempt 4 landed

**Keeping a rule because the code can produce its class is stronger than enumerating states.**
That sentence is the conclusion of the whole exercise. Keeping a rule when any class in its
selector appears anywhere in `app.js`, `clui.js` or the markup — not just in the captured
states — is enough to move the whole base layer into a file with zero pixels moving. It keeps 771 rules and drops none, so it proves the container, not the
deletion. The first prune used the five-part rule (matched, pseudo, tag selector, class in the source,
or a property outside the measured list) and dropped 23 rules: `.pbr`, `.grid2`, `.home2`,
`.impcard`, `.res2`, `.cn`, `.ml`, `.pcrow`, `.rcw`, `.grp2>h3` and their siblings. 0 of 32
states moved. What is left is the class of rules whose classes the code can create but the
sweep never renders, which is exactly the state coverage below.

## Next step

Extend the capture set before deleting anything: board with a game loaded and a piece
selected, editor with the palette open, dialog over each view, settings tabs, game tabs, and
hover states for `.sq`, `.btn`, `.navitem`, `.rok`. Re-run the matching pass against that
wider set, then build the keep-set from rule 1-4 above. Ship only when the 32-state pixel
sweep (six views plus editor and dialog, AR and EN, 1180 and 420, animations settled) is
byte-identical.

## Known deliberate elements (do not "fix")

The signature block in `app/index.html` is `<div id="sign">` with a pixel knight, the credit
"BY OMAR & CLAUDE", and an empty `<em></em>`. That `em` is a blinking terminal cursor: 3x9 px,
painted `rgb(127,177,60)`, `animation: blink 1s steps(2) infinite`, no text and no children, and it
sits 3 px after the credit. Because it blinks, a screenshot catches it either visible or invisible;
its opacity sampled every 130 ms reads 0.5, 0, 0.5, 0.5, 1, 1, and so on. It is not a clipped
element and not a stray text node. It has been in the app since the first upload (commit 429f93f)
and came through the base-layer move untouched. Leave it.
