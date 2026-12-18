# UI rules for every makan-os app: motion and forms

Status: proposed 2026-12-15, for Joel's review. Applies to the command centre,
the ordering site, the member pages, the station app (kiosk, KDS, stock phone)
and the supplier portal. The look itself (kit J: liquid glass, brand red
#D7000F, Inter, Phosphor icons) is decided elsewhere; these rules say how
things move and how a form asks for what it needs.

Joel's ask (15 Dec, voice): a premium feel, motion like Emil Kowalski's work,
"when you close something it has a very smooth animation"; and command centre
forms that don't feel like "filling up a piece of paper where I have no idea
what I should be even doing at this box".

## Sources

- Emil Kowalski, review-animations standards:
  https://raw.githubusercontent.com/emilkowalski/skills/main/skills/review-animations/STANDARDS.md
- Emil Kowalski, skills repository (emil-design-eng and 18 others):
  https://github.com/emilkowalski/skills
- Emil Kowalski, "Great animations": https://emilkowal.ski/ui/great-animations
- GOV.UK Design System, validation pattern:
  https://design-system.service.gov.uk/patterns/validation/
- Google Research, "Simple is better: making your web forms easy to use pays
  off" (65-person eye-tracking study):
  https://research.google/blog/simple-is-better-making-your-web-forms-easy-to-use-pays-off/

Emil publishes no rules for forms, so the form half leans on GOV.UK and the
Google study. The Nielsen Norman Group's form article could not be read from
the build sandbox (its fetch was rate limited), so nothing here rests on it.

## Part 1: motion

### M1. Animate only what earns it

How often a person sees a motion decides whether it moves at all.

| Seen | Motion |
| --- | --- |
| 100+ times a day (kiosk taps, KDS bumps, typing, keyboard shortcuts) | none, or a press response only |
| tens of times a day (opening a sheet, saving a form, switching a tab) | short and plain |
| now and then (a first sign-in, the game's reveal, a reward) | room for delight |

Never animate an action started from the keyboard. A cook bumping 300 tickets
a shift must never wait on a motion.

### M2. Easing

| Moment | Curve | Token |
| --- | --- | --- |
| something enters or leaves | ease-out | `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)` |
| something already on screen moves | ease-in-out | `--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1)` |
| a drawer or sheet slides | drawer curve | `--ease-drawer: cubic-bezier(0.32, 0.72, 0, 1)` |
| hover or a colour change | `ease` | |
| a progress bar, a timer, a spinner | linear | |

Never ease-in for UI: it starts slow, exactly when the person is watching.
The kit's `fade-out` (120 ms ease-in) is the one place that breaks this; it
moves to ease-out at the same 120 ms.

### M3. Durations

| What | Time |
| --- | --- |
| button press | 100 to 160 ms |
| tooltip, small popover | 125 to 200 ms |
| dropdown, select | 150 to 250 ms |
| sheet, dialog, drawer | 200 to 500 ms (the kit uses 240 ms) |
| a section opening ("More options") | 200 ms |
| a toast | 400 ms in, `ease` |

Anything a person waits on stays under 300 ms. Closing is faster than
opening: the person has already decided.

### M4. Shape of a motion

- Nothing grows from nothing: never `scale(0)`. Start at 0.95 to 0.97 and
  opacity 0.
- A popover grows from the control that opened it (`transform-origin` at the
  trigger); a dialog grows from the centre.
- A pressed small control (a stepper, an icon button) scales to 0.94 for
  150 ms, ease-out. A full-size button does not scale: scaling shrinks its own
  tap area, so a tap let go near the edge of a wide button lands on whatever
  is behind it and is lost (the feedback toolkit test caught this on a 718 px
  Save). Its colour change is its press feedback.
- Move only `transform` and `opacity` (plus `clip-path` and a measured
  height for a section opening). Never animate `width`, `top` or `margin`.
- Use transitions, not keyframes, for anything a person can interrupt (a sheet
  dragged back up, a toggle flipped twice): a transition turns around from
  where it is.
- Springs only for things a finger throws (a sheet dismissed by a flick, the
  game's tongs): bounce 0.1 to 0.3, never on a settings form.
- A list that arrives may stagger, 30 to 80 ms per row, and never blocks a tap.

### M5. Reduced motion

When the device asks for reduced motion, keep opacity and colour changes and
drop movement and scale: fewer, gentler, not zero. A sheet fades in place
instead of sliding.

### M6. Hover

Hover effects that move or scale things sit behind
`@media (hover: hover) and (pointer: fine)`, so a kiosk touch never leaves an
element stuck in its hover state.

### M7. Per app

- Command centre: crisp and fast. Sheets, saves and sections open; numbers
  never count up.
- Kiosk: the press response and the cart's arrival; no decorative motion
  between a diner and paying.
- KDS: no motion on a ticket a cook acts on. A new ticket fades in, 200 ms.
- Ordering site and game: the one place for delight (the reveal), still under
  the rules above.

## Part 2: forms

### F1. Group a form into sections that answer one question each

A long form is a column of sections. Each section has a title, one sentence on
what it decides, and its fields. On a wide screen the title and sentence sit on
the left and the fields on the right, so a person can scan the left edge and
find "Photo" or "Options" without reading a field. On a phone the sentence sits
above its fields.

### F2. Every field says what it wants before it is filled

- The label sits above the field (Google study: labels above fields are read
  fastest).
- Under the label, a hint says the format or an example when the field could be
  misread: "Per 50 g, like 3.50".
- The field's type does part of the work: money has an `RM` prefix and takes
  `3.5` or `3.50`; a number has its unit beside it ("minutes", "g", "bowls")
  and steppers; a date opens a date picker; a choice of two to five is a set of
  buttons, more is a select.
- Optional fields say "(optional)". Required ones say nothing.
- The default is filled in where one is sensible, so most saves need no typing.

### F3. Check on save, show the error where the problem is

Following GOV.UK's pattern:

- Check when the person saves, not as they type or leave a field.
- Show each error next to its field, in words that say what to do: "Type a
  price above zero, like 3.50", not "Invalid value".
- Add a summary at the top whose lines link to each field and move the focus
  there. The summary takes the focus on every failed save, not only when the
  count changes.
- Word each error for its own box: a price says "above zero", an amount that may
  be zero says "or 0", a count says its range.
- Keep everything the person typed. Never clear a field because it was wrong.
- Ignore stray spaces and a leading "RM" in a money field.
- The cloud checks again; the page's check is a courtesy, never the guard.

### F4. Show less until it is needed

What most people never change (the Malay and Chinese names, a stepper's
rarely used "most of one option") sits behind "More options". It opens with
the 200 ms height motion of M3 and remembers its state for the visit.

### F5. One save, always reachable

A long settings form has one Save in a bar stuck to the foot of the screen. The
bar says "Unsaved changes" once something changed and slides up (200 ms,
ease-out) when it does. Leaving with unsaved changes asks first.

### F6. Show the result where it will be used

A picture field shows the picture as each screen will crop it (the kiosk tile,
the order page card) rather than one generic preview. A price field shows the
price as the customer will read it ("RM3.50/50g").

### F7. Words

- Labels are nouns in the business's words ("Spice level", not
  "optionGroupId").
- Buttons are verbs that say what happens: "Save menu item", not "Submit".
- An error never blames the person.

## How the kit carries these rules

Pages compose the kit (rule E07), so each rule lives in one kit part and every
page gets it:

| Rule | Kit part |
| --- | --- |
| M2, M3 | motion tokens in `kit.css` (`--ease-out`, `--ease-in-out`, `--ease-drawer`) and its enter and exit animations, every exit on the ease-out curve |
| M4 press | icon `Button` and `NumberField` steppers (scale 0.94, 150 ms); full-size buttons change colour only |
| M5 | one `prefers-reduced-motion` block in `kit.css` |
| F1 | `SettingsSection` |
| F2 | `MoneyField`, `NumberField` (unit and steppers), `TextField`, `CardChoice` |
| F3 | each field owns its error (`Problem`); `ProblemSummary` above the form lists them, links each line to its box (`anchor`) and takes focus on every failed save (`attempt`) |
| F4 | `Disclosure` with the height motion |
| F5 | `Form` with `bar` |
| F6 | `PhotoField` with crop previews |
