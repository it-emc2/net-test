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
3. **A longer choice may be a `<select>`**, but only with `appearance-none`, our own arrow icon,
   explicit height, border, padding and 16 px text — so Safari has nothing left to draw itself.
4. **A number is a `Stepper`** (− value +). If it must be typed: `type="text"` with
   `inputMode="decimal"`, and the rules file parses comma and point. Not `type="number"`.
5. **Text in a field is at least 16 px** (`text-base`), also in compact rows.
6. **Done means seen on a real iPad.** 834×1194 in the built-in browser checks the layout only. If
   no iPad was at hand, say so in the PR ("not tried on an iPad") instead of calling it checked.

## Not following these rules yet

Found 2026-12-08, to be brought in line when the file is touched:

- native `<select>`: `features/steps/versand/Anpassungen.tsx`,
  `features/steps/wandverkleidung/Wandverkleidung.tsx`, `shared/ui/index.tsx`,
  `features/admin/AdminLayout.tsx`, `features/admin/parts.tsx` (admin is used on a PC)
- `type="number"`: 32 places in `features/` (none left in `steps/hl/`) (`grep -rn 'type="number"' src`)
