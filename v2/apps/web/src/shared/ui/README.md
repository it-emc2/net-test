# Shared UI kit — form fields that look the same on the iPad and on the PC

Owner, 2026-12-08: the fields of the Handlauf planner looked different on the iPad than on the PC.
The app is used on an iPad Pro 11" in Safari; the PC is only where it is built. Read this before
adding any field.

## Why a field differs

Safari on the iPad draws some controls itself and ignores most of our classes on them. Chrome on a
PC does not, and neither does Chrome's iPad emulation or the built-in browser at 834×1194 — so the
difference is invisible until a real iPad opens the page.

| Control | What Safari on the iPad does | Seen in |
|---|---|---|
| `<select>` | own shape, own arrows, own text size; height and border only partly ours | `features/steps/hl/ui.tsx` (was `Select`; now `SelectBox`, rule 3) |
| `<input type="number">` | no arrows; comma and point handled by the keyboard language, value can come back empty | `hl/plan/Sections.tsx` (length; now `DecimalField` + `hl/decimal.ts`) |
| `<input type="date/month/time">` | own width, does not shrink | fixed globally in `styles.css` |
| any field with text under 16 px | text is drawn smaller than on the PC and the page may zoom on focus | `hl/ui.tsx` (`0.95rem`) |
| `<input type="checkbox/radio">` | own box | — (we hide them: `TickRow`, `ChipGroup`) |

## Rules

1. **Take the field from this folder** (`Input`, `Stepper` — `size="compact"` for 40 px rows —, `ChipGroup`, `TickRow`, `ChoiceTiles`).
   No raw `<input>` or `<select>` with its own class string inside a feature. A step that needs a
   smaller size adds a size to the shared component, not a second component.
2. **A choice of up to about five values is chips or a segmented control**, never a `<select>`.
3. **A longer choice is our own list** (`ListSelect`, or `SelectField`), never a `<select>` (U-174).
4. **A number is a `Stepper`** (− value +). If it must be typed: `type="text"` with
   `inputMode="decimal"`, and the rules file parses comma and point. Not `type="number"`.
5. **Text in a field is at least 16 px** (`text-base`), also in compact rows.
6. **Done means seen on a real iPad.** 834×1194 in the built-in browser checks the layout only. If
   no iPad was at hand, say so in the PR ("not tried on an iPad") instead of calling it checked.

## Own controls instead of system controls (U-174, 2026-12-11)

The field screens and the signing page use none of Safari's own controls; `test/no-system-controls.test.ts`
fails on `type="date|month|time|datetime-local"`, `<select`, `window.confirm` / `alert(` / `prompt(`
outside `features/admin` (the admin pages are used at a desk and keep the browser's controls).

| Need | Take | Stored |
|---|---|---|
| a date | `DateField` (`kind="birth"` / `"offer"`, `calendar` for „Heute“ + month grid); rules `date-rules.ts` | `JJJJ-MM-TT` |
| month + year | `MonthField` (month tiles + year) | `JJJJ-MM` |
| one of several | `SelectField` (chips up to six short answers, else `ListSelect`); `ListSelect` alone for a row | the option's value |
| a yes/no question | `ConfirmDialog` | — |
| a typed number | `NumberInput` / `NumberField` (`decimals`, `negative`); rules `number-rules.ts` | with a point |

`Input` sets the iPad keyboard's helpers per kind of field (`input-hints.ts`); `styles.css` keeps
fields at ≥ 16 px and switches off double-tap zoom, the long-press callout on buttons and
pull-to-refresh.

## Not following these rules yet

- `type="number"` for whole numbers (quantities, cm): 18 places in `features/steps` — the numeric
  keypad comes up (`inputMode="numeric"`), spinners are hidden by `styles.css`; move to
  `NumberInput` when the file is touched (`grep -rn 'type="number"' src`)
