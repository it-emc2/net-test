# Work order 2026-12-11 — automated work (owner go 2026-12-11)

Status: **started 2026-12-11.** The owner accepted the proposed default of every question in section 3 (Q1–Q12). Points 1, 5, 2, 3 run before the switch (planned Tue 12.01.2027); point 4 (offline) after it, in stages. UX numbers: point 1 = U-173, point 5 = U-174, point 3 = U-175, point 2 = U-176; point 4 gets ADR 048.

Owner additions 2026-12-11: the „Quelle“ (point 2) sits beside „Anrede“ in Kundendaten, properly aligned and sized. The iPads open the app from a home-screen icon made from a Safari bookmark (relevant for point 4: check whether that icon opens the app as its own window or as a Safari tab — only the first keeps stored data beyond seven days).

## 1. How the automated work runs

| Topic | Rule |
|---|---|
| Without asking | Branch from the latest `origin/rewrite/v2`, build, test, open a PR against `rewrite/v2`, write docs (UX-CHANGES from U-173, ADRs from 048) |
| Merge | Into `rewrite/v2` when CI is fully green, without asking each time (Q9, owner 2026-12-11) |
| Never without a new go | Deploy (test app or production), anything on `main`, production settings or secrets, database migrations on live data, deleting anything in Bitrix or the database |
| Real Bitrix | Read only what the feature needs on test deals; no writes outside tests against stand-ins |
| Stop and report | A decision with money or personnel consequences, a customer-facing text that is not specified here, a finding that changes the plan, two failed attempts at the same problem |
| Reporting | Bitrix note (group chat + notification) when a point is finished, blocked, or needs a decision; one summary per point with what was verified and what was not |
| Quality | Small readable React modules, compact UI for the iPad Pro 11" portrait, rules in pure functions with tests, one test file at a time locally, CI before any merge |

Order: 1 → 5 → 2 → 3 → 4. Points 1–3 are small and independent (one PR each). Point 5 (added 2026-12-11, marked by the owner as really important) is medium and comes second. Point 4 is large and gets its own decision record and several PRs.

## 2. The points (five on 2026-12-11, point 6 added the same day)

### Point 1 — Hauptmenü: open the offer directly, no variant dialog

Today (U-073, U-086): a deal that already has an offer shows the dialog „Varianten und Angebote“ first (`v2/apps/web/src/features/home/overview-rules.ts`, `open.ts`, `SecondOffer.tsx`). The field worker at the customer has to tap through it, even when the offer was only opened once before to check something.

Wanted:

| Situation | Behaviour |
|---|---|
| Appointment or deal number tapped, deal has an offer of the tapped type | Opens directly. No dialog. Variants are reachable in the offer header as today |
| Deal has an offer of type A, user taps type B; nothing of type A was sent under this deal number | A new offer of type B starts on the same deal, directly, no dialog |
| Deal has an offer of type A that was generated and sent under this deal number, user taps type B | A new offer with a new deal number (today's „Weiteres Angebot“ flow) |
| Deal has no offer yet | New offer, as today |

Done when: the dialog no longer appears from the Hauptmenü in any of these cases; tests cover each row; the variant list in the header still shows every variant.

### Point 2 — Show the Bitrix „Quelle“

Wanted: where the customer's data came from, visible in Kundendaten and in „Heutige Termine“, so the field worker can answer the customer's question.

Proposed: read the deal's source (`SOURCE_ID`, label from the Bitrix source list, plus the free text `SOURCE_DESCRIPTION` when filled). Read-only, never written back. Shown as one compact line („Quelle: …“); nothing shown when Bitrix has none.

Done when: both places show the label of a test deal's source; a deal without a source shows nothing; a Bitrix failure does not block opening the offer.

### Point 3 — „Ablauf des Badumbaus“ PDF with every Badumbau offer

File: `Ablauf Badumbau - 2026-3.pdf` (one page). Wanted: attached to every Badumbau offer, removable.

Proposed: in the Versand step the PDF is in the attachment list of the mail by default for offer type BU; it can be removed there like any other attachment, and the removal is remembered for that offer. The file lives in the app's assets under a fixed name; a new edition replaces the file.

Done when: a BU mail carries the PDF by default; removed → not sent; other offer types never carry it; the send record lists it among the files.

### Point 4 — Full offline saving with sync in React

Today: React saves to the server and needs a connection. The old screens have local-first saving (ADR 025, U-016): device first, server after, conflict handling under „Versionen“. React has one draft per deal variant, which makes this simpler than before.

Proposed stages, each its own PR:

| Stage | Content |
|---|---|
| A | Device copy: every change of the open offer is written to the device within a moment; after a reload or a discarded page the offer comes back, also without connection |
| B | Sync: changes made offline are transferred when the connection returns (on reconnect, on return to the app, on a timer); header shows „Auf Gerät gespeichert“ / „Übertragen“ |
| C | Conflict: a draft changed elsewhere is never overwritten silently; the user chooses under „Versionen“ |
| D | Start offline: the app itself and the day's appointments open without connection (needs a service worker and a daily preload) |
| E | Prices offline: product list and price rules on the device, so totals are shown offline; marked as preliminary until the server confirms |

Sending, signing links, PDF and Bitrix always need the server; offline these buttons say so and nothing is queued for sending.

Done when (stages A–C): an offer edited in airplane mode survives closing Safari and reaches the server after reconnect, proven by an automated browser test; no silent overwrite in the conflict test.

### Point 5 — No Apple pickers: our own date entry and our own controls (added 2026-12-11)

The field workers are annoyed by the iPad's scrolling date wheel. Wanted: an intelligent date entry of our own on every input, and every other place where iPadOS puts its own control over the app replaced by ours. The signing form is the model: it has no such input, the date is typed.

Found in the React app (2026-12-11, `v2/apps/web/src`):

| Apple control | Where | Count |
|---|---|---|
| Date wheel (`type="date"`) | Kundendaten: „Datum“, „Geburtsdatum“, „Geburtsdatum Partner“; Antrag Pflegekasse: birth date | 4 |
| Month wheel (`type="month"`) | Kundendaten: „Pflegegrad seit“, „Pflegegrad seit (Partner)“ | 2 |
| Selection wheel (`<select>`) | Handlauf, Versand „Anpassungen“, Wandverkleidung, shared select control; admin pages | 9 in 6 files |
| System confirm dialog | Signing page: „Ohne Vollmacht und Abtretung abschließen“ | 1 |
| Number fields (`type="number"`) | many steps | 29 in 15 files — to audit: keypad, decimal comma, no spinner arrows |

Proposed:

| Part | Behaviour |
|---|---|
| Date field (one shared component) | Typed with the number keypad as TT.MM.JJJJ; the dots are set by the field. Tolerant: `1.3.45`, `010345`, `01031945` all give 01.03.1945; a two-digit year is read as a birth year when the field is a birth date. Impossible dates are refused with a short hint. The stored value stays as today (ISO), so documents and Bitrix do not change |
| Offer date „Datum“ | Same field plus the buttons „Heute“ and a small calendar of our own for dates near today |
| „Pflegegrad seit“ | Month as twelve tiles plus the year typed; stored as today |
| Selection lists | Our own list (tiles for up to about six choices, else a list that opens in place); no wheel |
| Confirm | Our own dialog with two clear buttons |
| Other iPadOS behaviour to check and switch off where it interferes | Zoom on focus, autocorrect and auto-capitals in name, address and number fields, the autofill bar, double-tap zoom, the callout on long press of buttons, pull-to-refresh and the swipe-back gesture leaving an offer |

What cannot be replaced by a web app: the keyboard itself, the camera / photo picker, and the share sheet. These stay Apple's.

Done when: no `type="date"`, `type="month"` or `<select>` is left in the field screens and the signing page (a test fails if one is added again); every date field accepts the typed forms above; checked on an iPad Pro 11" in portrait, not only in tests.

### Point 6 — Handlauf: Flexofit price list of 01.12.2026 and their answer (added 2026-12-11)

Source: Flexofit's mail and „Netto-Einkaufspreisliste … Stand 01.12.2026“ (owner, 2026-12-11). Compared read-only with the 136 Flexofit articles the app holds (last changed 2026-05-28).

| Part | What | State |
|---|---|---|
| 6a Prices | 132 articles in the list, all known to the app. 54 unchanged, **78 dearer by 0,50 € to 2,50 €**: all Stahlrohr decors except 22, Handlaufhalter / Wandabschlussbogen / Flexo-Gelenk innen, all Aluminiumrohr decors except 82, E27. Unchanged: Platte, T-Bogen, 90-Grad-Bogen, Sonderabschluss, Massivholz, Plexiglas, Edelstahl except E27, Zuschnitt | The prices live in the live database (products, source „flexofit“), not in code. **Changing them is a write to the live database and changes what customers are offered: one explicit go**, then one script that sets exactly these 78 prices and prints before / after. Sent offers keep their price |
| 6b Not in the list any more | Four articles the app still offers: 15 (Stahlrohr Eiche gekalkt), 32 and 33 (Massivholz Ahorn, Mahagoni), E01 (Edelstahlstütze betonieren 120 cm) | Owner decides: hide them or ask Flexofit. Nothing is deleted |
| 6c Edelstahl indoors | Flexofit: Edelstahl tube and fittings may be used indoors. Today the Edelstahl tube (69) is offered innen and außen, the Edelstahl fittings (H07, W07, F07, D07, B07, S07) and the Edelstahl material only außen | Build: offer „Edelstahl gebürstet“ as a finish indoors too. Code only |
| 6d Aluminiumoptik | „Looks similar, not the same as Edelstahl“ | Build: one line of advice at decor 53. Internal text, not printed |
| 6e Viertelgewendelte Treppe | Flexofit: one to two extra joints depending on the course of the stairs; they want to explain it by phone (Monday 14.12., 8–14 h) | **Waits for that call.** The planner's joint rule is an assumption (ADR, `handlauf-plan/assumptions.ts`); it is changed once the rule is known |
| 6f Shipping | Packing and shipping 25,50 / 42 / 55 / 100 € by weight and length | To check when building: whether the app charges shipping for Handlauf and with which figures |

Done when: 6c and 6d merged; 6a applied after the go and read back; 6b and 6e answered by the owner.

## 3. Questions — answered 2026-12-11: the default in bold applies to each

| # | Point | Question |
|---|---|---|
| Q1 | 1 | A deal has several variants: which one opens? **The one opened last.** |
| Q2 | 1 | A signed or sent offer (as in the screenshot: „Unterschrieben“): **open it directly, locked, with „Neue Version“ as today** — or go straight to a new version? |
| Q3 | 1 | Type change on an unsent offer: **the type-A draft stays as a second variant (nothing is deleted)** — or is it discarded? |
| Q4 | 1 | New deal number after a sent offer of another type: this creates a deal in Bitrix. **One confirmation line before it is created** — or fully automatic? |
| Q5 | 2 | Which Bitrix field is „Quelle“: **the deal's source, falling back to the contact's source** — or another field? |
| Q6 | 3 | Where does the PDF go: **mail only** — or also the letter by post (one more page per letter costs money: needs a Vorlage for AL/SW) and the online signing page? |
| Q7 | 3 | The page describes the Pflegekasse path. **Attach for Kassenkunde and Selbstzahler alike** — or Kassenkunde only? |
| Q8 | 4 | How far before going live: **stages A–C now, D and E after the switch** — or everything first? And: do the iPads open the app from a home-screen icon or in Safari? (Safari deletes a site's stored data after 7 days without a visit unless the app is on the home screen.) |
| Q9 | all | May a finished point be merged into `rewrite/v2` when CI is green without asking each time? **Yes; deploy stays a separate go.** |
| Q10 | 5 | Birth dates: typed only, no calendar (a calendar is slow for 1940). Offer date: typed plus „Heute“ and a small calendar. **Yes as described.** |
| Q11 | 5 | Scope: **field screens and signing page; the admin pages (used at a desk) keep the browser's controls** — or admin too? |
| Q12 | 5 | The old screens also have Apple pickers. **Not touched, they go away** — or fix them too until the switch? |
