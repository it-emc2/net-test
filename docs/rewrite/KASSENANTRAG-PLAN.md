# Kassenantrag vor Ort — plan (draft for decision, 2026-11-30)

Status: **proposal, nothing built.** Mock: `docs/rewrite/mocks/kassenantrag-mock.html`.
Source: Bitrix task 45556, the earlier build prompt (`~/Downloads/kassenantrag-build-prompt.md`, context only), owner's notes of 2026-11-30.

## 1. Fixed by the owner (2026-11-30)

| # | Rule |
|---|---|
| 1 | Nothing goes to the Pflegekasse from the customer's home. Everything goes to the office, which checks and sends. |
| 2 | The office does not use OC for this (for now). It must be able to send from what lands in Bitrix. |
| 3 | The questions live in Kundendaten as a module that is switched on („Antrag vor Ort“). Badumbau first. |
| 4 | Nothing may block or slow today's flow. Missing answers are allowed; the office is told what is missing. |
| 5 | The application should carry evidence like the competition's: entry height before → after, a sketch of the bath area (magicplan), photos. |

## 2. The idea in one paragraph

The rep answers **three short things**; the app knows the rest from the offer. On signing, the app builds an **Antragsmappe** (one PDF: letter draft + evidence sheet) and files it in the Bitrix deal with a **task for the office** that says what is complete, what is missing, where to send it and with which text. The office sends as it does today.

## 3. What the rep does (Kundendaten, Kassenkunde, Badumbau)

Switch „Antrag an die Pflegekasse vorbereiten“ (subtext: „geht ans Büro, nicht an die Kasse“). Off: nothing changes. On: one card.

| Block | Asked | Effort |
|---|---|---|
| A. Was fällt heute schwer? | chips, several possible, + own point | 2–3 taps |
| B. Einstieg heute | one number in cm, quick picks 45 / 50 / 55 / 60 | 1 tap |
| C. Bilder | photo of the bath today (camera), magicplan sketch (file) | optional |
| Kasse | picked from the list (suggestions while typing); Versichertennummer and Geburtsdatum as optional fields („falls zur Hand“) | as today + 2 optional fields |

Every block may stay empty. A small status line shows „2 von 3 Angaben“; the Angebotscheck lists it as a hint, never as an error.

## 4. What the app fills by itself

| Content of the application | Taken from |
|---|---|
| Entry height after the work | the chosen tray: Badolux 2,6 cm, Slate 3 cm (catalogue) |
| Measures | the offer's work lines |
| What is added (Haltegriff, Sitz, floor) | the offer's products |
| Bathtub → shower or shower → shower | the offer's work items |
| Wohnsituation, landlord's consent | Kundendaten (already asked) |
| Pflegegrad, second person | Kundendaten (already asked) |
| Aim of the measure | default „häusliche Pflege wird erheblich erleichtert“ |
| Reason text | built from blocks A and B with fixed sentence parts, plus the standard § 40 sentence; no AI call |
| Before/after drawing | drawn by the app from the two heights |

## 5. The Antragsmappe (PDF)

1. **Letter draft** to the Kasse (DIN 5008, address in the window), text as in the build prompt §6.
2. **Evidence sheet**: before/after drawing with both heights, the reason, photos, magicplan sketch, what the customer said is hard today.
3. Signed Vollmacht, Abtretungserklärung and Angebot stay separate files, as today.

## 6. What the office gets (Bitrix, no OC needed)

| Part | Content |
|---|---|
| Timeline comment on the deal | the Antragsmappe and the signed documents attached |
| Task for the office | title „Antrag Pflegekasse: <customer> (<Kasse>) – <offer>“, linked to the deal, due next working day 17:00 |
| In the task | „Vollständig“ or „Es fehlt: …“ · how this Kasse wants it (e-mail address / post address) · link to the Kasse's own form if it has one · subject and mail text ready to copy |
| Deal stage | not moved by the app |

Trigger: **the completed signature** (on site or later remotely), because only then Vollmacht and Abtretung exist. Switch off or not signed: nothing is created.

## 7. Phases

| Phase | Content | Depends on |
|---|---|---|
| 1 | Kassen list + picker · module in Kundendaten · reason text · drawing · Antragsmappe · filing + office task · list of gaps | decisions in §8 |
| 2 | Official forms of the largest Kassen prefilled (Barmer, IKK classic, Bahn-BKK, KKH; then the AOK forms) | phase 1 in use; clean form templates |
| 3 | magicplan sketch fetched automatically instead of uploaded · sending from OC for the office | magicplan export/API to be checked; office wants it |

Badewannentür follows Badumbau with the same module. Two insured persons: phase 1 builds the application for the main person and names the second in the task.

## 8. Decisions needed

| # | Question | Recommendation |
|---|---|---|
| 1 | When does the package go to the office? | On the completed signature (automatic) |
| 2 | Who gets the task? | Controlling (Bitrix user 248), SW as observer — to confirm |
| 3 | Letter or the Kasse's own form? | Phase 1: letter + link to the form in the task; phase 2: forms prefilled |
| 4 | How does the magicplan sketch reach OC today? | Phase 1: the rep exports the PDF/image and uploads it; automatic later |
| 5 | Versichertennummer and Geburtsdatum in Badumbau? | Add as optional fields in the module |
| 6 | Customer's consent for photos and health details in the application | One sentence on the card, wording from Finance/Legal |
| 7 | Chip list „Was fällt schwer?“ | Start with the nine from the build prompt, editable in the admin area |

## 9. Risks

- **Data protection:** health details and photos of the home are special data; they are stored in OC and Bitrix. Needs the consent sentence (decision 6) before go-live.
- **Bitrix webhook** needs the `task` scope besides `crm`.
- **Quality of the generated reason:** fixed sentence parts read stiffly with unusual combinations; the office edits the letter before sending, as today.
- **Old view:** the module exists only in the React app.

## 10. Timeline (proposal)

| Step | Who | Until | Buffer |
|---|---|---|---|
| Decisions §8 | owner | Wed 02.12.2026 | — |
| Build phase 1, PR, test app | IT | Tue 08.12.2026 | 2 working days → Thu 10.12. |
| Test run with a test customer, redirect inbox | owner + TR | Fri 11.12.2026 | — |
| Office walk-through of the task and the package | owner + Controlling | Mon 14.12.2026 | — |

---

## 11. Decided by the owner (2026-11-30, second round)

| # | Decision |
|---|---|
| 1 | The package and the task are created automatically in two cases, never twice for a deal: (a) the on-site signature in OC is complete; (b) a deal reaches the stage „[VI] Antrag an Kasse stellen“ (`C38:UC_ON3GS1`) another way — e.g. the customer returns the signed offer by post, the office scans it and an automation moves the deal. |
| 2 | Task: responsible Controlling (Bitrix user 248); observers SW (6) and HP (2586). |
| 3 | Phase 1 the letter plus a link to the Kasse's own form in the task; prefilled forms are phase 2. |
| 4 | magicplan: the plan always shows the bathroom **as it is today** — nobody redraws it with the new fittings. It is the „Bestand“ evidence; the „after“ is the app's own drawing. The sync to the web is unreliable and the export button often does nothing, so phase 1 does not depend on it: the rep may upload a sketch, and the task carries the deal's magicplan link (deal fields „MagicPlan Link“ `UF_CRM_1789651509769`, „Magicplan-Link“ `UF_CRM_1781085449077`) so the office can open the plan. |
| 5 | Versichertennummer and Geburtsdatum: optional fields on the card. |
| 6 | Consent sentence on the card; final wording from Finance/Legal before go-live (a draft sentence is built in and marked as such). |
| 7 | Chips: the nine of the build prompt to start; an own point typed by a rep is added to the shared list; the list is edited (and entries removed) in the admin area. |

## 12. How case (b) reaches the app

Recommendation: **a Bitrix automation rule on the stage calls the app directly** (one hop; the app holds the offer and builds the package). n8n only if the rule cannot call the app's address with its key. The app answers idempotently: one record per deal (`kassenantraege`, unique deal number), so the call that follows an on-site signature a few seconds later finds the record and does nothing.

- Endpoint: `POST /api/external/kassenantrag/deal/:dealId`, protected like the app's other external calls.
- It checks the deal's stage itself (`crm.deal.get`, stage only), finds the newest Badumbau offer of a Kassenkunde for that deal, and files the package.
- No such offer in OC: nothing is created; the answer says so.
- **Setting up the rule in Bitrix is a change in Bitrix and stays with the owner** (IT delivers the address and the steps).

## 13. Safety switches (test app first)

| Setting | Effect | Test app |
|---|---|---|
| `KASSENANTRAG` = `on` | the card and both triggers exist; anything else: feature absent | on |
| `KASSENANTRAG_TASK_RESPONSIBLE` | who gets the task instead of Controlling | not set on the test app since 2026-12-07 (owner): tasks go to Controlling (248), observers SW and HP. Before: HP (2586), so the office got no test tasks |

The server's Bitrix access already holds the `task` right (checked 2026-11-30).

## 14. Stored data

- In the offer, top level (outside Kundendaten, so it reaches no document, price, customer record or customer copy): `kassenantrag = { on, hard: string[], entryBeforeCm, consent, files: [{ id, kind: "photo" | "sketch", name }] }`.
- Pictures: collection `kassenantrag_files` (v2 only), reduced in the browser before upload.
- One record per deal: collection `kassenantraege` — deal, offer, trigger, gaps, task id, when.
- Chip list: in the app's configuration, edited in the admin area.

---

## 15. Final decisions (owner, 2026-11-30, third round) — these override sections 3, 8 and 11 where they differ

| Topic | Decision |
|---|---|
| What is created | Two things per deal, once: the Antragsmappe in the deal's timeline and the task for the office. |
| Who gets it | Every Badumbau deal of a Kassenkunde that is signed on site or reaches „[VI] Antrag an Kasse stellen“ — also when the rep never switched the card on. Then the package is the letter with the standard reason, and the task lists what is missing. |
| Signed on paper (case b) | The customer may have signed a changed offer and returned only the last page. The app takes the newest Badumbau offer of a Kassenkunde for the deal, names its number in the task and asks the office to check that it is the signed one. Mostly the tray is the same. |
| magicplan | No screenshot and no upload by the rep (too much work on site). The plans are built by the owner's own n8n automation, which stores the shareable link in the deal; the iPad is synced every morning. Phase 1: the task carries the deal's magicplan link, or says that it follows after the sync. Later: n8n hands the sketch to the app or the deal automatically. |
| Pictures on the card | Only an optional photo of the bath today (one tap, camera). No sketch upload. |
| Entry height today | Typed by the rep, optional; missing → listed for the office. (Whether the plan holds this height is not settled.) |
| Own point | Used in this application at once; joins the shared chip list only after it is confirmed in the admin area. |
| Consent sentence | Draft: „Ich bin einverstanden, dass meine Angaben und Fotos für den Antrag bei meiner Pflegekasse verwendet werden.“ Finance/Legal confirms before go-live. |
| Trigger for case b | One Bitrix automation rule on the stage calls the app (set up by the owner; IT delivers address and steps). The app's one-record-per-deal rule prevents doubles. |
| Build | Not started. Waits for the owner's explicit go. |

## 16. Addition (owner, 2026-11-30, after reading Bitrix task 44562)

Why: rejections are rising with two recurring reasons — „a level shower already exists“ and „care is not considerably eased“ — and the office says the information is missing in the deal.

| New on the card (one tap each) | Stored | Effect |
|---|---|---|
| „Wer hilft heute beim Waschen?“ niemand / Angehörige / Pflegedienst | `kassenantrag.helper` | one sentence on the care situation in the reason |
| „Was ist schon vorhanden?“ ebenerdige Dusche / Haltegriffe / Wannenlift / nichts davon | `kassenantrag.existing` | level shower: a sentence that it is not sufficient, with a marker for the office to complete, and an entry in the list of gaps |

The reason always ends with one sentence that separates the measure from a modernisation.

Later, not in this build: a role „Büro“ with a page „Kassenanträge“ in the same app, reading the stages live from Bitrix (no second status, no sync) — recommended as the step after phase 1; SW to agree.
