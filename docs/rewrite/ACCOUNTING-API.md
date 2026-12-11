# Accounting API v1 (read-only)

For the accounting agent, so it no longer reads offers out of PDFs. Decision: ADR 047.
Code: `v2/apps/server/src/modules/accounting/`.

**Rule:** every amount is an integer in **cents**, exactly the value the offer PDF prints.
A wrong number is worse than a missing one: what cannot be given exactly is `null`, next to it a
`…_null_reason: { reason, detail }`.

## Access

| Item | Rule |
|---|---|
| Key | env `ACCOUNTING_API_KEY`; not set → `503 not_configured` |
| Header | `Authorization: Bearer <key>` or `X-API-Key: <key>` (two different keys → 401) |
| Query string | a key there (`apiKey`, `key`, `token`, `access_token`, `auth`, …) is refused with 401, even with a valid header |
| Other keys | `EXTERNAL_API_KEY` does not open these routes; this key opens nothing else |
| Log | both headers redacted; every request lands in `accounting_reads` (who = key name, at, route, offer number / deal id, status, result code) |

## Routes (all `GET`, prefix `/api/accounting/v1`)

| Route | Purpose |
|---|---|
| `/offers?deal_id=<digits>` | list_offers: every offer number of a deal, newest first |
| `/offers?customer=<2–100 chars>&from=YYYY-MM-DD&to=YYYY-MM-DD` | search_offers: name / company match, date range in Berlin days (sent date, else created date); max 50 rows, `truncated` says if cut |
| `/offers/:offerNumber` | get_offer: status, dates, finality, lineage, documents, totals, positions |
| `/offers/:offerNumber/calculation` | labour / ancillary / material split (BU-like types) |
| `/offers/:offerNumber/financing` | payer, Kasse share, payment term, down payment (BU-like types) |
| `/offers/:offerNumber/files/:fileId` | a PDF listed in `documents[]` (signed offer, sent offer) |

Optional on the three offer routes: `version_id=<sendId | offer:<nr>>`, `require_final=1` (→ `409 not_final` unless final). Unknown parameters → `400 invalid_request`.

## Versions and sources

| Field | Meaning |
|---|---|
| `version_id` | `sendId` of the newest successful send record that holds frozen pricing; else `offer:<nr>` |
| `source` | `send_record` or `stored_offer` |
| `version_ids` (lists) | all versions of the number, newest first |

Signing records carry no price; on-site / signlink hand-overs use the price frozen into the stored offer. Nothing is recomputed from today's products or rates.

## get_offer fields

| Field | Unit / values |
|---|---|
| `status` | `draft` · `sent` · `signed` |
| `final`, `final_reason` | `true` only if signed in the app and no newer number of the same variant was signed; reasons `signed_in_app`, `not_signed_in_app`, `newer_version_signed` |
| `dates` | `offer_date` (YYYY-MM-DD as printed), `created_at`, `sent_at`, `signed_at` (ISO UTC) |
| `replaces[]`, `replaced_by` | older / next offer numbers of the same deal variant (send records + the variant's current number); empty plus a `notes` entry when there is no variant link |
| `documents[]` | `role` (signed / offer), `filename`, `sha256`, `size`, `url` (route of this API) |
| `amount_period` | `once` (BU-like) · `month` (AH) |
| `totals` | `net_cents`, `vat_cents`, `gross_cents`, `vat_rate` |
| `positions[]` | `level: position` = printed rows 001/002/003/004 (AH: 1., 2., …); `level: line` = detail lines under `parent_pos` |
| `positions[].kind` | `service` · `material` · `ancillary` (vehicle, machines/tools, Beräumung, km — by engine key) · `aktion` · `bonus_discount` |
| `positions[]` amounts | `quantity`, `unit`, `unit_price_net_cents`, `total_net_cents` — only from numeric engine fields, never parsed from labels (`null` if the engine has none) |
| `price_basis` | `offer_net` (printed row) · `billing_net` (service line) · `material_line_net` (material line) |

The printed rows add up to `totals.net_cents`.

## calculation fields

Same split as the Kalkulation page „Selbstzahler – Arbeitskostenanteil“. **Labour amounts are billing rates (Verrechnungssätze), not wage cost.**

| Field | Unit |
|---|---|
| `employees[]` | per employee: `hours_on_site`, `hours_travel`, rates and amounts in cents |
| `hours` | totals in hours |
| `labour` | `total_net_cents`, `on_site_net_cents`, `travel_net_cents`, `total_gross_cents` |
| `ancillary` | `vehicle_net_cents`, `machines_tools_net_cents`, `site_clearance_net_cents`, `km_net_cents`, `total_net_cents` |
| `material` | `net_cents`, `markup_rate` (fraction), `markup_base_net_cents`, `markup_net_cents`, `incl_markup_net_cents` |
| `bonus_gratis_net_cents`, `rabatt_net_cents`, `net_cents` | cents |

## financing fields

| Field | Unit / values |
|---|---|
| `payer` | `Kassenkunde` · `Selbstzahler` |
| `kasse_share_requested_cents`, `kasse_share_printed_cents`, `self_pay_gross_cents`, `total_gross_cents` | cents |
| `payment_term` | `{ code, label (as printed), source }`; source `online_signature` · `fixed_below_threshold` · `unknown` |
| codes | `sz_20`, `sz_30_skonto_1`, `sz_40_skonto_2`, `kk_flexibel_50`, `kk_sparen_100_skonto_2`, `kk_100_sofort`, `unknown` |
| `down_payment` | `computed: true`, `percent`, `basis_gross_cents`, `amount_gross_cents`, `skonto_percent`, `skonto_cents`, `due_gross_cents`, `formula` (amount = round(basis × %); skonto = round(amount × %); due = amount − skonto) |

## Nulls and refusals

| Where | Value | Reason | Why |
|---|---|---|---|
| totals / positions | `null` | `hand_edited_document` | sent as a hand-edited Word file; the PDF may differ from the stored price |
| AH totals / positions | `null` | `not_verifiable` | recomputed AH amount ≠ the total stored at send time, or no stored total |
| AH totals / positions | `null` | `no_amount_printed` | no priced service; the document prints no amount |
| AH totals / positions | `null` | `payload_not_stored` | the send record holds no offer |
| `employees` | `null` | `not_stored` | old offer without `timeBreakdown`; not backfilled with today's rates |
| `kasse_share_approved_cents`, `beihilfe` | `null` | `not_in_app` | the app does not record them |
| `payment_term` | `null` | `no_self_pay` | Kassenkunde without Eigenanteil: no term printed |
| `payment_term` | `unknown` | `not_signed_online`, `conflicting_signatures` | choice not recorded (paper) or contradicting signatures |
| `down_payment` | `null` | `basis_ambiguous` | Selbstzahler offer with a Zuschuss line |
| `financing` | `null` | `hand_edited_document` | as above |

Below-threshold rule for unsigned Kassenkunde offers uses the **current** `KK_PAYMENT_THRESHOLD` (`kk_payment_threshold_current_cents`).

## Errors

`{ "error": { "code", "message" } }` — never an empty 200.

| Code | HTTP |
|---|---|
| `invalid_request` | 400 |
| `access_denied` | 401 |
| `not_found` | 404 |
| `not_final` | 409 (only with `require_final=1`) |
| `unsupported_offer_type` | 422 (hms, wd, …; AH calculation / financing) |
| `pricing_not_stored` | 422 (stored offer without price) |
| `not_configured` | 503 |
