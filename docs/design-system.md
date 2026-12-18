# ChessLens design system, 3.2

> **This document describes the 3.2 skin.** 4.0 replaced it with the design in `design/`, which is
> drawn in one dark theme only (`design/PROMPT.md`, item 2: "One theme only. Remove the light/dark
> toggle and all light-theme CSS"). The two-theme guidance below, including rule 8.4, applied to
> 3.2 and no longer describes the app.

One language, written down before any screen is built from it. Every value here is a token in
`app/index.html`; no screen invents its own number.

## 1. Depth model

The interface is a physical object lit from above and slightly in front. Four planes, and nothing
sits between them:

| plane | what lives there | how it is built |
| --- | --- | --- |
| 0 canvas | the page behind everything | flat colour plus one soft radial light at the top; never a gradient band |
| 1 panel | cards, the analysis panel, the match bar | raised slab: 1px rim light on the top edge, 1px contact shadow under the bottom edge, wide ambient shadow |
| 2 control | buttons, tabs, the transport rail, player plates | thin slab: shorter ambient shadow, stronger rim, sits 1px above its panel |
| 3 overlay | dropdown, promotion picker, tooltip, toast | floats above the plane: deepest shadow, no rim light, backdrop dimmed 24% |

Rules:
- A plane-2 object is never placed directly on the canvas. Controls sit on a panel.
- Shadows are never black at full strength; they are the canvas colour darkened, so a dark theme
  casts a dark shadow and a light theme casts a warm one.
- The board is not a panel. It is an object on the canvas with its own frame, and its shadow is
  contact-only, so it reads as a board on a table rather than a card on a page.

## 2. Elevation and surfaces, per theme

Tokens: `--z1 --z2 --z3 --z4`, `--bevel`, `--rim`, `--glass`.

| token | dark | light |
| --- | --- | --- |
| canvas | #0b0d10 | #e7e3d6 |
| panel | #171b21 → #12161b | #ffffff → #fbfaf4 |
| control | #212731 → #1a1f26 | #ffffff → #f3f0e6 |
| rim | #ffffff1f | #ffffff |
| bevel | inset 0 1px 0 rim | inset 0 1px 0 rim |
| z1 (contact) | 0 1px 2px #000000a6 | 0 1px 2px #2b2a2426 |
| z2 (panel) | 0 2px 6px #0000008c, 0 18px 38px -16px #000000d9 | 0 2px 6px #2b2a241f, 0 20px 40px -18px #2b2a2447 |
| z3 (float) | 0 12px 28px #000000b3, 0 40px 80px -30px #000000f2 | 0 10px 24px #2b2a2429, 0 40px 80px -34px #2b2a2459 |

## 3. Colour

Neutrals are the canvas family, warmed in light and cooled in dark. Accent comes from the mark:

`--acc-700 #3f6120` · `--acc-600 #5d8a2e` (the mark) · `--acc-500 #7fb13c` · `--acc-300 #a8d16a`

Judgement colours are the chess.com vocabulary already in the app (brilliant, great, best,
excellent, good, inaccuracy, mistake, blunder) and are the only saturated colours allowed in a
data view. Nothing else in the interface is tinted.

## 4. Type

Modular scale, ratio 1.22, anchored at 14px. Weights 500 / 600 / 700 only.

| token | size | use |
| --- | --- | --- |
| --fs-100 | 11px | coordinates, meta, tabular numbers |
| --fs-200 | 12.5px | secondary labels, chips |
| --fs-300 | 14px | body, controls |
| --fs-400 | 17px | player names, panel headings |
| --fs-500 | 21px | screen titles |
| --fs-600 | 26px | hero |
| --fs-700 | 34px | the one number a screen is about |

Numbers are always tabular (`font-variant-numeric: tabular-nums`). Display sizes carry
`letter-spacing:-.012em`; small sizes carry `+.006em`.

## 5. Spacing and radius

Spacing is a 4px rhythm: 4, 8, 12, 16, 20, 24, 32, 40, 56 (`--sp-1` … `--sp-9`). Component padding
uses one step, gaps between siblings use another, never a third.

Radius: 6 chips · 10 controls · 14 panels · 20 shell · pill for anything that reads as a state.

## 6. Motion

| token | value | use |
| --- | --- | --- |
| --dur-1 | 120ms | hover, press, colour |
| --dur-2 | 200ms | surface change, tab switch, dropdown |
| --dur-3 | 320ms | view entrance, board flip |
| --ease-1 | cubic-bezier(.2,.7,.3,1) | everything that settles |
| --ease-2 | cubic-bezier(.2,.9,.2,1) | entrances only |

Rules: a press moves 1px down and loses its rim; a hover lifts 1px and gains ambient light; nothing
scales. A view entrance is 6px of rise plus opacity, once, never on scroll. The board's own motion
(piece slide, landing) is the only long animation on the screen.

## 7. Board and pieces

- Board frame: 10px slab of the control surface, 14px radius, rim light on top, contact shadow below.
- Squares: untouched chess.com values (#EBECD0 / #739552) and the four alternates.
- Pieces: Staunty set, inset 4% in the square, one contact shadow (`0 1.2px 1.1px`, 38%) plus one
  ambient (`0 3px 3px`, 16%), so the piece sits on the square.
- Last move: soft glow, not a flat wash. Legal moves: 22% dot, 30% ring on capture.
- Coordinates: outside the board, --fs-100, 55% opacity, never inside a square.
- Arrows and marks: orange (#ffb43a) for user annotations, green for the engine's line, both at
  3px with a 2px head; the engine's arrow is dimmer than the user's.

## 8. What a screen must satisfy

1. Every surface belongs to a plane, and the plane explains its shadow.
2. Every size is on the type scale, every gap on the 4px rhythm.
3. One accent per screen. Judgement colours only in data.
4. Both themes are designed, not inverted: light is warm paper, dark is a lit room.
5. Arabic mirrors the layout but never mirrors the board, the coordinates, or the move list.
6. At 420x560 the same system holds with fewer columns, not smaller type.
