# Legacy retirement inventory — what still depends on the old app

Status: investigation, read-only (2026-12-04, base `origin/rewrite/v2@027c1e5f`); re-checked 2026-12-08 against `origin/rewrite/v2@59082e5f` (rows that changed carry a **Closed …** or dated note). Nothing was changed in code.
Goal: v2 keeps only the React UI and the server code it needs. This file lists everything that still
depends on the old code, so nothing disappears silently.

Abbreviations: **SP** = `src/public/script.js`, **IX** = `src/public/index.html`, **W** = `v2/apps/web/src/`,
**S** = `v2/apps/server/src/`, **AO** = `S/modules/web/addons/` (scripts v2 injects into today's UI).
Size: **S** = hours, **M** = days, **L** = more than a week.
Status words: **built** (in React) · **partly** · **not built** · **dropped** (decision cited) · **dead** (not reachable even in today's UI) · **unclear**.

---

## 1. Summary

### Counts

| Section | Rows | Status breakdown |
|---|---|---|
| A1 React → old UI links | 11 | 9 closed (U-137, U-139, U-153, U-154) · 2 open (A1-03, A1-11) |
| A2 Functions only in the old UI | 33 | 18 built · 14 dropped (ADR 041, U-154…U-156, owner 2026-12-09) · 1 without effect in the old UI (A2-33) · 0 unclear |
| A3 Deliberately dropped or dead | 19 | 13 dropped (cited) · 6 dead in today's UI |
| A4 Built in React (grouped) | 37 | 37 built (A4-31…A4-37 added 2026-12-08) |
| B1 Server routes (131 legacy routes) | 131 | 96 native · 23 via ported copy · 7 retired (410) · 5 missing (dropped, recordings) · 0 call old code at runtime |
| B2 Routes only the old UI calls | 25 rows (≈38 routes + static/add-on serving) | removable after the old UI, once logs show no caller; call counter built (ADR 044); `POST /api/drafts` (B2-03) and B2-07 stay, React calls them |
| B3 External callers | 9 | must stay |
| C Runtime files read from `src/` | 17 | 7 move · 1 change · 8 delete with the old UI · 1 delete (unused) |
| D `ported/` files | 18 (7,632 lines) | 9 fully used · 5 partly dead · 4 dead after the old UI |
| E Tests and CI | 24 | 11 retire · 7 keep in another form · 4 need a new test first · 1 keep · 1 unclear |
| F Data | 19 | 3 decisions open · 2 decided (U-156) · 2 upload tool built (U-139, U-150) · 1 delete · 11 no action |
| G Deployment and operations | 16 | 7 old app / old UI only · 4 v2 switches to remove · 1 shared (keep) · 1 domain move · 3 other |

### Blocking items (old UI cannot go before these are done or decided)

| # | Item | Row | Why blocking |
|---|---|---|---|
| 1 | Offline / local-first saving is only in the old UI (add-ons `local-store.js`, `deal-draft.js`, `OfflineSaveQueue.js`); React has no service worker, no device-first write, no retry queue | A2-01, A2-02 | U-016 / ADR 025 are accepted as built — but only for today's UI. Work in a cellar without signal is lost in React **Closed 2026-12-04 by decision (ADR 041): React gets a save safety net, not full offline — device copy while typing and retry until saved are built and wired (U-138); not tried on an iPad.** |
| 2 | Unsynced work in browser storage on the iPads (`oc-local`, `nt-offline-save-queue`, `nt-local-docs`, `nt-session-recovery`) has no reader in React except a list | A1-04, F-14…F-17 | Deleting the old UI strands offers that never reached the server **Closed 2026-12-07: named drafts are uploaded too (U-150); only other kinds and orphaned copies are counted.** |
| 3 | Kosten „Bearbeiten“ per position (U-014) exists only as add-on `AO/kosten-edit.js` | A2-06 | Accepted feature; field workers lose it. Stored edits survive, editing does not **Closed 2026-12-04: built in React Kosten (U-135).** |
| 4 | „An Planung übergeben“ (deal → „Zuteilen“, P7-5 option A) exists only in `AO/ux.js` | A2-07 | Accepted feature; nobody moves the deal any more **Closed 2026-12-04: button in the Versand step (U-136); real Bitrix not called yet.** |
| 5 | Arbeitszeit: suggestion table + „Vorschlag übernehmen“ and the cost overview; React links back to the old UI | A1-07, A2-08, A2-09 | Visible link to a page that would no longer exist **Closed 2026-12-04: both built, link gone (U-137).** |
| 6 | Production still runs `START_UI=classic`, `SIGNING_UI=classic` (defaults `v2/packages/config/src/index.ts:54,58`) | A1-11, G-11, G-12 | Bitrix links, `/deal/…`, `/` and customer signing links open the old pages. Still open 2026-12-08: only the test app sets `react` (`v2/deploy/fly/app.fly.toml:14,16`); defaults unchanged |
| 7 | React needs `/assets/*` and `/configurator/*`, which are served only by the old-UI static catch-all | C-02, C-03 | Removing the catch-all breaks pictures in React and the Duschabtrennung model **Closed 2026-12-07 (ADR 042): own mounts; files not moved yet.** |
| 8 | v2 tests and the image read golden fixtures, templates and `src/logic` from the old tree | C-*, E-* | Deleting `src/` breaks the build and the golden gate **Open on purpose (ADR 042): cannot move before the old UI is no longer served.** |
| 9 | Owner decision on the office list „Pflegekassenanträge per emc2“ (+ CSV) | A2-12 | Not built, no decision found; may be in use by the office (still open in ADR 044) **Closed 2026-12-09: dropped by owner decision.** |
| 10 | A stored offer of a type React cannot edit still opens in the old view (`classic-ui.ts`, used by `HomeSearch.tsx` and `open.ts`) — added 2026-12-08 | A1-03 | Last React link into the old UI besides the start switch; needs the database count named in ADR 044, then a read-only view or a clear message |

### Five items I am least sure about

1. **Whether the save safety net holds on an iPad** (A2-01, U-138, ADR 041): device copy and retry are built and unit-tested; nobody has tried them on an iPad without signal (re-checked 2026-12-08).
2. **Whether iPads hold unsynced data today** (F-14…F-17): the upload page exists (U-139, U-150); only a field check on the devices can tell what is left on them.
3. **The office list „Pflegekassenanträge per emc2“** (A2-12): no React page and no decision; the new Kassenantrag flow (ADR 036) may or may not replace it. **Answered 2026-12-09: dropped by owner decision.**
4. **Stored offers of a type React cannot open** (A1-03): all seven known types open in React; whether old records carry another `offerType` needs a database query, which I did not run.
5. **`/api/arbeitsbericht/external/pdf` caller** (B3-03): protected by API key, no caller found in the repo; something outside (n8n, Bitrix) may use it.

---

## 2. Findings

### A1. Places where React sends the user to the old UI

Every one must be removed or replaced before the old UI goes.

| ID | What | Evidence | Status | Needed before removal | Size | Risk if missed |
|---|---|---|---|---|---|---|
| A1-01 | Header user menu „Zur bisherigen Ansicht“ | `W/app/Header.tsx:118` | link **Closed 2026-12-07: entry gone, the user menu (`W/app/Header.tsx:57-112`) has no link to the old view, U-153.** | Delete link | S | Dead link / 404 |
| A1-02 | Hauptmenü line „Zur bisherigen Ansicht“ | `W/features/home/HomePage.tsx:125` | link **Closed 2026-12-07: no „bisherige Ansicht“ text left in `W/features/home/HomePage.tsx`, U-153.** | Delete link | S | Dead link |
| A1-03 | Search row / ANG number of a type React cannot edit → `CLASSIC_HOME` / `classicOffer()` | `W/features/home/HomeSearch.tsx:43,84,199`; `W/features/home/open.ts:104`; `W/shared/lib/classic-ui.ts:6-8` | link (still open 2026-12-08: `HomeSearch.tsx:43,84,199`, `open.ts:104`, `classic-ui.ts:6-8` unchanged; `W/app/main.tsx:12` only clears the cookie; DB count still open, ADR 044; owner 2026-12-09: such offers shall keep opening in the old view for now, not a priority — the old UI cannot be removed before this is replaced) | DB check for `offers`/`drafts` with `offerType` outside bu,bwt,hl,bl,ah,hms,wd; then a read-only view or a clear message | S | Old offer cannot be opened at all |
| A1-04 | „Auf diesem Gerät gespeichert“: a draft only on the device → „Öffnen“ in old UI | `W/features/home/DeviceDrafts.tsx:52`; reads IndexedDB `oc-local` (`W/features/home/device.ts`) | link **Closed 2026-12-07: „Öffnen“ stays in React and „Hochladen“ / „Alle hochladen“ upload device drafts, queued offers and named drafts (`W/features/home/DeviceDrafts.tsx:54-56,89,101`, `upload.ts`; rendered in `HomePage.tsx:121`), U-139, U-150.** | React must open/upload these drafts (or a one-time upload tool) | M | **Data loss** (unsynced offers) |
| A1-05 | Planning load error → „Planung in der bisherigen Ansicht“ | `W/features/home/Planning.tsx:323` | link **Closed 2026-12-07: link gone, no „bisherige Ansicht“ text left in `Planning.tsx`, U-153.** | Remove; offline cache in React if wanted (A2-05) | S | Dead link when offline |
| A1-06 | Week calendar error → same link | `W/features/home/WeekCalendar.tsx:59` | link **Closed 2026-12-07: link gone, no „bisherige Ansicht“ text left in `WeekCalendar.tsx`, U-153.** | as A1-05 | S | Dead link |
| A1-07 | Arbeitszeit card „Kostenübersicht und automatischer Vorschlag“ | `W/features/steps/arbeitszeit/Arbeitszeit.tsx:163-169` | link **Closed 2026-12-04: card replaced by `SuggestionTable` and `CostOverview`, imported and rendered in `Arbeitszeit.tsx:13-14,175-176`, U-137.** | Build A2-08/A2-09 or drop by decision | M | Dead link on a main step |
| A1-08 | Duschabtrennung: positions of the old Hassmann page → old UI | `W/features/steps/duschabtrennung/Duschabtrennung.tsx:366-374` | link **Closed 2026-12-07: rows shown read-only, no link (`HassmannRows`, `Duschabtrennung.tsx:276-290`, rendered at :387), U-154.** | Decision A2-13; at least read-only list + remove | S–L | Positions cannot be changed |
| A1-09 | Kosten fallback for unknown types | `W/features/steps/kosten/Kosten.tsx:77-85` | dead (all 7 types handled) **Closed 2026-12-07: branch deleted, no link to the old view in `Kosten.tsx`, U-153.** | Delete branch | S | none |
| A1-10 | Route fallback `:step` → `StepInLegacy`; `legacyAddress` / `openInLegacy` write `konfigurator_state_v1` | `W/app/router.tsx:29,108`; `W/features/offer/OfferShell.tsx:43-66`; `W/features/offer/model/draft.ts:220-233` | link **Closed 2026-12-07: unknown step → first step (`W/app/router.tsx:109`, `OfferShell.tsx:131`); no `StepInLegacy`, `openInLegacy` or `konfigurator_state_v1` left in `W`, U-153.** | Unknown step → first step; delete hand-over code | S | Old bookmarks (`…/Duschabtrennung`, `…/hl`) show a dead link |
| A1-11 | Server start switch and cookie `oc_ui=classic` (`/?classic=1`) | `S/modules/web/register.ts:78-96,174-189`; `v2/packages/config/src/index.ts:54` | switch | Production `START_UI=react`, then remove switch and cookie; keep `/?offer=` and `/deal/<id>` redirects into `/app` | S | Bitrix links open the old UI |

### A2. Functions that exist only in the old UI (not built / partly / unclear)

| ID | What | Old evidence | React evidence | Status | Needed before removal | Size | Risk if missed |
|---|---|---|---|---|---|---|---|
| A2-01 | Device-first saving, retry queue, replay on `online`/every 20 s, conflict handling (U-016, ADR 025) | `AO/local-store.js`, `AO/deal-draft.js`; `src/public/OfflineSaveQueue.js:1-456` | `W/features/offer/model/draft.ts:18-30,149-171` (server save + localStorage snapshot on hide/leave only); `shared/offline` planned in MODULARIZATION-PLAN, does not exist | **not built** **Closed 2026-12-04 by decision (ADR 041): device copy while typing (`W/features/offer/model/device-copy.ts`, localStorage, called in `draft.ts:231`) and retry until saved (`save-retry.ts`, rules in `W/shared/offline/retry-policy.ts:12-18`, triggers in `W/app/providers.tsx:14-15`) are built, U-138; no IndexedDB write-first and no queue across offers — dropped; not tried on an iPad.** | React offline layer (IndexedDB write first, retry, sync) | L | Lost work without signal |
| A2-02 | Service worker (offline shell), install manifest, home-screen icon, `navigator.storage.persist()` | `src/public/sw.js`, `sw-register.js:1-55`, `manifest.webmanifest`; IX:14-17 | none in `v2/apps/web/index.html`; Header only unregisters SWs (`W/app/Header.tsx:30-37`) | **not built** **Closed 2026-12-04 by decision: no service worker in React (ADR 041); still none in `W` (only `W/shared/lib/reload.ts:6` unregisters).** | SW for `/app` + manifest, or owner decision „online only“ | M | App does not start offline; iPad icon gone |
| A2-03 | Offline price (browser pricing with cached inputs) | `src/public/pricing-client.js`, `pricing-cache.js` | `W/features/offer/model/usePrice.ts:35-37` always asks the server (local only for AH) | not built **Closed 2026-12-04 by decision: no offline price (ADR 041).** | Local `@oc/pricing` in React (planned) | M | No total offline |
| A2-04 | Connection dot / pending count | `OfflineSaveQueue.js:338-450`; IX:2634 | `W/features/offer/SaveState.tsx` (save state only) | partly **Closed 2026-12-04: header shows „Nicht gesendet – auf diesem Gerät gesichert …“ for the open offer (`W/features/offer/SaveState.tsx:18-21`, rendered in `W/app/Header.tsx:149`), U-138; no count across offers (ADR 041).** | Comes with A2-01 | S | User does not see unsent work |
| A2-05 | Offline planning cache („Offline – Stand …“) | `src/public/PlanningCache.js:1-132`; SP:33111-33209 | `W/features/home/Planning.tsx:29` (plain query) | not built **Closed 2026-12-04 by decision: no offline planning (ADR 041).** | Cache in React or decision | M | No appointments without signal |
| A2-06 | Kosten „Bearbeiten“ per position: text + net price, reason, 20 % warning, reset (U-014, ADR 024) | `AO/kosten-edit.js`; `src/public/OfferOverrides.js` | none; `W/features/steps/versand/overrides.ts:8` only keeps stored `lineEdits` | **not built** **Closed 2026-12-04: „Ändern“ switch, „Bearbeiten“ dialog, reason, 20 % warning, reset per row and „Alle zurücksetzen“ (`W/features/steps/kosten/Kosten.tsx:96-118` with `useLineEdits.ts`, `edit-rules.ts`, `EditSheet.tsx`; rendered at :146), U-135.** | Build on React Kosten | M | Accepted feature disappears |
| A2-07 | „An Planung übergeben“ → Bitrix stage „Zuteilen“ (P7-5 A) | `AO/ux.js:112-150`; `DraftsManager.js:357-376` | none (server route `S/modules/bitrix/write.ts:131` exists) | **not built** **Closed 2026-12-04: button with confirmation in Versand (`W/features/steps/versand/HandOver.tsx:18-31` calls `moveZuteilen`; rendered in `Versand.tsx:112`), U-136; real Bitrix not called yet.** | Button in React or decision | S | Deals stay in the wrong stage |
| A2-08 | Arbeitszeit suggestion table (Arbeit/Menge/Dauer/Summe) + „Vorschlag übernehmen“ | IX:3936-3960; SP:1995-2160 | only one line „Automatischer Vorschlag“ `Arbeitszeit.tsx:100`; calc in `W/features/steps/arbeiten/rules.ts:141-208` | partly **Closed 2026-12-04: table with „Summe“ and „Vorschlag übernehmen“ (`W/features/steps/arbeitszeit/SuggestionTable.tsx:14,36`, rendered in `Arbeitszeit.tsx:175`), U-137.** | Table + apply button | S | Hours retyped by hand |
| A2-09 | Arbeitszeit „Kostenübersicht“ (per worker hours/costs, total) | IX:3902; SP:2178-2361 | none (`travelCostDebug` stored, not shown) | not built **Closed 2026-12-04: „Kostenübersicht“ as a closed block, hidden in Kundenmodus (`W/features/steps/arbeitszeit/CostOverview.tsx:1-2,56`, rendered in `Arbeitszeit.tsx:176`), U-137.** | Show it or drop by decision | S | Internal check lost |
| A2-10 | BWT „Aktuelle Freigrenzen übernehmen“ (old BWT offers) | IX:3916; SP:9576-9595 | none (re-checked 2026-12-08: no „Freigrenze“ in `W`; U-137 names it as not built) | not built **Closed 2026-12-08: tick box in the Kostenübersicht for an opened old offer without stored limits (`W/features/steps/arbeitszeit/CostOverview.tsx`, `freigrenzen-rules.ts`), U-165; not looked at in a browser.** | Build or decide | S | Old BWT offers keep stale limits |
| A2-11 | Update check (`/api/version` poll, auto-reload when untouched, „Neue Version verfügbar“) | SP:691-795 | none (build id shown, `W/app/Header.tsx:122`) | not built **Closed 2026-12-07: `/api/version` at start, on return and daily, auto-reload only when nothing is unsaved, else „Neue Version verfügbar“ (`W/shared/lib/update-check.ts`, `W/app/UpdateCheck.tsx:35,64`, rendered in `W/app/router.tsx:23`), U-143; build id per deployment, ADR 042.** | Version check in React | S | iPads run old bundles for days |
| A2-12 | Office list „CRM → Pflegekassenanträge per emc2“ (list, open offer, CSV with 19 columns) | SP:26387-26673; IX:11179-11201; sidebar SP:3273 | none (`W/features/admin/KassenantragChips.tsx` is a different page); server filter still in `S/modules/offers/read.ts:111` | not built, **no decision** (still open 2026-12-08, ADR 044) **Closed 2026-12-09 by owner decision: dropped. The Kassenantrag flow (ADR 036) creates the Antragsmappe and a Bitrix task per case; the CSV export goes with the old UI.** | Owner decision; build or drop | M | Office loses its list |
| A2-13 | Old „Hassmann Duschsysteme“ page: door rows, DB search, Best Product Finder (`/api/magic/search`), „+ Duschvorhang-Set“, note + sketch `da` | IX:5941-6617; SP:10842,10863,27320-27590; `HassmannManager.js` | notice + A1-08 | not built (shown only with `BU_SHOW_DA_HASSMANN`, default false `S/platform/business-config.ts:229`, or offers that hold such rows) **Closed 2026-12-07 by decision: page and Best Product Finder dropped; stored rows shown read-only (`W/features/steps/duschabtrennung/Duschabtrennung.tsx:276-290,387`), U-154.** | DB check for offers with these rows; decision | S (drop) / L (build) | Such offers cannot be changed |
| A2-14 | „Kunde speichern“ (adds the customer to the local list, `POST /api/customers`) | IX:3758; SP:10538-10640 | none (contract has search/get only, `v2/packages/api-contract/src/index.ts:595-597`) | not built, no decision **Closed 2026-12-07 by decision: dropped, customers come from Bitrix, U-156.** | Decision | S | „Kunde suchen“ list stops growing |
| A2-15 | Arbeiten: tasks ticked automatically from Duschabtrennung and Duschvorhang | `src/public/arbeitenAuto.js:28-81`; `angebotscheck.js:552-605` | none (Angebotscheck flags it, `W/features/steps/angebotscheck/rules.ts:238-245`) | not built **Closed 2026-12-07: `showerChanges` (`W/features/steps/arbeiten/rules.ts`) called from `Duschabtrennung.tsx:315` and `Duschvorhang.tsx:83`, U-140.** | Hook DA/Vorhang into `arbeitenChanges` | S | Work missing in the offer |
| A2-16 | Wandverkleidung „Ihre Auswahl“ card (picture, article no., price, stock/own-stock badges) and own-stock chips on VIGOUR tiles | IX:5586-5588; SP:8085-8260 | none (own stock only in Fußboden) | not built → partly (2026-12-07): card „Ihre Auswahl“ built (`W/features/steps/wandverkleidung/SelectionCard.tsx`, rendered in `Wandverkleidung.tsx:761`), U-141; own-stock chips on VIGOUR tiles not built **Closed 2026-12-08: chips on the VIGOUR colour tiles, shared with Fußboden (`W/features/steps/fussboden/OwnStock.tsx`, used in `Wandverkleidung.tsx`), U-166; not looked at in a browser.** | Build or decide | S | Internal stock info lost |
| A2-17 | AH: Reisezone preselected from the planning entry | SP:33387-33396 | none | not built **Closed 2026-12-07: `ahZoneMinutes` (`W/features/home/planning-rules.ts:153`) used in `Planning.tsx:64`, U-144; dormant until the planning service sends `zone`.** | Small fix | S | Wrong zone until set by hand |
| A2-18 | Week calendar: „Tag gesperrt“ lock and „Schwerpunkt-Region“ chip | SP:32561-32606 | none (`W/features/home/WeekCalendar.tsx`) | not built (checked again 2026-12-08, U-167: the lean week API carries neither the lock nor the postcode; the planning service must send both first) **Closed 2026-12-09 by owner decision: not needed, not rebuilt; the planning service stays unchanged.** | Build or decide (display only) | S | Planning hints lost |
| A2-19 | „Anrufen“ button next to the phone field (Kundendaten) | SP:33595-33631; IX:2998 | none | not built **Closed 2026-12-07: `tel:` link (`W/features/steps/kundendaten/CallLink.tsx`, rendered in `Kundendaten.tsx:69`), U-142.** | Build or decide | S | Minor |
| A2-20 | Manual „Signatur-Link erstellen“ (+ copy, optional mail) | IX:9003-9014; SP:27951-28046 | none (admin lists existing links, `W/features/admin/Signing.tsx`) | not built (dev tool) **Closed 2026-12-07 by decision: dropped, U-155.** | Decision | S | No way to make a link without sending |
| A2-21 | Developer tools: Musterdaten, Payload anzeigen/kopieren, Form POST, „JSON senden“ (`/api/submissions`), „Presets nicht an Bitrix“, BWT dev panel | IX:8963-9005, 9801; SP:22040-22066, 25323-25583, 25641-25811 | none; `/health` moved to `W/features/admin/PlanningDebug.tsx:54` | not built (P7-3 kept them for admins) **Closed 2026-12-07 by decision: dropped except „Payload kopieren“ for admins (`W/features/offer/HeaderOffer.tsx:37-42`, rendered in `W/app/Header.tsx:111`), U-155.** | Decision | S | Developers lose shortcuts |
| A2-22 | Log event `configurator_opened` | SP:3400-3410 | none; admin filter still lists it (`W/features/admin/rules.ts:238`) | not built **Closed 2026-12-08: sent once per newly started offer (`W/features/offer/model/draft.ts`, `opened-rules.ts`), U-168.** | Decide; remove filter entry | S | Activity log incomplete |
| A2-23 | Old bookmarks `/?entwurf=t-…` | SP / `AO/deal-draft.js` | React reads `/app/deal/t-…` only (`W/features/home/rules.ts` `startTarget`) | unclear **Closed 2026-12-07: server redirects `/?entwurf=t-…` into `/app/deal/<key>/<type>` with `START_UI=react` (`S/modules/web/register.ts:64,98-101,197`), U-148; not logged in, it goes through today's `/login` (see B2-22).** | Redirect rule or accept | S | Temp drafts not found by old link |
| A2-24 | Session expired while editing: save snapshot, re-login, save again | `src/public/auth-recovery.js:10-31`; `session-recovery.js:288-296` | no 401 handling in the save path found (`W/features/offer/model/draft.ts`) | unclear **Closed 2026-12-07: any 401 writes the device copy and shows the login in place (`W/shared/api/client.ts:25` `onSessionLost`, wired in `W/app/providers.tsx:20`), U-147; not tried with a really expired session.** | Test with expired session | S | Edits after expiry lost |
| A2-25 | „Sitzung wiederherstellen“ banner (restore / older states) | `session-recovery.js:1-408`; `RestoreManager.js` | Versionen (`W/features/offer/Versions.tsx`) + `oc.snapshot` | unclear (ADR 025 keeps it as „second net“) **Closed 2026-12-09 by owner decision: not rebuilt. Every offer has its own address and server draft, and the device copy (U-138, `W/features/offer/model/device-copy.ts`) holds unsaved input within about a second.** | Decision | S | Second safety net gone |
| A2-26 | Hauptmenü „Ansprechpartner“ select | IX:2674-2677; `src/public/ansprechpartner.js:8` | only on Versand (`W/features/steps/versand/Versand.tsx:~55`) | unclear, no U-number **Closed 2026-12-09 by owner decision: the Hauptmenü copy is dropped; the select on the Versand step stays.** | Confirm with owner | S | Wrong contact person on documents |
| A2-27 | Saved offer re-priced on the server („Preis neu berechnen“, `/api/offers/:nr/recompute`) and „Preis evtl. veraltet“ badge | SP:138-194; IX:11240 | `W/features/steps/kosten/Kosten.tsx:88-91` refetches the live price | unclear (by design with U-013?) **Closed 2026-12-07: „Preis neu berechnen“ sends `forceRecompute` (`W/features/offer/model/usePrice.ts:22,56`), „Preis evtl. veraltet“ hint (`Kosten.tsx:159`, `recompute-rules.ts`), U-146; the old route B2-05 is not used.** | Confirm | S | Stale prices not flagged |
| A2-28 | „Legacy PDF“ (`makePdf`, `/pdf` pdfkit summary) | IX:8975 | none | unclear (not named in ADR 020) **Closed 2026-12-07 by decision: dropped, U-155.** | Decision | S | none known |
| A2-29 | AH Kosten ℹ formula panel (Dauer × Häufigkeit × Zeitraum, 52 ÷ 12) | IX:9080; SP:16887-16950 | U-051 shows details; panel not found | unclear **Closed 2026-12-07 by decision: dropped, line details of U-051 stay, U-156.** | Confirm | S | Minor |
| A2-30 | Keramico „Anzahl Paneele manuell“ (`wvKQty`) | IX:5121-5124 | value honoured in pricing, no field | unclear **Closed 2026-12-09: field rebuilt in the classic calculator view by owner decision (`W/features/steps/wandverkleidung/ManualCount.tsx`, `manual-count.ts`), U-171. Note: the old UI hides this field since 2026-11-04 (`src/public/style.css` „keine manuelle Menge mehr“); with Dekor rows the rows hold the quantity.** | Confirm | S | Old offers keep manual count, cannot change |
| A2-31 | Old „Bitrix Integration“ block („Angebots-PDF an Bitrix senden“ with Auftrag ID) | IX:8946-8959; SP:27595-27947 | covered by send / „Nur in Bitrix ablegen“ / „Ablage wiederholen“ (`W/features/steps/versand/Senden.tsx`, `Verlauf.tsx`) | unclear (probably covered) **Closed 2026-12-07 by decision: dropped, covered by send / „Nur in Bitrix ablegen“ / „Ablage wiederholen“, U-156.** | Confirm | S | Manual filing path gone |
| A2-32 | Activity events written by the old mail flow (`move_dialog_*`, `offer_sent`) | `src/public/EmailManager.js:404` | not compared | unclear **Closed 2026-12-09: all six event names (`offer_sent`, `offer_bitrix_only`, `move_dialog_shown`, `move_dialog_dismissed`, `move_succeeded`, `move_failed`) are written in v2 (React or server); names counted, fields not compared.** | Compare event list | S | Reports miss events |
| A2-33 | Customer-facing short material labels in the offer DOCX body | `src/public/ExportManager.js:154` (`__buildCustomerOfferDocxBody`) | not compared | unclear **Closed 2026-12-10: compared locally. 38 recorded BU offers through the old router (`tests/golden/docs-harness.mjs`), once plain and once with the body of `__buildCustomerOfferDocxBody`: 38 of 38 documents identical. The server prices the body itself and never reads the shortened copy; `__sanitizeCustomerPayloadFields` is never called. The old download never printed short labels, so nothing is missing in v2 (v2 equals the old documents: `documents-golden.test.ts`).** | Compare a BU offer DOCX from both UIs | S | Different wording on documents |

### A3. Deliberately dropped, or dead already in today's UI

| ID | What | Old evidence | Status | Source |
|---|---|---|---|---|
| A3-01 | Adobe DOCX/PDF/Beide, LaTeX → PDF, „PDF aus Vorlage“ | IX:8601-8626, 8976-8977 | dropped | ADR 020, U-006 (server answers 410, `S/modules/web/retired.ts`) |
| A3-02 | „Schnellspeichern“, „Speichern unter“, „Entwurf laden (aktueller Bereich)“ | `DraftsManager.js:260-398,550-572`; IX:2855-2870 | dropped | U-002, P7-5, P7-1 |
| A3-03 | Separate „Angebot laden“ / „Deal laden“ fields | IX:2686-2699 | dropped (one „Öffnen“) | P7-1 |
| A3-04 | Hash step URLs, „Konfiguration zurücksetzen?“ on Hauptmenü | SP:307-593, 549-562 | dropped | ADR 006, U-003 |
| A3-05 | Produktbilder-PDF, „Nur für Bitrix“ files, Grundriss/Fotos paste zone | IX:8797-8854 | dropped | U-024 |
| A3-06 | Session recordings (client + admin player) | `src/public/recorder.js`; `admin/admin.js:851-1003` | dropped | U-065(8), CUTOVER 2026-11-25 |
| A3-07 | Pricing Playground | IX:10870; SP:18006 | dropped | CUTOVER 2026-11-25 |
| A3-08 | Home debug panel | IX:2811-2845; SP:25814-25924 | dropped → `/app/admin/planung` | U-065(6) |
| A3-09 | Separate admin login | `admin/admin.js:774,830` | dropped | U-065(1) |
| A3-10 | „Klassisch/Neu“ skin toggle | IX:2628-2631; SP:20314 | dropped | U-017, U-061 |
| A3-11 | Old `hl` page incl. Flexofit PDF import and DB search | IX:9931-9951; SP:30016-30250, 339-346 | dropped (read-only in `W/features/steps/hl/Handlaeufe.tsx:216-233`; since U-158 in `W/features/steps/hl/Notes.tsx:14-35` `LegacyData`, rendered in `Handlaeufe.tsx:37`) | U-054 |
| A3-12 | „Aus unseren Kundenbädern“ on Duschwanne | IX:4540-4560 | dropped | U-079 |
| A3-13 | Fußboden/Wandverkleidung „Reste anrechnen“ / „Als Fußboden verwenden“ | IX:4890, 5592; SP:12102 | dropped | U-119 (as reported by the reading of the slice; not re-checked) |
| A3-14 | Materialübersicht and Arbeitsbericht cards in the Dokumentenstudio | IX:8506-8566 (`hidden`, no script unhides them) | dead | — |
| A3-15 | gconlineplus iframe + „Aktualisieren“ on the Hassmann page | IX:6283-6309 (inside an HTML comment) | dead | — |
| A3-16 | HL sketch PNG/JPG download | SP:33710-33835; IX:10331 (`hidden`) | dead | — |
| A3-17 | Bitrix „today's calendar“ panel (`/api/calendar/today`) | SP:31358-31927 (no `todayCalendarPanel` element in IX) | dead | — |
| A3-18 | Signature pad in the main UI | `src/public/SignaturePadManager.js` (no `#signaturePad` in IX) | dead | — |
| A3-19 | Wandverkleidung „Fläche“ field and area calculator | IX:5057-5075 (`hidden`, „entfernt 2026-11-09“) | dead | — |

### A4. Built in React (grouped; details in the U-numbers)

| ID | Area | React evidence |
|---|---|---|
| A4-01 | Hauptmenü tiles for all 7 types (HMS/WD reversed from ADR 011 by U-066/U-067) | `W/features/home/HomePage.tsx`; `v2/packages/domain/src/offer.ts:22` |
| A4-02 | „Öffnen“ search (drafts + offers, ANG no., deal no.), deal overview, variants, second offer | `W/features/home/HomeSearch.tsx`, `DealOverview.tsx`, `W/features/offer/VariantSwitch.tsx`, `SecondOffer.tsx` |
| A4-03 | Heutige Termine Planung (search, route, call → Bitrix card, not-held dialog, prefill) | `W/features/home/Planning.tsx:262-390` |
| A4-04 | Wochenkalender Vertrieb | `W/features/home/WeekCalendar.tsx` (U-076) |
| A4-05 | Header: themes, light/dark, „App neu laden“, user menu, Kundenmodus | `W/app/Header.tsx` |
| A4-06 | Step list, groups, status, Weiter/Zurück checks | `W/features/offer/steps.ts`, `step-list/*`, `OfferShell.tsx` |
| A4-07 | Total, Eigenanteil, customer/deal line | `W/features/offer/Total.tsx`, `EigenAnteil.tsx`, `HeaderOffer.tsx` |
| A4-08 | Autosave per deal, Versionen, temp drafts | `W/features/offer/model/draft.ts`, `Versions.tsx` |
| A4-09 | Kundendaten (all sections, uploads, Bitrix contact, Kunde suchen, AH blocks, Kassenantrag) | `W/features/steps/kundendaten/*` |
| A4-10 | Arbeitszeit core (route, zone, km, nights, ±5/±15, travel, 2nd worker, BWT extra time) | `W/features/steps/arbeitszeit/Arbeitszeit.tsx:24-153` |
| A4-11 | Arbeiten (Umbauart tiles, tasks, dry-wall rows, auto tasks from tray/tub/optional) | `W/features/steps/arbeiten/*` |
| A4-12 | Duschwanne | `W/features/steps/duschwanne/*` |
| A4-13 | Fußboden | `W/features/steps/fussboden/*` |
| A4-14 | Wandverkleidung (lines, simple + old configurator view, wall calculator, accessories, sketch) | `W/features/steps/wandverkleidung/*` |
| A4-15 | Duschabtrennung (VIGOUR/Badolux configurator, Einbauskizze) | `W/features/steps/duschabtrennung/*` |
| A4-16 | Duschvorhang | `W/features/steps/duschvorhang/*` |
| A4-17 | Optionale Produkte (17 categories, Wanne, WC, „Kein …“) | `W/features/steps/optional/*` |
| A4-18 | Aufschlag / Rabatt | `W/features/steps/rabatt/*`, `markup/*` |
| A4-19 | Kosten (all types; AH own page) | `W/features/steps/kosten/Kosten.tsx`, `W/features/steps/ah/Kosten.tsx` |
| A4-20 | Angebotscheck, Checkliste, Referenzbilder | `W/features/steps/angebotscheck/*`, `checkliste/*`, `referenz/*` |
| A4-21 | BWT, HL (Arbeiten + Handläufe), BL, AH (Leistungen + Finanzierung), HMS, WD | `W/features/steps/bwt/*`, `hl/*`, `bl/*`, `ah/*`, `hms/*`, `wd/*` |
| A4-22 | Sketch pads | `W/shared/ui/sketch-pad.tsx` |
| A4-23 | Angebotsversand: mail, attachments, edited DOCX, Mitgesendete Unterlagen, send / Bitrix only, after-send dialog | `W/features/steps/versand/Mail.tsx`, `Senden.tsx`, `Versand.tsx` |
| A4-24 | Post (letter, password release, signed documents by post) | `W/features/steps/versand/Post.tsx` |
| A4-25 | On-site signing (iPad) | `W/features/steps/versand/Unterschrift.tsx` |
| A4-26 | Angebot anpassen (wording, price, notes), Neue Version, Versandverlauf | `Anpassungen.tsx`, `NeueVersion.tsx`, `Verlauf.tsx` |
| A4-27 | Dokumentenstudio: offer DOCX/PDF/preview, Kalkulation (4), Hassmann/winwall/Badolux carts | `W/features/steps/versand/Dokumente.tsx`, `documents.ts:34-55` |
| A4-28 | Admin: 8 settings sections, users (+signature, deactivate), catalog editor, signing links, PDF stats, Bitrix errors + retry, activity log | `W/features/admin/*` (U-065, U-070) |
| A4-29 | Customer signing page (paging, checkboxes, edit, signature draw/type/upload, copy, 2nd signer, expiry) — behind `SIGNING_UI=react` | `W/features/signing/*` (U-068, U-071) |
| A4-30 | Login | `W/features/auth/LoginPage.tsx`, `RequireLogin.tsx` |
| A4-31 | Kosten „Bearbeiten“ per position (U-135; closes A2-06) | `W/features/steps/kosten/Kosten.tsx:96-118`, `useLineEdits.ts`, `edit-rules.ts`, `EditSheet.tsx` |
| A4-32 | „An Planung übergeben“ (U-136; closes A2-07) | `W/features/steps/versand/HandOver.tsx`, `Versand.tsx:112` |
| A4-33 | Arbeitszeit suggestion table + Kostenübersicht (U-137; closes A1-07, A2-08, A2-09) | `W/features/steps/arbeitszeit/SuggestionTable.tsx`, `CostOverview.tsx` |
| A4-34 | Save safety net and device upload (U-138, U-139, U-150, ADR 041; closes A1-04, A2-01, A2-04) | `W/features/offer/model/device-copy.ts`, `save-retry.ts`, `W/shared/offline/retry-policy.ts`, `W/features/home/DeviceDrafts.tsx`, `upload.ts` |
| A4-35 | Small old-UI functions: DA/Vorhang tasks, „Ihre Auswahl“, „Anrufen“, update notice, AH zone (U-140…U-144; closes A2-11, A2-15, A2-17, A2-19, part of A2-16) | `W/features/steps/arbeiten/rules.ts` `showerChanges`, `wandverkleidung/SelectionCard.tsx`, `kundendaten/CallLink.tsx`, `W/app/UpdateCheck.tsx`, `W/features/home/planning-rules.ts:153` |
| A4-36 | Forced re-pricing, login in place, old `/?entwurf=` addresses (U-146…U-148; closes A2-23, A2-24, A2-27) | `W/features/offer/model/usePrice.ts`, `W/shared/api/client.ts`, `W/app/providers.tsx`, `S/modules/web/register.ts` |
| A4-37 | Hassmann rows read-only, „Payload kopieren“ for admins (U-154, U-155; closes A1-08, A2-13, A2-21) | `W/features/steps/duschabtrennung/Duschabtrennung.tsx:276-290`, `W/features/offer/HeaderOffer.tsx:37` |

Not found in the old UI: keyboard shortcuts (no `ctrlKey`/`metaKey` handler) and print views (no `window.print`, no `@media print`).

---

### B. Server routes

Method: `node v2/scripts/route-parity.mjs` (legacy `src/app.js` + mounted routers vs. v2): **legacy 131 · v2 172 · missing 5**. No v2 file imports old `src/` code at runtime; old behaviour reaches runtime only through the generated copies in `ported/` (section D) and files read from disk (section C).

#### B1. Classification of all 131 legacy routes

| Group | Count | Routes | v2 evidence | Status |
|---|---|---|---|---|
| Native ports | 96 | auth, users, offers (incl. external), drafts, customers, bitrix read/write, todays-customers, signing (+token surface), email send, post, catalog (products, services, trays, vorhang, bathtubs, da-config, vigor-prices, bulk), magic, routing, planning, pricing, submissions, admin (config, logs, users, signing), health/version, `/login`, `/logic/*.js` (3), `/sign/:token` | `S/modules/*` (e.g. `offers/read.ts:66-133`, `signing/routes.ts:519-970`, `admin/settings.ts:28-72`) | ported natively |
| Ported verbatim copies (Express handlers under `documents/express-adapter.ts`) | 23 | `/docx-template` (3), `/kalkulation/*` (5), `/api/docx/pdf-preview`, `/material-overview*` (6), `/api/hl/parse-flexofit-offer`, `/pdf`, `/arbeitsbericht/*` (3), `/api/arbeitsbericht/*` (3) | `S/modules/documents/routes.ts:25-49` | served by ported copy |
| Retired (410) | 7 | `/api/adobe-pdf/*` (5), `/latex-template/pdf`, `/pdf-template` | `S/modules/web/retired.ts:7-11` | retired (ADR 020) |
| Missing | 5 | `/admin/api/recordings*` (3), `/api/recording/config`, `/api/recording/chunk` | — | dropped (U-065(8)) |
| Calling old code at runtime | 0 | — | — | none |

Scheduled jobs: none in either app (old: only the 60 s settings refresh `src/services/configService.js:309`; v2: `BusinessConfig`). Incoming webhooks: only the API-key routes in B3; v2 adds `/api/external/kassenantrag/deal/:dealId` (`S/modules/kassenantrag/routes.ts:152`).

#### B2. Routes only the old UI calls (candidates to delete with it)

Callers searched in `src/public`, `AO/*` and `W` + `v2/packages/api-contract`. „No caller“ = not called by either UI.

| ID | Route | Old caller | React caller | Needed before removal | Size | Risk if missed |
|---|---|---|---|---|---|---|
| B2-01 | `POST /api/submissions` | SP:22063 (dev tool) | none | Delete (A2-21 dropped 2026-12-07, U-155); access log | S | none |
| B2-02 | `POST /api/customers` | SP (Kunde speichern) | none | Delete (A2-14 dropped 2026-12-07, U-156) | S | — |
| B2-03 | `POST /api/drafts`, `GET /api/drafts/search`, `POST /api/drafts/recompute` | DraftsManager / SP | none (React reads `GET /api/drafts/:id` only); since 2026-12-07 React also calls `POST /api/drafts` to upload old named drafts (`saveLegacyDraft`, U-150) | Keep `GET /api/drafts/:id` and `POST /api/drafts` while device upload is needed; delete the rest | S | none |
| B2-04 | `GET /api/offers/search-all` | SP | none (React uses `/api/offers/v2/search`) | Delete | S | none |
| B2-05 | `POST /api/offers/:n/recompute` | SP:138-181 | none (React re-prices with `forceRecompute` on the price route, U-146) | Delete | S | — |
| B2-06 | `POST /api/bitrix/timeline/comment` | `EmailManager.js`, SP | none | Delete | S | none |
| B2-07 | `POST /api/bitrix/deal/:id/move-zuteilen` | `DraftsManager.js`, `AO/ux.js` | `moveZuteilen` in `W/features/steps/versand/HandOver.tsx:31` (since 2026-12-04, U-136) | **Keep** (A2-07 rebuilt) | S | — |
| B2-08 | `GET /api/bitrix/kundendaten`, `POST /api/calendar/today` | SP (dead panel A3-17, lead-ID sync) | none | Delete (+ `S/integrations/todays-customers.ts`) | S | none |
| B2-09 | `GET /api/bitrix/calendar/week` | no caller | none | Delete | S | none |
| B2-10 | `/api/magic/health`, `/products`, `/search` | `HassmannManager.js`, SP | none | Delete (A2-13 dropped 2026-12-07, U-154) (+ `S/integrations/magic.ts`, `EXTERNAL_API_*`) | S | — |
| B2-11 | `POST /api/hl/parse-flexofit-offer` | SP (page retired, U-054) | none | Delete with D-07 | S | none |
| B2-12 | `POST /kalkulation/preview`, `/kalkulation/debug` | no caller | none | Delete from ported copy | S | none |
| B2-13 | `POST /material-overview`, `/material-overview/pdf`, `/docx-template/material-overview` | SP (cards hidden, A3-14) | none | Delete; keep the cart routes | S | none |
| B2-14 | `POST /arbeitsbericht/docx`, `/pdf`, `/api/arbeitsbericht/docx`, `/pdf` | `ExportManager.js` (card hidden) | none | Delete; keep `/api/arbeitsbericht/external/pdf` (B3-03) | S | none |
| B2-15 | `POST /pdf` (pdfkit summary) | `ExportManager.js` (Legacy PDF) | none | Delete (A2-28 dropped 2026-12-07, U-155) | S | none |
| B2-16 | `POST /api/email/product-image-list`, `/preview-product-image-pdf` | `EmailManager.js` | none (U-024) | Delete; check `productImagePdf` in send (`S/modules/email/routes.ts:241`) | S | none |
| B2-17 | `GET /api/email/smtp-test` | no caller | none | Delete or move to admin | S | none |
| B2-18 | `GET /api/products/sla` | SP | none | Delete | S | none |
| B2-19 | `GET /api/planning/stream` | SP | none (React: `/api/planning/v2/today/stream`) | Delete | S | none |
| B2-20 | `GET /api/routing/health` | no caller | none | Delete or keep for ops | S | none |
| B2-21 | `GET /logic/pricing-core.js`, `/logic/tray-search-core.js`, `/logic/aufschlag-rules.js` | SP, `pricing-client.js`, `tray-search-client.js` | none | Delete with old UI | S | none |
| B2-22 | `GET /login` (classic page), `POST /admin/api/login` | `login.js`, `admin/admin.js` | none (React login is in-app) | Redirect `/login` → `/app` | S | Old bookmarks |
| B2-23 | `GET /*` SPA fallback to `src/public/index.html`, static files, `/pdfjs/*`, `/vendor/fontawesome/*` | whole old UI | `/assets/*`, `/configurator/*` (see C-02, C-03) | Replace by dedicated static mounts (`/assets/*`, `/configurator/*` done 2026-12-07, `S/modules/web/static-mounts.ts:25-26`, ADR 042) | M | React pictures break |
| B2-24 | `GET /v2/addons/*.js` (10 add-ons) | injected into old index | none | Delete with old UI | S | none |
| B2-25 | `GET /api/signing/:token/documents/:key/pdf` | old sign page | not found in `W/features/signing/api.ts` | Check React sign page / mails | S | Link in a mail breaks |

Some rows group several routes; B2-23 and B2-24 are the static serving of the old UI, not entries of the legacy route list.
Since 2026-12-07 every B2 route (except B2-07 and `POST /api/drafts`) is counted per day in `legacy_route_calls` (`S/modules/legacy-calls/routes-list.ts`, read at `GET /admin/api/legacy-calls`, ADR 044); the figures mean something only once production runs v2.

#### B3. External callers (must stay, whatever happens to the old UI)

| ID | Route | Caller | Evidence | Status |
|---|---|---|---|---|
| B3-01 | `GET /api/offers/external/search`, `/external/drafts/:id`, `/external/offers/:n` | bau-formular (API key) | `S/modules/offers/external.ts:16-58`; CUTOVER §1 | keep |
| B3-02 | `POST /material-overview/badolux-cart`, `/winwall-cart` (`?format=csv|json`) | n8n cart automation + React | `S/modules/documents/ported/material-overview.ts:274,323`; old comment `src/routes/material-overview.js:268` | keep |
| B3-03 | `POST /api/arbeitsbericht/external/pdf` | unknown external caller (API key) | `S/modules/documents/routes.ts:47` | keep until a caller is ruled out |
| B3-04 | `/sign/:token`, `/api/signing/:token*` | customers (links in sent mails, valid 56 days) | `S/modules/signing/routes.ts:647-914` | keep |
| B3-05 | `/?offer=<ANG…>` | Bitrix field `UF_CRM_1790772236055` | `S/modules/web/register.ts:185-188` | keep as redirect into `/app` |
| B3-06 | `/deal/:dealId[/:step]` | Bitrix links, bookmarks | `S/modules/web/register.ts:116-129` | keep as redirect into `/app` |
| B3-07 | `/api/health`, `/health` | Fly checks, compose | `S/app.ts:78-83` | keep |
| B3-08 | `/api/external/kassenantrag/deal/:dealId` (v2 only) | Bitrix robot | `S/modules/kassenantrag/routes.ts:152` | keep |
| B3-09 | Planning API (outbound), Gotenberg, onlinebrief24, SMTP/IMAP, Bitrix | — | `S/compose.ts` | keep |

---

### C. Runtime files the v2 server and the React build read from `src/` or the repo root

| ID | File / folder | Used by (evidence) | Status | Where afterwards | Size | Risk if missed |
|---|---|---|---|---|---|---|
| C-01 | `src/public/**` as a whole (`publicDir`) | `S/compose.ts:48,95`; `S/modules/web/register.ts:59,169-229` | old UI | Delete after C-02/C-03/C-05 moved | S | — |
| C-02 | `src/public/assets/` (83 MB): product pictures, logo, `signaturepicture.png`, `Email/*.pdf` (Abtretung, Vollmacht, Flyer, AGB …), `vorhang/`, `referenz/` photos | React `/assets/*` (`W/app/Brand.tsx:7`, `W/features/steps/duschwanne/rules.ts:28-183`, `bl/rules.ts:28-34`, `hl/catalog.ts:48`, `versand/mail-rules.ts:212`, `duschabtrennung/Duschabtrennung.tsx:220,243`); server `LEGACY_ASSETS` `S/compose.ts:46,104,159,175,190`; `S/modules/signing/routes.ts:410`; `S/modules/post/routes.ts:107`; `S/modules/email/builders.ts:124`; `S/modules/documents/product-images.ts:48`; logo in `ported/signing-docs.ts:26`, `ported/kalkulation-v2.ts:22` | **move** (own mount `/assets/*` built 2026-12-07, `S/modules/web/static-mounts.ts:25`, ADR 042; files not moved) | e.g. `v2/assets/` (server) + own static mount `/assets`; `ASSETS_DIR` default | M | Pictures, attachments, signing picture, letters break |
| C-03 | `src/public/configurator/` (167 MB): `badolux-model.json`, `badolux-model-v1.json`, `assets/` (239 images) | `S/compose.ts:103` (`/api/da-config/model/badolux`); React fetches `/configurator/badolux-model-v1.json` and images (`W/features/steps/duschabtrennung/Duschabtrennung.tsx:32`, `wizard.ts:109-113`); tests `W/../test/duschabtrennung.test.tsx:22`, `da-verstellbereich.test.tsx:15` | **move** (own mount `/configurator/*` and `CONFIGURATOR_DIR` built 2026-12-07, `static-mounts.ts:26`, ADR 042; files not moved) | v2 static folder + generator `scripts/buildBadoluxModel.js` | M | Duschabtrennung configurator empty |
| C-04 | Old configurator JS (`configurator/engine.js`, `badolux-sketch.js`, `wanne-sketch.js`, `vorhang*.js`) | copied by hand into React (`W/features/steps/duschabtrennung/engine.ts:2`, `sketch.ts:1`, `W/features/steps/optional/wanne-sketch.ts:1`), no drift guard found | old UI | Delete originals | S | none |
| C-05 | `src/public/referenz-manifest.js` | React build import `W/features/steps/referenz/manifest.ts:6`; `v2/apps/web/vite.config.ts:15`; `v2/Dockerfile:20`; test `referenz.test.tsx:44` | **move** | into `apps/web` + generator `scripts/build-referenz-manifest.mjs` | S | **Web build fails** |
| C-06 | `src/public/signpage/index.html` (+ `app.js`) | classic sign page `S/compose.ts:49`, `S/modules/signing/routes.ts:918-926` (also the fallback when the React build is missing) | delete after B3-04 switch | — (React `sign.html`) | S | Customers get a 500 if fallback still points here |
| C-07 | `src/public/login.html`, `index.html`, `script.js`, managers, `admin/`, `sw.js`, `pdfjs/` | `S/modules/web/register.ts:95-97,204-229` | old UI | Delete | S | — |
| C-08 | `node_modules/@fortawesome/fontawesome-free` (repo root) | `S/compose.ts:102`; `v2/Dockerfile:46` (lines as of 2026-12-08) | old UI only (React does not use it) | Delete mount + COPY | S | — |
| C-09 | `src/logic/pricing-core.js`, `tray-search-core.js`, `aufschlag-rules.js` | `/logic/*.js` (`S/modules/web/register.ts:54,99-103`); drift + differential tests (E-03, E-04) | old UI + tests | Delete after E-03/E-04 | S | — |
| C-10 | `src/logic/cleverbad-catalog.json` | `S/modules/documents/ported/material-overview.ts:28` (Badolux cart) | **move** | v2 data folder + generator `scripts/buildCleverbadCatalog.mjs` | S | Server does not start (read at import) |
| C-11 | `src/templates/` used: `Angebot-10.docx`, `Angebot-BU-KK-2.docx`, `Angebot-BWT.docx`, `Angebot-HL.docx`, `Angebot-BL.docx`, `AH-Angebot.docx`, `Angebot.docx` (fallback), `Kalkulation.docx`, `Materialuebersicht.docx`, `Arbeitsbericht.docx` | `ported/docx-template.ts:139-170`; `ported/kalkulation.ts:987,1027`; `ported/material-overview.ts:199`; `ported/arbeitsbericht.ts:259,331`; `DOCUMENTS_ROOT` (`S/modules/documents/context.ts:10`) | **move** | `v2/apps/server/templates/` (+ change `docsRoot()` paths) | M | **No offer documents** |
| C-12 | `src/templates/` unused by v2: `Angebot-AH-alt*.docx` (4), `Angebot-AH-final.docx`, `Angebot-AH.docx`, `Angebot-copy.docx`, `Angebot_alt.docx`, `Kalkulation-v2.docx`, `Angebot.tex`, `KK WZD Rabatt.pdf`, `ah-offer-alt.pdf`, `generate-ah*.mjs`, `pdf-viewer.html`, Office lock files `~$…`, `~WRL0083.tmp` | only comments (`ported/docx-template.ts:150-151`) | delete | — (archive if wanted) | S | none |
| C-13 | `src/templates/signing-docs.js`, `kalkulation-v2.js` | sources of D-12, D-08 | port source | Delete after D frozen | S | — |
| C-14 | Image lookup paths in documents (`src/templates/signatures`, `src/assets`, `src/public/assets`, `public/…`) | `ported/docx-template.ts:279-289` | **move** | one assets folder | S | Signature images missing in DOCX |
| C-15 | `AO/*.js` (10 files) | `S/modules/web/register.ts:107-112`; `S/compose.ts:97`; `v2/Dockerfile:32` | old UI | Delete | S | — |
| C-16 | `tests/golden/fixtures/` and `tests/golden/docs-harness.mjs` (repo root) | `v2/packages/pricing/test/fixtures.ts:5`; `S/../test/documents-golden.test.ts:16` | **move** | `v2/test-fixtures/golden/` | S | Golden gate breaks |
| C-17 | `v2/Dockerfile:20,43-46` (lines as of 2026-12-08) copies `src/public`, `src/templates`, `src/logic`, Font Awesome | image build | change | COPY only v2 paths | S | Image too large / build breaks |

---

### D. `ported/` files (generated copies, ADR 019)

Generator `v2/scripts/port-verbatim.mjs:87-105`; drift guard `S/../test/verbatim-ports.test.ts`. Total 7,632 lines.

| ID | File (lines) | Source | What it does | Dead weight in v2 | Clean rewrite | Reason |
|---|---|---|---|---|---|---|
| D-01 | `catalog/ported/wanne-sets.ts` (294) | `src/lib/wanneSets.js` | Bathtub sets / accessories | none found | S | Data table + small helpers |
| D-02 | `catalog/ported/wanne-describe.ts` (69) | `src/lib/wanneDescribe.js` | Bathtub description text | none | S | One function |
| D-03 | `documents/ported/docx-template.ts` (2,723) | `src/routes/docx-template.js` | Offer DOCX/PDF data mapping (`mapData` from :936), render, `getOfferRenderData`, aggregation | LibreOffice path `convertDocxToPdfUnqueued` (:458 ff, v2 uses Gotenberg :455); route `/material-overview` (:2599, B2-13); `verifyOut` debug writes (:672, :2565); template fallback search in 7 places (:279-289) | **L** | 1,600 lines of mapping rules per type, golden-guarded; split per offer type |
| D-04 | `documents/ported/docx-text-replace.ts` (97) | `src/lib/docxTextReplace.js` | Text replacement in DOCX XML | none | S | Small, pure |
| D-05 | `documents/ported/kalkulation.ts` (1,161) | `src/routes/kalkulation.js` | Kalkulation DOCX/PDF, writes `calc_ids` | `/preview`, `/debug` (B2-12); `DEBUG_KALK` | M | Mapping + PDF; 4 exports used by React |
| D-06 | `documents/ported/kalkulation-v2.ts` (291) | `src/templates/kalkulation-v2.js` | HTML of „Kalkulation neue Version“ | none | S | HTML template |
| D-07 | `documents/ported/hl-parse.ts` (267) | `src/routes/hl-parse.js` | Flexofit PDF import | **all** (U-054, B2-11) | — (delete) | No caller |
| D-08 | `documents/ported/arbeitsbericht.ts` (395) | `src/routes/arbeitsbericht.js` | Arbeitsbericht DOCX/PDF, writes `arb_ids` | internal routes (B2-14); only `/api/arbeitsbericht/external/pdf` in use | M | Needed only if B3-03 has a caller |
| D-09 | `documents/ported/material-overview.ts` (485) | `src/routes/material-overview.js` | Materialübersicht + carts (Hassmann CSV, winwall, Badolux, online orders) | `/` and `/pdf` (B2-13) | M | Carts used by React, signing (`hassmannCart`, `S/modules/documents/routes.ts:85-90`) and n8n |
| D-10 | `documents/ported/badolux-cart.ts` (73) | `src/logic/badolux-cart.js` | Badolux cart build | none | S | Small |
| D-11 | `documents/ported/pdf-preview.ts` (45) | `src/routes/pdf-preview.js` | `/api/docx/pdf-preview` | none | S | Thin route |
| D-12 | `documents/ported/signing-docs.ts` (1,187) | `src/templates/signing-docs.js` | HTML of offer, AH offer, Vollmacht, Abtretung, Zusatzblatt for the signing page | none found | **L** | Legal texts; partly re-implemented in `S/modules/signing/fields.ts` and `insured.ts`; customer-facing |
| D-13 | `documents/ported/pdf-summary.ts` (133) | `src/routes/pdf.js` | pdfkit summary `/pdf` | **all** after old UI (B2-15) | — (delete) | Only „Legacy PDF“ |
| D-14 | `documents/ported/product-image-pdf.ts` (197) | `src/lib/productImagePdf.js` | Product picture PDF | probably all (U-024): routes B2-16; still wired into send (`S/modules/email/routes.ts:241`) | S (delete) | Check send path first |
| D-15 | `documents/ported/signature-image.ts` (25) | `src/lib/signatureImage.js` | Signature image helper | none | S | Tiny |
| D-16 | `web/ported/helmet-options.ts` (101) | `src/app.js` (extract) | CSP and security headers | CSP entries for old UI (pdfjs, Font Awesome, gconlineplus) | S | Rewrite for `/app` only |
| D-17 | `web/ported/cors-origins.ts` (48) | `src/app.js` (extract) | CORS allowlist | none | S | Small |
| D-18 | `web/ported/public-paths.ts` (41) | `src/middleware/authGate.js` (extract) | Public asset / signing / always-public rules for the old static catch-all | **all** after old UI | — (delete with B2-23) | Only for old static routing |

Related, not in `ported/` but generated from or copied by hand from old code:

| ID | File | Source | Guard | Note |
|---|---|---|---|---|
| D-19 | `v2/packages/pricing/src/core.ts` (3,669) | `src/logic/pricing-core.js` via `v2/scripts/port-pricing-core.mjs` | `sync-with-legacy.test.ts` | Split per section after the freeze (MODULARIZATION-PLAN phase 2) — L |
| D-20 | `v2/packages/pricing/src/tray-search.ts`, `aufschlag-rules.ts` | `src/logic/*.js` | `sync-with-legacy.test.ts`, `tray-search.test.ts` | becomes own source — S |
| D-21 | `S/modules/documents/shims/*` (12 files), `express-adapter.ts` | — | — | Exist only to run D-03…D-15 unchanged; go away as each file is rewritten — M |
| D-22 | `S/modules/web/rewrites.ts` | P7-4 text rewrites of old files | `rewrites.test.ts` | Delete with old UI — S |

(D-19…D-22 are not counted in the D row of the summary.)

---

### E. Tests and CI that depend on the old app

| ID | Item | Evidence | Decision | Needed before | Size | Risk if missed |
|---|---|---|---|---|---|---|
| E-01 | Root jest suites: golden, unit (≈60 files), integration, `test/*.test.mjs` | `package.json:17-26`; `.github/workflows/ci.yml` job `tests` | retire | Golden fixtures moved (C-16); v2 equivalents for send/post locks (`test/email-send-lock.test.mjs`, `postal-send-lock.test.mjs`) confirmed | M | Lose lock tests |
| E-02 | Golden fixtures pricing + docs | `tests/golden/fixtures/*`; used by `v2/packages/pricing/test/golden.test.ts`, `S/../test/documents-golden.test.ts` | **keep in another form** | Move into v2 | S | Pricing/document regressions unnoticed |
| E-03 | `sync-with-legacy.test.ts` (pricing drift) | `v2/packages/pricing/test/sync-with-legacy.test.ts:24-25` | retire | Old pricing frozen | S | — |
| E-04 | Differential tests vs old `pricing-core.js` | `differential.test.ts:7`, `winwall-floor-more`, `line-edits`, `wv-kind-notes`, `line-supplier-code`, `floor-leftover-line`, `tray-search.test.ts` | **new test first** | Replace the legacy oracle by recorded expected values | M | Pricing rules lose their check |
| E-05 | `verbatim-ports.test.ts` + `port-verbatim.mjs` | `S/../test/verbatim-ports.test.ts` | retire | Freeze of D files | S | — |
| E-06 | `route-parity.test.ts` + `route-parity.mjs` | `S/../test/route-parity.test.ts` | retire (or turn into an allowlist of v2 routes) | B2 deletions done | S | — |
| E-07 | `contract.test.ts` (2,089 lines; spawns `node src/app.js` and compares answers) | `S/../test/contract.test.ts:19,102` | **keep in another form** | Record the legacy answers as fixtures once, then compare v2 to fixtures | M | API shapes drift unnoticed |
| E-08 | `parallel-run.test.ts` (old vs new prices on a DB copy) | `S/../test/parallel-run.test.ts:10` | retire after the switch | Last run before the switch (CUTOVER §1.4) | S | — |
| E-09 | Tests importing old signing/email/docx code as oracle | `signing-fields.test.ts:9`, `signing-docs-legacy.test.ts:14-15`, `email.test.ts:11-12`, `bitrix-deal.test.ts:13`, `legacy-signature.test.ts`, `models-parity.test.ts:9` | **new test first** | Snapshot the current outputs as fixtures | M | Signing documents / mail texts drift |
| E-10 | Tests mounting the old UI (`registerWeb` with `src/public`) | `web.test.ts:18,46,89`; `signing-ui.test.ts:19,41`; `signing-completion-failure.test.ts:31`; `signing-hassmann-cart.test.ts:54`; `rewrites.test.ts:11` | **keep in another form** | Point at the new static folders; drop old-UI cases | S | — |
| E-11 | Web tests reading old files | `W/../test/duschabtrennung.test.tsx:22`, `da-verstellbereich.test.tsx:15`, `referenz.test.tsx:44` | **keep in another form** | Follow C-03/C-05 | S | — |
| E-12 | `steps.test.ts` compares step lists with Playwright snapshots | `W/../test/steps.test.ts`; `tests/e2e/parity/__snapshots__` | **keep in another form** | Inline the expected lists | S | — |
| E-13 | Recorded fixtures `v2/apps/web/test/fixtures/*.json` (61 files) | written by `v2/scripts/capture-*.cjs` | keep (they are the reference) | — | — | — |
| E-14 | Capture scripts (`v2/scripts/capture-*.cjs`, 49 files on 2026-12-08; `compare-*-prices.cjs`, `ipad-actions-*.cjs`, `capture-empty-offers.cjs`) | `v2/scripts/` | retire | Fixtures final (E-13) | S | Cannot re-record — accepted |
| E-15 | Playwright parity suite (`playwright.parity.config.cjs`, `tests/e2e/parity/*`), jobs `parity` and `parity-v2` | `.github/workflows/ci.yml` | retire | React end-to-end suite for the main flows (open deal → price → send → sign) | M | **No browser test of the real app** |
| E-16 | Offline suite (`tests/e2e/offline-sync/*`: drafts, planning, pricing, sync, PWA install, session recovery, v2-local-first) | `playwright.offline.config.cjs`; ci.yml | **new test first** | React offline tests once A2-01…A2-05 exist (2026-12-08: only A2-01/A2-04 built, as a safety net, ADR 041; unit tests `W/../test/retry-policy.test.ts`, `save-safety-net.test.tsx`, `device-upload.test.tsx`; no browser test) | M | Offline regressions unnoticed |
| E-17 | Tap measurement (`tests/e2e/perf/taps.spec.cjs`) | `playwright.perf.config.cjs`; ci.yml `parity-v2` | **keep in another form** | Against `/app` | S | Perf budget (200 ms) unchecked |
| E-18 | Other e2e specs (`ah-kosten-angebot`, `auftragId-planning`, `reset-routing-state`) | `tests/e2e/*.spec.cjs` | retire | Check covered by `W/../test/*` | S | — |
| E-19 | Docker smoke greps old UI strings | `.github/workflows/ci.yml` docker-smoke: `/script.js` „Ja, neuen Link erstellen“, `/v2/addons/ux.js` „An Planung übergeben“, `/login` `<form` | **keep in another form** | Smoke against `/app` and `/api/health` | S | CI fails after removal |
| E-20 | CI step „Install legacy app deps (contract test spawns the legacy server)“ | ci.yml job `v2` | retire | E-07 done | S | — |
| E-21 | `ci.yml` job `tests` (root) | ci.yml | retire | E-01 | S | — |
| E-22 | `.claude/skills/port-slice/SKILL.md` (porting process) | — | retire | Last slice done | S | — |
| E-23 | `v2/scripts/audit-reopen-sent-offers.cjs`, `seed-preview.mjs`, `seed-signing.mjs`, `preview.sh` | `v2/scripts/` | unclear — check each for old-UI use | — | S | — |
| E-24 | Tests of old UI internals only (e.g. `tests/unit/offline-save-queue.test.js`, `planning-cache.test.js`, `local-docs-store.test.js`, `recording-switch.test.js`) | `tests/unit/` | **new test first** where the feature is rebuilt (A2-01, A2-05) | — | M | — |

---

### F. Data

| ID | Collection / store | Written by | Read by | Status | Needed before removal | Size | Risk if missed |
|---|---|---|---|---|---|---|---|
| F-01 | `drafts` | old UI only (`POST /api/drafts`); v2 `rollback-export` | React import (`GET /api/drafts/:id`, `/api/offers/v2/search`) | keep read-only (decided 2026-12-07: read-only archive, no import, U-156) | — | S–M | Old drafts not findable if search route is removed |
| F-02 | `deal_drafts`, `deal_draft_revisions` | v2 only | v2 | no action | Rollback tool `migrate.js rollback-export` (`S/cli/migrate.ts:4,18`) needed only while the old app is the rollback | — | Lost work on rollback |
| F-03 | `Kundendaten` | old UI only (`POST /api/customers`) | React „Kunde suchen“ | decided 2026-12-07: list stays frozen, „Kunde speichern“ dropped (U-156) | — | S | List frozen |
| F-04 | `Submissions` | old dev tool only | nobody | no action | Keep data, drop route | S | — |
| F-05 | `offers` | both (`POST /api/offers`) | both | no action | — | — | — |
| F-06 | `signingrequests` | both | both; old signatures recognised by deal (U-069) | no action | Keep U-069 logic | — | Old signatures not counted |
| F-07 | `emailsends`, `emaillogs`, `postalsends` | both | both (24 h locks) | no action | — | — | — |
| F-08 | `calc_ids`, `arb_ids` | ported D-05/D-08 | same | no action | — | — | — |
| F-09 | `RecordingSession`/`RecordingRequest` collections + Backblaze B2 | old app only (`src/models/Recording.js:44-45`) | old admin | delete | After TTL (31 days) or by hand; B2 bucket | S | Cost / personal data kept |
| F-10 | `useractionlogs` event `configurator_opened` | old UI only | admin log | decision (A2-22) | — | S | — |
| F-11 | v2-only: `offer_sends`, `signing_completions`, `offer_numbers`, `error_events`, `second_offer_creations`, `deal_variant_choices`, Kassenantrag collections | v2 | v2 | no action | Migrations 001–005 applied 2026-11-24 (CUTOVER §1a) | — | — |
| F-12 | Collections without a model (`ProductsHassman`, `PriceHistory`, `ProductHistory`, `TodaysCustomers`, `customers`, `optionalcategories`, `net_*`) | other tools | — | no action | Keep (BACKEND-INVENTORY) | — | — |
| F-13 | `vigor` DB (`products`, `models`) | external scraper | both | no action | — | — | — |
| F-14 | IndexedDB `oc-local` (`drafts`, `history`; `dirty` flag) | `AO/local-store.js:18` (v2 test app only) | React lists/deletes only (`W/features/home/device.ts:6-37`); since 2026-12-04 uploads too (`W/features/home/upload.ts:13`, U-139) | **decision + tool** (tool built; field check per tablet still open) | Upload or open in React (A1-04) | M | **Unsynced offers lost** |
| F-15 | IndexedDB `nt-offline-save-queue` (+ iOS mirror `offline-queue-mirror.json`) | `src/public/OfflineSaveQueue.js:5-6`; `native-bridge.js:25-65` | nobody in React; since 2026-12-07 React uploads queued offers and named drafts (`W/features/home/offline-queue.ts`, `upload.ts:35,52`, U-139, U-150); iOS mirror not read | **decision + tool** (tool built; other kinds only counted) | Drain on every device before removal (same origin `oc.emc2.de` at the switch) | M | **Unsynced saves lost** |
| F-16 | IndexedDB `nt-local-docs` | `src/public/LocalDocsStore.js:17-18` | nobody in React; since 2026-12-07 read and deleted after a named-draft upload, orphans counted (`W/features/home/local-docs.ts`, U-150) | decision | as F-15 | S | Local drafts lost |
| F-17 | IndexedDB `nt-session-recovery` (`current`, `h:<offer>`) | `src/public/session-recovery.js:25-28` | nobody in React; since 2026-12-04 counted only (`W/features/home/session-snapshots.ts`, U-139) | decision | as F-15 | S | Last form state lost |
| F-18 | Caches only (`nt-planning-cache`, `nt-pricing-inputs`, Cache Storage `nt-shell-*`, `oc-rec-queue`, `nt_header_user`, `emc2_admin_token`, sessionStorage `__exportSessionSnapshot`, `nt_resume_save_after_login`) | old UI | — | no action | Optional clean-up script | S | — |
| F-19 | Kept by React: `emc2.theme`, `emc2.mode` (`W/shared/lib/prefs.ts:2,54`), `oc.snapshot.<deal>` (`W/features/offer/model/draft.ts:25`); `konfigurator_state_v1` written for the hand-over (`draft.ts:232`) | — | — | no action (drop `konfigurator_state_v1` with A1-10; done 2026-12-07, no writer left in `W`) | — | S | — |

Migrations: none further identified as required for retirement. `drafts` → `deal_drafts` is optional (F-01).

---

### G. Deployment and operations

| ID | Item | Evidence | Belongs to | Needed before removal | Risk if missed |
|---|---|---|---|---|---|
| G-01 | Fly app of today (`angebotskonfigurator-emc2-v2`, port 3000, 2 GB) | `fly.toml` (root) | old app | End of the rollback window (CUTOVER §4); owner 2026-12-07: stays 4 weeks after the switch, then stopped, not deleted (ADR 044; cost side goes to management as a Vorlage) | Rollback impossible |
| G-02 | Root `Dockerfile` (Node 23, LibreOffice 25.8.7, Puppeteer Chrome) | `Dockerfile:1-40` | old app | as G-01 | — |
| G-03 | Workflow `fly-deploy.yml` (deploys on push to `main`) | `.github/workflows/fly-deploy.yml` | old app | Production served by v2 | Old app redeployed by mistake |
| G-04 | Secrets only the old app reads: `B2_KEY_ID`, `B2_APP_KEY`, `RECORD_USERS` | `src/models/Recording.js`, `src/services/b2.js` (via grep of `process.env`) | old app | Remove from Fly | Unused credentials stay valid |
| G-05 | Adobe `PDF_SERVICES_CLIENT_ID`, `PDF_SERVICES_CLIENT_SECRET` | old `adobe-pdf` route | old app | Remove; revoke at Adobe | Valid credentials at a third party |
| G-06 | `ADMIN_PASSWORD`, `ADMIN_SECRET` (auth fallbacks), `PUPPETEER_EXECUTABLE_PATH`, `PDFJS_DISABLE_WORKER`, `BITRIX_BASE`, `FLY_IMAGE_REF` | `src/**` | old app | Remove | Weak fallback secret survives |
| G-07 | `DEBUG_KALK` | old + `ported/kalkulation.ts:31` | both | Remove with D-05 rewrite | — |
| G-08 | Shared PDF engine `emc2-gotenberg` (`deploy/gotenberg`) | CUTOVER §1a | **shared, keep** | Move `deploy/gotenberg` under `v2/deploy` | PDFs stop |
| G-09 | Domain `oc.emc2.de` → old app; `ocv2.emc2.de` → test app | CUTOVER §1a | switch | Move certificate + DNS; keep `ocv2` as second address (links already sent) | Signing links from the test app break |
| G-10 | iOS shell loads `https://oc.emc2.de`, mirrors the save queue via `native-bridge.js` | `ios/EmC2Konfigurator/WebViewController.swift:24`; `DurabilityMirror.swift` | old UI | Decision: keep shell (loads `/app` after redirect) or retire; mirror becomes dead | iPad app shows old behaviour expectations |
| G-11 | `START_UI` (default `classic`) | `v2/packages/config/src/index.ts:54`; `v2/deploy/fly/app.fly.toml` (test app `react`, :14) | v2 switch | Set `react` in production, then remove | A1-11 |
| G-12 | `SIGNING_UI` (default `classic`) | `config/src/index.ts:58`; `S/modules/signing/routes.ts:918-926`; test app `react` (`app.fly.toml:16`) | v2 switch (owner 2026-12-09: the signing page may go to React with the next deployment) | Set `react`, then remove with C-06 | Customers see old page |
| G-13 | `WEB_PUBLIC_DIR`, `DOCUMENTS_ROOT`, `ASSETS_DIR`, `CONFIGURATOR_DIR` (new 2026-12-07, ADR 042) (point at the legacy layout) | `config/src/index.ts:145-151`; `S/compose.ts:46-49,95` | v2 switch | Replace with v2 paths (C-02, C-11) | — |
| G-14 | Cookie `oc_ui` | `S/modules/web/register.ts:38` | v2 switch | Remove with A1-11 | — |
| G-15 | Cron / scheduled jobs | none in either app | — | — | — |
| G-16 | `v2/deploy/docker-compose.yml` (VPS plan) | CUTOVER D1 | v2 | Check it mounts no `src/` | — |

---

## 3. Proposed removal order (small, independently shippable steps)

| Step | What is deleted / changed | Must be true before | How to verify |
|---|---|---|---|
| 0 | Nothing deleted: build or decide the blocking functions (A2-01…A2-07, A2-12, A2-13, A2-14) and the A2 „unclear“ rows. 2026-12-08: all done except A2-12 (no decision) and the unclear rows A2-25, A2-26, A2-30, A2-32, A2-33 | Owner decisions (section 4) | Each item has a React test or a recorded decision (U-number) |
| 1 | Production: `START_UI=react`, `SIGNING_UI=react` (settings only; reversible) | Step 0 for everything users need daily; staff spot-check on the test app | Bitrix link, `/deal/<id>`, `/`, a signing link on a test deal open React pages |
| 2 | Add access logging to every B2 route (one log line per call) **Closed 2026-12-07: call counter per route and day, ADR 044.** | — | Logs show calls per route (`GET /admin/api/legacy-calls`; meaningful once production runs v2) |
| 3 | Drain device storage: one-time upload of `oc-local`, `nt-offline-save-queue`, `nt-local-docs` (React page or script), or a field check that they are empty. 2026-12-08: the React page exists (U-139, U-150); the field check per tablet is still to do | Step 1 | Every iPad: list empty after the upload |
| 4 | Remove React → old UI links (A1-01…A1-10); unknown step → first step; delete `classic-ui.ts`, `StepInLegacy`, `LegacyLink`, `openInLegacy`. 2026-12-07: done except A1-03 and `classic-ui.ts` (U-153) | Steps 0, 3 | `grep -r "classic\|Legacy" v2/apps/web/src` finds nothing; web tests green |
| 5 | Move runtime files into v2 (C-02, C-03, C-05, C-10, C-11, C-14, C-16); dedicated static mounts `/assets`, `/configurator`. 2026-12-07: mounts built, files not moved (ADR 042) | — | Image builds with no `src/` COPY except during transition; golden + document tests green |
| 6 | Stop serving the old UI: remove SPA fallback to `index.html`, add-ons (`AO/*`), `rewrites.ts`, `/logic/*`, `/pdfjs`, Font Awesome, classic `/login`, `/?classic`, cookie; `/` → `/app`; keep `/?offer=` and `/deal/` redirects; delete `web/ported/public-paths.ts` | Steps 1, 4, 5 | `curl /script.js` → 404; `/` → `/app`; Bitrix link opens React; CI smoke updated (E-19) |
| 7 | Remove the classic signing page and its fallback (C-06, G-12) | Step 1 stable for one signing cycle | Old and new signing links open the React page |
| 8 | Delete old-UI-only routes (B2) with no calls in the step-2 logs for an agreed period | Step 6 | Route list shrinks; contract tests adapted (E-07) |
| 9 | Freeze ported files: replace oracle tests (E-04, E-07, E-09) with recorded fixtures; delete drift guards (E-03, E-05, E-06) and `port-verbatim.mjs` / `port-pricing-core.mjs` | Old app frozen (no more `main` changes) | `vitest run` green without `src/` |
| 10 | Remove dead parts of ported files (D-03 LibreOffice path, D-07, D-13, D-14, routes B2-12…B2-16) | Step 9 | Golden documents unchanged |
| 11 | Retire CI jobs and suites tied to the old app (E-01, E-15, E-16 old part, E-18, E-20, E-21); add React end-to-end + offline suites (E-15, E-16 new) | Step 6 | CI green with new suites only |
| 12 | Retire the old Fly app, `fly.toml`, root `Dockerfile`, `fly-deploy.yml`, old-only secrets (G-01…G-07); revoke Adobe and B2 keys | Rollback window over (owner) | Fly lists one app; secrets list has no old names |
| 13 | Delete `src/`, root `tests/`, root `package.json` dependencies, `docs1/`, maintenance scripts after moving the ones still needed (`scripts/build-referenz-manifest.mjs`, `buildBadoluxModel.js`, `buildCleverbadCatalog.mjs`, `seed*.js`, `createUser.mjs`, `add-product.mjs`) | Steps 5, 9, 12 | Fresh clone builds and tests v2 alone |
| 14 | Clean rewrites of the frozen ports, one per PR, in order S → L (D-14, D-11, D-04, D-10, D-01/02, D-06, D-09, D-05, D-08, D-12, D-03, D-19) | Step 9 | Golden tests identical per PR |

---

## 4. Open questions for the owner

| # | Question | Rows |
|---|---|---|
| 1 | Must the React app work **offline** like today's (save on the device, sync later, start without signal, offline price and planning)? Or is „online only, with a local snapshot“ accepted? **Answered 2026-12-04 (ADR 041): safety net only, no full offline.** | A2-01…A2-05, E-16 |
| 2 | How are unsynced offers on the iPads collected before the switch: upload tool, or a field check per device? **Answered: upload page built (U-139, U-150), the office checks each tablet; the check itself is still to do.** | A1-04, F-14…F-17 |
| 3 | Is the office list „Pflegekassenanträge per emc2“ (with CSV) still used? Replace by the new Kassenantrag flow, rebuild, or drop? **Answered 2026-12-09: dropped.** | A2-12 |
| 4 | Kosten „Bearbeiten“ per position (U-014) and „An Planung übergeben“ (P7-5): rebuild in React (both were accepted)? **Done 2026-12-04: both built (U-135, U-136).** | A2-06, A2-07 |
| 5 | Old Hassmann page and Best Product Finder: drop (only legacy offers) or rebuild? **Answered 2026-12-07: dropped, rows read-only (U-154).** | A2-13, B2-10 |
| 6 | „Kunde speichern“ (customer list): rebuild or drop? **Answered 2026-12-07: dropped (U-156).** | A2-14, F-03 |
| 7 | Old drafts (`drafts`): import into the new per-deal drafts, or keep as a read-only archive? **Answered 2026-12-07: read-only archive (U-156).** | F-01 |
| 8 | How long does the old Fly app stay as the way back after the switch? **Answered 2026-12-07: 4 weeks, then stopped, not deleted (ADR 044); cost side as a Vorlage for the management.** | G-01…G-03 |
| 9 | Developer tools and the manual signing link: needed for admins, or dropped? **Answered 2026-12-07: dropped except „Payload kopieren“ (U-155).** | A2-20, A2-21, A2-28 |
| 10 | iOS shell: keep (it will open the React app) or retire? (still open 2026-12-08) | G-10 |

---

## 5. What I could not verify

- **Database contents** (no database access): offers/drafts with an `offerType` outside the seven types (A1-03); offers with old Hassmann positions (A2-13); old-UI-only events in `useractionlogs`; whether `Kundendaten` grows today.
- **Devices**: whether any iPad holds unsynced data in `oc-local` / `nt-*` stores (F-14…F-17), and how the iOS shell behaves after the redirect to `/app`.
- **Production settings**: real Fly secrets of both apps (only names read from code); whether `BU_SHOW_DA_HASSMANN` is on in production.
- **External callers**: who calls `/api/arbeitsbericht/external/pdf` and the cart routes; no access logs.
- **Behaviour in a browser**: nothing was run; session expiry (A2-24), offline behaviour (A2-01) and the „partly“ flags of Kundendaten, Optional and Wandverkleidung are judged from code only.
- **Reading depth**: `script.js` was read in four slices by separate readers; lines 20602–25320 and 28866–31230 (step logic and catalog helpers) were scanned rather than read line by line. U-119 (A3-13) was taken from a slice reading and not re-checked.
- **Exact line numbers in `index.html`** come from the slice readings; spot checks matched, not every one was re-opened.
- **Re-check 2026-12-08** read code only: the route counts of B1 were not re-run (`route-parity.mjs`), line numbers of unchanged rows were not refreshed, and none of the newly built functions was tried in a browser or on an iPad.
