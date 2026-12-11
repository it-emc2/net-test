// Badolux-Duschwanne: Unterbau statt Stelzlager (management order 2026-12-11). Creates the two
// articles the pricing bills per Badolux tray (pricing-core BADOLUX_BASE) in the catalog
// (collection "Products", the model `Product` of apps/server/src/platform/models/catalog.ts and
// src/models/Product.js).
//
//   MONGODB_URI=… MONGODB_DB=… node v2/scripts/badolux-unterbau-products-2026-12.cjs           # dry run: prints only
//   MONGODB_URI=… MONGODB_DB=… node v2/scripts/badolux-unterbau-products-2026-12.cjs --apply   # inserts, then reads back
//
// Rules:
//  - inserts an article only when NO product with its productId exists (any source); an existing
//    one is never changed — its fields are printed so a differing price/name is visible
//  - fields as the existing documents have them: productId, name, price (net EUR), source,
//    widthCm, heightCm, lengthCm, createdAt, updatedAt; source "HausWerk.shop"
//  - afterwards both articles are read back and printed; exit 1 if one is missing
// Until this has run, the pricing bills the same prices from its built-in fallback and logs an
// error per calculation ("… missing in Products"), instead of 0 €.
const { MongoClient } = require("mongodb");

const SOURCE = "HausWerk.shop";
/** keep in step with BADOLUX_BASE in src/logic/pricing-core.js and v2/packages/pricing/src/core.ts */
const ARTICLES = [
  { productId: "XPS-KF300-20", name: "Jackodur KF 300 GL 035 XPS-Platte 20 mm, gefiniert", price: 4.24 },
  { productId: "SOUDAL-2K-400", name: "SOUDAL Soudafoam 2K Schnellschaum 400 ml", price: 5.18 },
];

const eur = (v) => (typeof v === "number" ? v.toFixed(2).replace(".", ",") : String(v));
const pad = (s, n) => String(s).padEnd(n);

async function main() {
  const apply = process.argv.slice(2).includes("--apply");
  const unknown = process.argv.slice(2).filter((a) => a !== "--apply");
  if (unknown.length) { console.error(`unknown argument(s): ${unknown.join(" ")} (only --apply)`); process.exit(2); }
  const uri = process.env.MONGODB_URI, dbName = process.env.MONGODB_DB;
  if (!uri || !dbName) { console.error("MONGODB_URI and MONGODB_DB must be set"); process.exit(2); }
  const ids = ARTICLES.map((a) => a.productId);

  const client = new MongoClient(uri);
  await client.connect();
  try {
    const col = client.db(dbName).collection("Products");
    const read = () => col.find({ productId: { $in: ids } }, { projection: { _id: 0, productId: 1, name: 1, price: 1, source: 1 } }).toArray();

    const before = await read();
    console.log(`${apply ? "APPLY" : "DRY RUN"} · database ${dbName} · collection Products · ${ARTICLES.length} articles`);
    const todo = [];
    for (const a of ARTICLES) {
      const have = before.filter((d) => d.productId === a.productId);
      if (have.length) {
        for (const d of have) console.log(`${pad(a.productId, 14)} exists: ${eur(d.price)} € · ${d.name} · source ${d.source ?? "-"}${Number(d.price) !== a.price ? `  (expected ${eur(a.price)} € — NOT changed)` : ""}`);
      } else {
        console.log(`${pad(a.productId, 14)} ${apply ? "insert" : "would insert"}: ${eur(a.price)} € · ${a.name} · source ${SOURCE}`);
        todo.push(a);
      }
    }
    if (!apply) { console.log(`\ndry run: nothing written, ${todo.length} to insert (add --apply to write)`); return; }

    const now = new Date();
    let written = 0;
    for (const a of todo) {
      // upsert with $setOnInsert: never touches a document someone created in the meantime
      const r = await col.updateOne(
        { productId: a.productId },
        { $setOnInsert: { productId: a.productId, name: a.name, price: a.price, source: SOURCE, widthCm: null, heightCm: null, lengthCm: null, createdAt: now, updatedAt: now } },
        { upsert: true },
      );
      written += r.upsertedCount;
    }
    console.log(`\ninserted: ${written}`);

    const after = await read();
    console.log("\nread back:");
    let missing = 0;
    for (const a of ARTICLES) {
      const d = after.find((x) => x.productId === a.productId);
      if (!d) missing++;
      console.log(`${pad(a.productId, 14)} ${d ? `${eur(d.price)} € · ${d.name} · source ${d.source}` : "MISSING"}`);
    }
    if (missing) process.exitCode = 1;
  } finally {
    await client.close();
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
