# UI 4.0: moving the base layer into the design files

Status: **open**. The skin removal landed (`320bcd4`); moving the base rules out of
`index.html` has been attempted three times and reverted each time, because the board moved.
This note is what the next attempt needs, so nobody repeats the same three failures.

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

Attempt 3 is the important one: even keeping every rule that matched in the captured states,
the board still moves. So some rules match only in states that were never captured — a board
with a live game, a dialog open over it, hover states, the editor's palette.

## Next step

Extend the capture set before deleting anything: board with a game loaded and a piece
selected, editor with the palette open, dialog over each view, settings tabs, game tabs, and
hover states for `.sq`, `.btn`, `.navitem`, `.rok`. Re-run the matching pass against that
wider set, then build the keep-set from rule 1-4 above. Ship only when the 32-state pixel
sweep (six views plus editor and dialog, AR and EN, 1180 and 420, animations settled) is
byte-identical.
