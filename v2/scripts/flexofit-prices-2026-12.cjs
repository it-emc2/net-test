// Flexofit price list „Stand 01.12.2026“ (owner work order 2026-12-11, point 6a): sets the new net
// purchase prices of exactly the articles listed below in the catalog (collection "Products", the
// model `Product` of apps/server/src/platform/models/catalog.ts and src/models/Product.js).
//
//   MONGODB_URI=… MONGODB_DB=… node v2/scripts/flexofit-prices-2026-12.cjs           # dry run: prints only
//   MONGODB_URI=… MONGODB_DB=… node v2/scripts/flexofit-prices-2026-12.cjs --apply   # writes, then reads back
//
// Rules:
//  - only products with source "flexofit" and one of the listed productIds; only the field `price`
//  - dry run (default) prints `productId  old  new  current  state` per article and writes nothing
//  - --apply refuses (writes NOTHING, exit 1) when any article is missing, appears twice, or has a
//    current price that is neither the expected old nor the new price; an article already at the new
//    price is left as it is. Each write is conditional on the old price (no lost update).
//  - afterwards the prices are read back and printed; exit 1 if any is not the new price
// 77 articles. Already written to the live database once (2026-12-11, owner's go): a run there
// shows every article as „already new“ and writes nothing.
// Sent offers keep their prices (they carry them in their own lines). scripts/seedFlexofit.js holds
// the same new prices for a fresh seed.
const { MongoClient } = require("mongodb");

/** [productId, old price, new price] — net EUR */
const CHANGES = [
  // Stahlrohr 35mm
  ...["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "12", "13", "14"].map((n) => [`FF_${n}`, 21, 21.5]),
  ["FF_18", 23.5, 24],
  ...["90", "91", "92", "93", "94", "95"].map((n) => [`FF_${n}`, 23, 23.5]),
  // Handlaufhalter / Wandabschlussbogen / Flexo-Gelenk innen
  ...["02", "03", "04", "06", "10"].map((n) => [`FF_H${n}`, 13, 13.5]),
  ...["05", "09", "11"].map((n) => [`FF_H${n}`, 15, 15.5]),
  ...["02", "03", "04", "06", "10"].map((n) => [`FF_W${n}`, 20, 20.5]),
  ...["05", "09", "11"].map((n) => [`FF_W${n}`, 23, 23.5]),
  ...["02", "03", "04", "06", "10"].map((n) => [`FF_F${n}`, 25.5, 26]),
  ...["05", "09", "11"].map((n) => [`FF_F${n}`, 27, 27.5]),
  // Aluminiumrohr 35mm
  ...["50", "53", "55", "71", "72", "73", "74", "85"].map((n) => [`FF_${n}`, 31.25, 32]),
  ...["59", "66"].map((n) => [`FF_${n}`, 29.5, 32]),
  ...["51", "52", "54", "56", "57", "60", "61", "62", "64", "75", "76", "77", "83", "84"].map((n) => [`FF_${n}`, 29.5, 30]),
  ["FF_65", 29, 30],
  // Edelstahl (FF_S0001 deliberately NOT here: the list says 42, the app holds 95 for
  // „Wandanschluss schräg … mit Kugel“ — open question, unchanged)
  ["FF_E27", 20.5, 21],
  ["FF_E28", 21.5, 22],
  ["FF_E29", 23.5, 24],
  ["FF_E30", 26, 26.5],
  ["FF_KE04B", 22, 24],
  ["FF_H07", 22, 23],
  ["FF_W07", 30, 31],
  ["FF_F07", 35, 36],
];

const SOURCE = "flexofit";
const same = (a, b) => typeof a === "number" && Math.abs(a - b) < 1e-9;
const eur = (v) => (typeof v === "number" ? v.toFixed(2).replace(".", ",") : String(v));
const pad = (s, n) => String(s).padEnd(n);

async function main() {
  const apply = process.argv.slice(2).includes("--apply");
  const unknown = process.argv.slice(2).filter((a) => a !== "--apply");
  if (unknown.length) { console.error(`unknown argument(s): ${unknown.join(" ")} (only --apply)`); process.exit(2); }
  const uri = process.env.MONGODB_URI, dbName = process.env.MONGODB_DB;
  if (!uri || !dbName) { console.error("MONGODB_URI and MONGODB_DB must be set"); process.exit(2); }
  const ids = CHANGES.map(([id]) => id);
  if (new Set(ids).size !== ids.length) throw new Error("duplicate productId in CHANGES");

  const client = new MongoClient(uri);
  await client.connect();
  try {
    const col = client.db(dbName).collection("Products");
    const read = async () => {
      const docs = await col.find({ source: SOURCE, productId: { $in: ids } }, { projection: { _id: 0, productId: 1, price: 1 } }).toArray();
      const by = new Map();
      for (const d of docs) by.set(d.productId, [...(by.get(d.productId) || []), d]);
      return by;
    };

    const before = await read();
    const plan = CHANGES.map(([id, oldP, newP]) => {
      const docs = before.get(id) || [];
      const cur = docs.length === 1 ? docs[0].price : undefined;
      const state = docs.length === 0 ? "MISSING" : docs.length > 1 ? "DUPLICATE" : same(cur, oldP) ? "change" : same(cur, newP) ? "already new" : "UNEXPECTED";
      return { id, oldP, newP, cur, state };
    });
    console.log(`${apply ? "APPLY" : "DRY RUN"} · database ${dbName} · collection Products · source "${SOURCE}" · ${CHANGES.length} articles`);
    console.log(`${pad("productId", 10)} ${pad("old", 7)} ${pad("new", 7)} ${pad("current", 8)} state`);
    for (const p of plan) console.log(`${pad(p.id, 10)} ${pad(eur(p.oldP), 7)} ${pad(eur(p.newP), 7)} ${pad(p.cur === undefined ? "-" : eur(p.cur), 8)} ${p.state}`);
    const bad = plan.filter((p) => !["change", "already new"].includes(p.state));
    const todo = plan.filter((p) => p.state === "change");
    console.log(`\n${todo.length} to change, ${plan.length - todo.length - bad.length} already new, ${bad.length} refused`);

    if (!apply) { console.log("dry run: nothing written (add --apply to write)"); return; }
    if (bad.length) { console.error(`refused: ${bad.map((p) => `${p.id} (${p.state})`).join(", ")} — nothing written`); process.exitCode = 1; return; }

    let written = 0;
    for (const p of todo) {
      const r = await col.updateOne({ source: SOURCE, productId: p.id, price: p.oldP }, { $set: { price: p.newP } });
      written += r.modifiedCount;
      if (r.modifiedCount !== 1) console.error(`${p.id}: not written (price changed meanwhile?)`);
    }
    console.log(`written: ${written}`);

    const after = await read();
    console.log("\nread back:");
    let wrong = 0;
    for (const [id, , newP] of CHANGES) {
      const docs = after.get(id) || [], cur = docs.length === 1 ? docs[0].price : undefined, ok = same(cur, newP);
      if (!ok) wrong++;
      console.log(`${pad(id, 10)} ${pad(cur === undefined ? "-" : eur(cur), 8)} ${ok ? "ok" : `EXPECTED ${eur(newP)}`}`);
    }
    console.log(wrong ? `\n${wrong} article(s) not at the new price` : `\nall ${CHANGES.length} articles at the new price`);
    if (wrong) process.exitCode = 1;
  } finally {
    await client.close();
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
