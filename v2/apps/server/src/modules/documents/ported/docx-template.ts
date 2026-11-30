// @ts-nocheck
// GENERATED copy of src/routes/docx-template.js with 15 import/runtime rewrites (see v2/scripts/port-verbatim.mjs) — do not edit. Re-port: node v2/scripts/port-verbatim.mjs
// Drift guard: apps/server/test/verbatim-ports.test.ts
/* eslint-disable no-control-regex */
/* eslint-disable no-undef */
/* eslint-disable no-unused-vars */
import express from "../shims/express.js";
import { docsRoot, docsLog, pdfEngine } from "../shims/runtime.js";
import fs from "fs/promises";
import fsSync from "fs";
import path from "path";
import os from "os";
import { spawn } from "child_process";
import { randomBytes } from "crypto";
import dayjs from "dayjs";
import PizZip from "pizzip";
import Docxtemplater from "docxtemplater";
import { SUPPLIER_QUALITY, lineSupplierCode } from "@oc/pricing";
import ImageModule from "docxtemplater-image-module-free";

import ProductModel from "../shims/product-model.js";
import User from "../shims/user-model.js";
import pricingFactory from "../shims/pricing.js";
import cfg from "../shims/config.js";
import { buildAhOfferDataFor } from "../ah-offer-data.js";
import { replaceTextInDocx, wordingRules } from "./docx-text-replace.js";


// ============================
// INTERNAL SIGNATURE MAPPING
// ============================

const INTERNAL_SIGNATURES = {
  "t.raithel": "Unterschrift1.png",
  "s.wolfrum": "Unterschrift2.png",
  "a.beispiel": "Unterschrift3.png",
};

export const router = express.Router();


// ===========================
// DOCX static word blocklist (backend-enforced)
// Edit this array to add/remove blocked words or phrases.
// Matching is case-insensitive and removes the matched text from rendered DOCX data.
// ===========================
const STATIC_DOCX_WORD_BLOCKLIST = [
  // 'foo',
  // 'bar phrase',
  'Plattenlager',
  'für Terrassenplatten',
  'Ramsauer',
];

// Brand names to strip from product names in document exports.
// Add/remove brand names here to control what appears in PDFs and DOCX files.
const BRAND_NAMES_STRIP = [
  'Vigour',
  'TRINNITY',
  'winwall', // supplier shows as its Kürzel (WV-WW) in the category heading
];

function stripBrandNames(text) {
  let result = String(text || '');
  for (const brand of BRAND_NAMES_STRIP) {
    const escaped = escapeRegExpDocx(brand);
    result = result.replace(new RegExp(`\\b${escaped}\\b`, 'gi'), '');
  }
  return result.replace(/\s{2,}/g, ' ').trim();
}

// User wording rules + reworded single positions (Kosten page), matched against the text
// as this document prints it.
export const offerWordingRules = (overrides) => wordingRules(overrides, stripBrandNames);

function escapeRegExpDocx(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function sanitizeDocxStringByBlocklist(input, words) {
  if (typeof input !== 'string' || !input) return input;
  const list = Array.isArray(words)
    ? words.map((w) => String(w ?? '').trim()).filter(Boolean)
    : [];
  if (!list.length) return input;

  let out = input;
  for (const w of list) {
    const re = new RegExp(escapeRegExpDocx(w), 'gi');
    out = out.replace(re, '');
  }
  // collapse whitespace introduced by removals (but preserve line breaks reasonably)
  out = out
    .replace(/[ 	]{2,}/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return out;
}

function deepSanitizeDocxPayload(value, words) {
  if (value == null) return value;
  if (typeof value === 'string') return sanitizeDocxStringByBlocklist(value, words);
  if (Array.isArray(value)) return value.map((v) => deepSanitizeDocxPayload(v, words));
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = deepSanitizeDocxPayload(v, words);
    return out;
  }
  return value;
}

// Pick Angebot template depending on active offer / Bereich
function getAngebotTemplatePath(body) {
  // Try to find activeOffer in various common places
  const findOffer = (src) => {
    if (!src || typeof src !== "object") return null;
    return src.activeOffer || src.currentOfferKey || src.offerType || null;
  };

  const offer =
    findOffer(body) ||
    findOffer(body?.payload) ||
    findOffer(body?.pricePreview) ||
    "bu"; // default for old flows

  // Same payer lookup mapData() uses (services.payer, falling back to
  // Kundendaten.payer) — needed here to pick the Kassenkunde-specific BU
  // template before mapData/computed even exist.
  const payerNorm = String(
    body?.services?.payer || body?.Kundendaten?.payer || "",
  ).toUpperCase();
  const isKK = payerNorm === "KK" || payerNorm === "KASSENKUNDE";

  let file;
  switch (offer) {
    case "bwt":
      docsLog.log("under bwt ");
      file = "Angebot-BWT.docx"; // <-- your BWT template filename
      break;
    //later:
    case 'hl':
     file = 'Angebot-HL.docx';
      break;
    case "bl":
      file = "Angebot-BL.docx";
      break;
    case "ah":
    case "ah-alt":
      // AH uses the DIN 5008 / A4 window-envelope template. Angebot-AH-alt-4.docx
      // (aus generate-ah-alt.mjs) und das alte US-Letter Angebot-AH.docx bleiben
      // im Repo, werden aber nicht mehr ausgeliefert.
      file = "AH-Angebot.docx";
      break;
    case "bu":
      docsLog.log("under bu ");
    // eslint-disable-next-line no-fallthrough
    default:
      docsLog.log("under default ");
      // Kassenkunde BU offers use the template with the blue "Ihr
      // Eigenanteil" box (§ 40 SGB XI totals row); Selbstzahler never
      // renders that row, so the plain template is unaffected.
      file = isKK ? "Angebot-BU-KK-2.docx" : "Angebot-10.docx";
      break;
  }

  const selectedPath = path.join(docsRoot(), "src", "templates", file);
  if (fsSync.existsSync(selectedPath)) return selectedPath;

  const fallbackPath = path.join(docsRoot(), "src", "templates", "Angebot.docx");
  docsLog.warn(
    `[docx-template] template "${file}" for offer "${offer}" not found; falling back to Angebot.docx`,
  );
  return fallbackPath;
}

// Blocklist for the render data. The offer's own wording rules (payload.offerOverrides
// .textReplacements) are NOT applied here: they run once on the finished output — the
// rendered DOCX (lib/docxTextReplace.js) or the signing page HTML — so a rule is never
// applied twice and also reaches the template's fixed sentences.
function sanitizeRenderData(dataRaw) {
  return deepSanitizeDocxPayload(dataRaw, STATIC_DOCX_WORD_BLOCKLIST);
}

const pricing = pricingFactory(ProductModel);

// -------- Helpers --------
// Add this small helper near the top of the file:
function toBoolish(v) {
  if (v === true || v === 1) return true;
  if (typeof v === "number") return v === 1;
  if (typeof v === "string") {
    const s = v.trim().toLowerCase();
    return s === "true" || s === "ja" || s === "on" || s === "1" || s === "yes";
  }
  return false;
}
function getPath(body, pathLike) {
  // supports: "a.b.c", "a[b][c]", "a[b].c", and flat keys with dots/brackets
  if (!body) return undefined;

  // direct hit first (handles flat payloads like {"duschwanne.ebenerdigeMontage":"on"})
  if (pathLike in body) return body[pathLike];

  // normalize to dot notation
  const norm = pathLike
    .replace(/\[(\w+)\]/g, ".$1") // a[b] -> a.b
    .replace(/\.\./g, ".")
    .replace(/^\./, "");

  // nested walk
  return norm
    .split(".")
    .reduce(
      (acc, key) => (acc && acc[key] !== undefined ? acc[key] : undefined),
      body,
    );
}

function firstDefined(body, keys) {
  for (const k of keys) {
    const v = getPath(body, k);
    if (v !== undefined && v !== null && v !== "") return v;
  }
  return undefined;
}

function fmtCurrency(n) {
  if (n === "" || n === null || n === undefined) return "";
  const num = Number(n);
  if (!Number.isFinite(num)) return "";
  return new Intl.NumberFormat("de-DE", {
    style: "currency",
    currency: "EUR",
  }).format(num);
}

function fmtDateDE(input) {
  // accepts '', 'YYYY-MM-DD', Date, etc. -> 'DD.MM.YYYY'
  const d = input ? dayjs(input) : dayjs();
  return d.isValid() ? d.format("DD.MM.YYYY") : "";
}

function safeFileNameFromOffer(offerNumber = "", fallbackBase = "Angebot") {
  const raw = typeof offerNumber === "string" ? offerNumber : "";
  const base = raw || fallbackBase;

  // allow only letters, numbers, underscore, dash → everything else becomes '_'
  // eslint-disable-next-line no-useless-escape
  const cleaned = base.replace(/[^a-zA-Z0-9_\-]/g, "_");

  return cleaned || fallbackBase;
}

function parseDataUrlImage(tagValue) {
  if (typeof tagValue !== "string") return null;
  const m = tagValue.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!m) return null;

  try {
    return {
      mime: m[1],
      buffer: Buffer.from(m[2], "base64"),
    };
  } catch {
    return null;
  }
}

async function imageFileToDataUrl(fileName) {
  const rawName = String(fileName || '').trim();
  if (!rawName) return null;

  const normalizedName = rawName.replace(/\+/g, '/');
  const safeName = path.basename(normalizedName);

  const candidates = [
    // direct path support in case a relative path is configured
    path.resolve(docsRoot(), normalizedName),
    path.resolve(docsRoot(), rawName),

    // common signature locations
    path.join(docsRoot(), 'src', 'templates', safeName),
    path.join(docsRoot(), 'src', 'templates', 'signatures', safeName),
    path.join(docsRoot(), 'src', 'assets', safeName),
    path.join(docsRoot(), 'src', 'public', 'assets', safeName),
    path.join(docsRoot(), 'public', safeName),
    path.join(docsRoot(), 'public', 'assets', safeName),
    path.join(docsRoot(), safeName),
  ];

  for (const fullPath of [...new Set(candidates)]) {
    try {
      const buf = await fs.readFile(fullPath);
      const ext = path.extname(fullPath).toLowerCase();
      const mime =
        ext === '.png'
          ? 'image/png'
          : ext === '.jpg' || ext === '.jpeg'
            ? 'image/jpeg'
            : ext === '.webp'
              ? 'image/webp'
              : null;

      if (!mime) continue;

      docsLog.log('[DOCX] internal signature found:', fullPath);
      return `data:${mime};base64,${buf.toString('base64')}`;
    } catch {
      // keep searching
    }
  }

  docsLog.warn('[DOCX] internal signature file not found:', safeName, candidates);
  return null;
}

function getImageSizeFromBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 10) return null;

  // PNG
  if (
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
  ) {
    if (buf.length >= 24) {
      const width = buf.readUInt32BE(16);
      const height = buf.readUInt32BE(20);
      if (width > 0 && height > 0) return { width, height };
    }
    return null;
  }

  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i < buf.length - 9) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      const isSOF =
        marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);

      if (i + 3 >= buf.length) break;
      const len = buf.readUInt16BE(i + 2);

      if (isSOF && i + 8 < buf.length) {
        const height = buf.readUInt16BE(i + 5);
        const width = buf.readUInt16BE(i + 7);
        if (width > 0 && height > 0) return { width, height };
        return null;
      }

      if (len < 2) break;
      i += 2 + len;
    }
  }

  return null;
}

// ✅ UPDATED: image-enabled docx render (supports {%SignatureImage})
// replacements: offer wording rules, also applied to the template's fixed sentences.
async function renderDocx(templatePath, data, replacements) {
  const content = await fs.readFile(templatePath);
  const zip = new PizZip(content);

  const imageModule = new ImageModule({
    centered: false,
    fileType: "docx",

    getImage(tagValue, tagName) {
      const parsed = parseDataUrlImage(tagValue);
      if (!parsed) {
        throw new Error(`[docx-image] Invalid image data for tag "${tagName}"`);
      }
      return parsed.buffer;
    },

    getSize(img, tagValue, tagName) {
      const size = getImageSizeFromBuffer(img);

      // Tune to your signature field box in template
      const maxW = 260;
      const maxH = 90;

      if (!size || !size.width || !size.height) return [maxW, maxH];

      const scale = Math.min(maxW / size.width, maxH / size.height);
      const w = Math.max(1, Math.round(size.width * scale));
      const h = Math.max(1, Math.round(size.height * scale));
      return [w, h];
    },

    getProps() {
      return {};
    },
  });

  const doc = new Docxtemplater(zip, {
    paragraphLoop: true,
    linebreaks: true,
    nullGetter: () => "",
    modules: [imageModule],
  });

  try {
    docsLog.log("[DOCX] SignatureImage present?", !!data?.SignatureImage);
    if (data?.SignatureImage) {
      docsLog.log(
        "[DOCX] SignatureImage prefix:",
        String(data.SignatureImage).slice(0, 40),
      );
    }

    doc.render(data);
  } catch (e) {
    const msg = e?.message || String(e);
    docsLog.error("Docxtemplater render error:", msg);
    if (e?.properties?.errors) {
      for (const er of e.properties.errors) {
        docsLog.error("- Docx error:", {
          id: er.id,
          explanation: er.explanation,
          file: er.file,
          xtag: er.xtag,
          context: er.context,
          offset: er.offset,
        });
      }
    }
    throw new Error(`DOCX render failed: ${msg}`);
  }

  return replaceTextInDocx(doc.getZip().generate({ type: "nodebuffer" }), replacements);
}

// Persistent LibreOffice profile: creating a fresh profile per conversion
// (old HOME=tmpDir approach) cost 30-90s each time. One shared profile is
// created once at boot and reused, so conversions only pay soffice startup.
const LO_PROFILE_DIR = path.join(os.tmpdir(), "lo-profile");
const LO_PROFILE_URL = `file://${LO_PROFILE_DIR}`;
fsSync.mkdirSync(LO_PROFILE_DIR, { recursive: true });

// Warm-up at boot: initialize the profile so the first user request
// doesn't pay the one-time profile-creation cost. Fire-and-forget.
/* v2: no LibreOffice warm-up — PDFs via the PDF engine (ADR 008) */

// A shared profile allows only one soffice instance at a time, so
// conversions are serialized through this promise chain.
// ponytail: global queue; switch to unoserver if concurrent load grows
let loQueue = Promise.resolve();

// ✅ IMPROVED: Much more robust LibreOffice PDF conversion
function convertDocxToPdf(docxBuffer) {
  return pdfEngine().docxToPdf(docxBuffer); // v2: Gotenberg (ADR 008)
}

async function convertDocxToPdfUnqueued(docxBuffer) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "docx2pdf-"));
  const timestamp = Date.now();
  const randomId = randomBytes(4).toString("hex");
  const inPath = path.join(tmpDir, `input-${timestamp}-${randomId}.docx`);

  try {
    await fs.writeFile(inPath, docxBuffer);
    docsLog.log(
      `[PDF] Written DOCX to: ${inPath} (${docxBuffer.length} bytes)`,
    );

    const args = [
      "--headless",
      `-env:UserInstallation=${LO_PROFILE_URL}`,
      "--convert-to",
      "pdf",
      "--outdir",
      tmpDir,
      "--nologo",
      "--nolockcheck",
      "--nodefault",
      "--norestore",
      "--invisible",
      inPath,
    ];

    docsLog.log("[PDF] Starting LibreOffice conversion...");
    const startTime = Date.now();

    await new Promise((resolve, reject) => {
      const p = spawn("soffice", args, {
        stdio: ["ignore", "ignore", "ignore"], // Suppress all output to avoid popups
        env: {
          ...process.env,
          HOME: LO_PROFILE_DIR, // Stable home so the profile is reused, not rebuilt
          TMPDIR: tmpDir, // Ensure temp files go to our controlled location
        },
        detached: false,
      });

      let timeoutId = setTimeout(() => {
        docsLog.log("[PDF] LibreOffice timeout, killing process...");
        p.kill("SIGKILL");
        reject(new Error("LibreOffice conversion timeout after 60 seconds"));
      }, 60000); // 60 second timeout

      p.on("error", (err) => {
        clearTimeout(timeoutId);
        docsLog.error("[PDF] LibreOffice spawn error:", err);
        reject(err);
      });

      p.on("exit", (code, signal) => {
        clearTimeout(timeoutId);
        const duration = Date.now() - startTime;
        docsLog.log(
          `[PDF] LibreOffice finished in ${duration}ms with code ${code}, signal ${signal}`,
        );

        // Don't reject on exit code 1 - LibreOffice often returns this even on success
        resolve();
      });
    });

    // Try multiple strategies to find the PDF
    let pdfBuffer = null;

    docsLog.log("[PDF] Searching for generated PDF...");

    // Strategy 1: Expected filename pattern
    const baseName = path.basename(inPath, ".docx");
    const expectedPdfPath = path.join(tmpDir, `${baseName}.pdf`);
    try {
      const stat = await fs.stat(expectedPdfPath);
      if (stat.isFile() && stat.size > 0) {
        pdfBuffer = await fs.readFile(expectedPdfPath);
        docsLog.log(
          `[PDF] Found PDF at expected path: ${expectedPdfPath} (${pdfBuffer.length} bytes)`,
        );
      }
    } catch (e) {
      docsLog.log(`[PDF] Expected PDF not found: ${expectedPdfPath}`);
    }

    // Strategy 2: Search directory for any PDF
    if (!pdfBuffer) {
      try {
        const files = await fs.readdir(tmpDir);
        docsLog.log(`[PDF] Files in temp dir: ${files.join(", ")}`);

        const pdfFiles = files.filter((f) => f.toLowerCase().endsWith(".pdf"));
        docsLog.log(`[PDF] PDF files found: ${pdfFiles.join(", ")}`);

        for (const pdfFile of pdfFiles) {
          try {
            const pdfPath = path.join(tmpDir, pdfFile);
            const stat = await fs.stat(pdfPath);
            if (stat.size > 0) {
              pdfBuffer = await fs.readFile(pdfPath);
              docsLog.log(
                `[PDF] Using PDF file: ${pdfFile} (${pdfBuffer.length} bytes)`,
              );
              break;
            }
          } catch (e) {
            docsLog.log(`[PDF] Could not read ${pdfFile}:`, e.message);
          }
        }
      } catch (e) {
        docsLog.error("[PDF] Error reading temp directory:", e);
      }
    }

    // Strategy 3: Try common alternative names
    if (!pdfBuffer) {
      const alternativeNames = [
        "input.pdf",
        "document.pdf",
        "output.pdf",
        `${timestamp}.pdf`,
        `${randomId}.pdf`,
      ];

      for (const name of alternativeNames) {
        try {
          const altPath = path.join(tmpDir, name);
          const stat = await fs.stat(altPath);
          if (stat.isFile() && stat.size > 0) {
            pdfBuffer = await fs.readFile(altPath);
            docsLog.log(
              `[PDF] Found PDF with alternative name: ${name} (${pdfBuffer.length} bytes)`,
            );
            break;
          }
        } catch (e) {
          // Continue to next alternative
        }
      }
    }

    if (!pdfBuffer || pdfBuffer.length === 0) {
      // List all files for debugging
      try {
        const allFiles = await fs.readdir(tmpDir);
        docsLog.error("[PDF] All files in temp dir:", allFiles);

        // Check file sizes
        for (const file of allFiles) {
          try {
            const stat = await fs.stat(path.join(tmpDir, file));
            docsLog.error(`[PDF] ${file}: ${stat.size} bytes`);
          } catch (e) {
            docsLog.error(`[PDF] Could not stat ${file}`);
          }
        }
      } catch (e) {
        docsLog.error("[PDF] Could not list temp directory");
      }

      throw new Error(
        "PDF file not found after conversion - LibreOffice may have failed silently",
      );
    }

    docsLog.log(
      `[PDF] Successfully converted to PDF, final size: ${pdfBuffer.length} bytes`,
    );
    return pdfBuffer;
  } finally {
    // Cleanup with multiple attempts
    for (let attempt = 1; attempt <= 5; attempt++) {
      try {
        await fs.rm(tmpDir, { recursive: true, force: true });
        docsLog.log(`[PDF] Cleanup successful on attempt ${attempt}`);
        break;
      } catch (e) {
        if (attempt === 5) {
          docsLog.warn(
            "[PDF] Final cleanup failed after 5 attempts:",
            e.message,
          );
        } else {
          docsLog.log(`[PDF] Cleanup attempt ${attempt} failed, retrying...`);
          await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
        }
      }
    }
  }
}

// Data-only: pricing + mapData + sanitize, WITHOUT rendering docx/LibreOffice.
// Used by the online-signing HTML renderer.
async function getOfferRenderData(body) {
  const computed = await pricing.computePrices(body || {});
  const dataRaw = await mapData(body || {}, computed);
  const data = sanitizeRenderData(dataRaw);
  // The wording rules, for pages that render their own HTML, e.g. the signing page.
  data.TextReplacements = offerWordingRules(body?.offerOverrides);
  return { data, computed };
}

async function generateOfferPdfBuffer(body) {
  const templatePath = getAngebotTemplatePath(body);
  docsLog.log("[pdf] Using template path:", templatePath);
  docsLog.log("[pdf] Template exists?", fsSync.existsSync(templatePath));

  const { data, computed } = await getOfferRenderData(body);

  docsLog.log("[pdf] SignatureImage present?", !!data.SignatureImage);

  const docxBuffer = await renderDocx(templatePath, data, offerWordingRules(body?.offerOverrides));

  try {
    const verifyOut = path.join(docsRoot(), "out-Angebot.docx");
    fsSync.writeFileSync(verifyOut, docxBuffer);
    docsLog.log(
      "[docx-template/pdf] wrote generated DOCX for conversion:",
      verifyOut,
    );
  } catch (e) {
    docsLog.warn(
      "[docx-template/pdf] could not write verify docx:",
      e?.message || e,
    );
  }

  const pdfBuffer = await convertDocxToPdf(docxBuffer);
  return { pdfBuffer, data, computed };
}

/* ===========================
   Material Overview Aggregation
   =========================== */

// Fill missing names by querying products once (for optional items etc.)
async function ensureNames(lines) {
  const missingIds = [
    ...new Set(
      lines
        .filter((l) => (!l.name || !l.name.trim()) && l.materialNumber)
        .map((l) => l.materialNumber),
    ),
  ];
  if (!missingIds.length) return lines;

  const docs = await ProductModel.find(
    { productId: { $in: missingIds } },
    { productId: 1, name: 1 },
  ).lean();

  const map = new Map(docs.map((d) => [d.productId, d.name || ""]));
  for (const l of lines) {
    if ((!l.name || !l.name.trim()) && l.materialNumber) {
      const nm = map.get(l.materialNumber);
      if (nm) l.name = nm;
    }
  }
  return lines;
}

function normalizeSourceLine(raw) {
  if (!raw) return null;

  const id = raw.productId || raw.id || raw.materialNumber || raw.nr || "";
  const qty = Number(raw.qty ?? raw.quantity ?? raw.menge ?? 0) || 0;
  const unit = raw.unit || raw.einheit || "Stck.";
  const label = String(raw.label || "").trim();

  // Start with whatever upstream resolved as "name"
  let name = String(raw.name || raw.title || raw.description || "").trim();

  // If the upstream "name" is empty or is just the article number (common for Freier Posten),
  // prefer the human-friendly label text.
  const idTrim = String(id || "").trim();
  const looksLikeJustId = !!name && idTrim && name === idTrim;

  // Extract a clean Bezeichnung from labels like: "- 1 Stk <Text>"
  // This is how Freier Posten (Hassmann + Optional) are labeled upstream.
  let nameFromLabel = "";
  if (label) {
    // remove leading dash and quantity/unit pattern
    nameFromLabel = label
      .replace(/^-+\s*/, "")
      .replace(/^\d+\s*Stk\s+/i, "") // when label starts like "1 Stk <Text>"
      .replace(/^-\s*\d+\s*Stk\s+/i, "") // when label starts like "- 1 Stk <Text>"
      .trim();
  }

  if ((!name || looksLikeJustId) && nameFromLabel) {
    name = nameFromLabel;
  } else if (!name && label) {
    // Fallback: at least strip a leading "- " if present
    name = label.replace(/^-+\s*/, "").trim();
  }

  return {
    materialNumber: idTrim, // stays the ID
    name: name, // now the human label/Bezeichnung
    unit,
    quantity: qty,
    // Export-only article number (e.g. color-specific Wandverkleidung code for
    // the Hassmann CSV). Falls back to materialNumber when absent.
    hassmannArticle: raw.hassmannArticle || null,
    hassmannQty: Number(raw.hassmannQty) || null,
  };
}

function isFloorPanelLine(l) {
  return l.materialNumber === "V5FB02"; // floor panels
}
function isWVPanelLine(l) {
  return l.materialNumber === "V3WVK09" || l.materialNumber === "V3WV09"; // WV panels 997/1497
}

async function aggregateMaterialsForOverview(body = {}, computed = {}) {
  const src = [];

  // 1) computed.materials.lines (primary)
  if (Array.isArray(computed?.materials?.lines)) {
    for (const l of computed.materials.lines) {
      src.push(
        normalizeSourceLine({
          productId: l.productId || l.id,
          name: l.name,
          qty: l.qty,
          unit: l.unit || "Stck.",
          label: l.label || "",
          hassmannArticle: l.hassmannArticle || null,
          hassmannQty: l.hassmannQty || null,
        }),
      );
    }
  }

  // 2) body.materials (fallback from client)
  // The client still reports WV panels under the generic V3WVK09/V3WV09 id,
  // while pricing bills the color-specific article (e.g. V3WVK03) — skip the
  // client copy when pricing already has WV panels, or it shows up twice.
  const isWvId = (id) => /^V3WVK?\d/.test(String(id || ""));
  const computedHasWv = src.some((l) => l && isWvId(l.materialNumber));
  if (Array.isArray(body?.materials)) {
    for (const m of body.materials) {
      if (computedHasWv && isWvId(m?.productId || m?.id)) continue;
      src.push(normalizeSourceLine(m));
    }
  }

  /* // 3) computed.items (optional products as materials lines, if desired)
  if (Array.isArray(computed?.items)) {
    for (const it of computed.items) {
      src.push(
        normalizeSourceLine({
          productId: it.productId,
          name: it.name, // may be empty; will be resolved via DB
          qty: it.qty,
          unit: "Stck.",
        }),
      );
    }
  } */

  let lines = src.filter(Boolean).filter((l) => l.quantity > 0);

  // Ensure all missing names are filled from DB (particularly for optionals)
  lines = await ensureNames(lines);


  // Apply business rules and group by key
  const map = new Map();

  for (const l of lines) {
    // WV panels fallback name if somehow name is still empty
    if (!l.name && isWVPanelLine(l)) {
      l.name = "Wandverkleidung 3.0 Alu Paneel";
    }
    // Flooring: readable name; article number will be hidden
    if (isFloorPanelLine(l)) {
      if (!l.name) l.name = "Fußboden‑Paneele (Einzelpaneele)";
      else l.name = l.name.replace(/^-+\s*/, "");
    }

    const unit = l.unit || "Stck.";
    // Hide material number for floor panels by using a neutral grouping key.
    // WV panels: include the line name in the key so different colors of the
    // same panel size stay as separate rows in the Angebot (otherwise the
    // main color and any extras would collapse into one merged line).
    const key = isFloorPanelLine(l)
      ? `FLOOR_PANELS||${unit}`
      : isWVPanelLine(l)
        ? `${l.materialNumber}||${unit}||${(l.name || "").trim()}`
        : `${l.materialNumber}||${unit}`;

    const prev = map.get(key) || {
      materialNumber: isFloorPanelLine(l) ? "" : l.materialNumber, // empty for V5FB02
      productId: l.materialNumber, // real id, kept for the Produktbilder-PDF
      name: l.name,
      unit,
      quantity: 0,
      remarks: "",
      hassmannArticle: l.hassmannArticle || null,
      hassmannQty: l.hassmannQty || null,
    };
    // Preserve the export-only article number when merging lines.
    if (!prev.hassmannArticle && l.hassmannArticle)
      prev.hassmannArticle = l.hassmannArticle;
    if (!prev.hassmannQty && l.hassmannQty) prev.hassmannQty = l.hassmannQty;

    // Prefer the longer/more descriptive name when merging
    if (l.name && (!prev.name || l.name.length > prev.name.length))
      prev.name = l.name;

    prev.quantity += l.quantity;
    map.set(key, prev);
  }

  // Sort: by material number first (empty will sort first), then by name
  const rows = Array.from(map.values()).sort((a, b) => {
    const n = (a.materialNumber || "").localeCompare(
      b.materialNumber || "",
      "de",
      { numeric: true },
    );
    if (n) return n;
    return (a.name || "").localeCompare(b.name || "", "de", { numeric: true });
  });

  return rows;
}

function formatQtyForOverview(q, unit) {
  const integerUnits = new Set(["Stck.", "Set", "Pkg", "Stk", "Stück"]);
  if (integerUnits.has(unit)) return String(Math.round(q));
  const num = Math.round((q + Number.EPSILON) * 100) / 100;
  return num.toFixed(2).replace(".", ","); // German comma
}

export { aggregateMaterialsForOverview, formatQtyForOverview };


function buildDocxWordBlocklist(data) {
  const candidates = [
    data?.docxWordBlocklist,
    data?.docx_word_blocklist,
    data?.docxFilteredWords,
    data?.filteredWords,
    data?.excludeWords,
    data?.__customerDoc?.wordBlocklist,
  ];

  let raw = [];
  for (const c of candidates) {
    if (!c) continue;
    if (Array.isArray(c)) raw = raw.concat(c);
    else if (typeof c === "string") raw = raw.concat(c.split(/[;,\n]/));
  }

  const seen = new Set();
  const out = [];
  for (const item of raw) {
    const w = String(item ?? "").trim().toLowerCase();
    if (!w || w.length < 2) continue;
    if (seen.has(w)) continue;
    seen.add(w);
    out.push(w);
  }
  return out;
}

function shouldSuppressDocxLine(line, blocklist) {
  if (!Array.isArray(blocklist) || blocklist.length === 0) return false;
  const txt = String(line ?? "").toLowerCase();
  if (!txt.trim()) return false;
  return blocklist.some((w) => txt.includes(w));
}
/* ===========================
   Angebot mapping
   =========================== */
async function mapData(body = {}, computed = {}) {
  const b = body.Kundendaten || {};
  const tb = body.textbausteine || {};
  //BWT STUFF
  const bwt = body.bwt || {};
  const freeRaw = (bwt.bwtNote || "").trim();
  const steelRaw = (bwt.bwtSteelNoteText || "").trim();
  const proxyRaw = (bwt.bwtProxyNoteText || "").trim();

  const steelEnabled =
    bwt.bwtSteelNoteEnabled === true || bwt.bwtSteelNoteEnabled === "on";
  const proxyEnabled =
    bwt.bwtProxyNoteEnabled === true || bwt.bwtProxyNoteEnabled === "on";
  // --- Extra Arbeitszeit (Arbeitszeit page) -----------------------------
  const arbeits = body.Arbeitszeit || {};
  const rawExtraTasks = Array.isArray(arbeits.extraTasks)
    ? arbeits.extraTasks
    : [];

  const offerDate = b.date ? dayjs(b.date) : dayjs();
  const validityDate = offerDate.add(8, 'week');
  const ValidityDateFormatted = validityDate.isValid() 
    ? validityDate.format('DD.MM.YYYY') 
    : '';  


  // Signature from frontend payload (supports nested payload for drafts/offers)
  const sig = body?.signature || body?.payload?.signature || {};
  const hasSignature =
    typeof sig?.dataUrl === "string" &&
    sig.dataUrl.startsWith("data:image/") &&
    sig.dataUrl.length > 100;

  const signatureDateFmt = sig?.signedAt ? fmtDateDE(sig.signedAt) : "";

  docsLog.log("[DOCX] signature detected?", hasSignature, {
    hasDataUrl: !!sig?.dataUrl,
    signedAt: sig?.signedAt || null,
  });

  const includeOurSignature =
    body?.includeOurSignature === true || body?.includeOurSignature === "true";
  const ourSignatureUser = String(body?.ourSignatureUser || "t.raithel")
    .trim()
    .toLowerCase();
  const ourSignatureFile =
    INTERNAL_SIGNATURES[ourSignatureUser] || INTERNAL_SIGNATURES["t.raithel"];

  let ourSignatureDataUrl = null;
  if (includeOurSignature) {
    // Prefer the Ansprechpartner user's own signature (assigned in admin);
    // fall back to the legacy fixed signature file.
    const apEmail = String(b?.ansprechpartner || "").trim().toLowerCase();
    if (apEmail) {
      try {
        const apUser = await User.findOne({ email: apEmail }).lean();
        if (apUser?.signatureDataUrl) ourSignatureDataUrl = apUser.signatureDataUrl;
      } catch (e) {
        docsLog.warn("[DOCX] Ansprechpartner signature lookup failed:", e?.message || e);
      }
    }
    if (!ourSignatureDataUrl) {
      ourSignatureDataUrl = await imageFileToDataUrl(ourSignatureFile);
    }
  }

  docsLog.log("[DOCX] internal signature selected", {
    includeOurSignature,
    ourSignatureUser,
    ourSignatureFile,
    found: !!ourSignatureDataUrl,
  });

  // Normalize to an array of { Text } for DOCX bullets (only the text, no time)
  const ExtraAzTasks = rawExtraTasks
    .map((row) => {
      if (!row) return null;
      const txt = String(row.task || "").trim();
      if (!txt) return null; // 🔹 skip completely empty rows
      return { Text: txt }; // 🔹 only the description
    })
    .filter(Boolean);

  // Find the toggle from any plausible field name/shape
  const ebRaw = firstDefined(body, [
    // nested objects
    "duschwanne.ebenerdigNote",
    "duschwanne.ebenerdigeMontage",
    "duschwanne.ebenerdige_montage",
    "duschwanne.ebenerdig",
    // flat payloads that keep form names as-is
    "duschwanne[ebenerdigNote]",
    "duschwanne[ebenerdigeMontage]",
    "duschwanne[ebenerdige_montage]",
    "duschwanne[ebenerdig]",
    // dot-flattened keys from some serializers
    "duschwanne.ebenerdigNote",
    "duschwanne.ebenerdigeMontage",
    "duschwanne.ebenerdige_montage",
    "duschwanne.ebenerdig",
    // legacy fallbacks
    "ebenerdigNote",
    "ebenerdigeMontage",
    "ebenerdige_montage",
    "ebenerdig",
  ]);

  const EbenerdigHinweis = toBoolish(ebRaw) ? [{}] : [];
  // Optional: quick debug to verify input value at runtime
  docsLog.log("[DOCX] Ebenerdig raw:", ebRaw, "-> show?", !!toBoolish(ebRaw));

  const {
    items = [],
    productsSubtotal = 0,
    materials = { title: "", lines: [], sum: 0 },
    services = {
      title: "",
      lines: [],
      sum: 0,
      payer: "",
      zoneLabel: "",
      distanceKm: 0,
      laborHours: 0,
      laborRate: 0,
    },

    // use server-computed fields (from pricing.js)
    netAfterRabatt_and_Bonus = 0,
    markupPct = 0,
    markup = 0,
    travel = 0,
    total = 0,
    vatOnNet = 0,
    Vat_on_net_AfterDiscount = 0,
    totalAfterRabatt = 0,
    rabattAmount = 0,
    bonusGross = 0,
    totalAfterBonus = 0,

    // Zuschuss/Selbstkosten from pricing.js
    subsidyAmount = 0,
    selfPayAmount = 0,
    material_plus_aufschlag = 0,
  } = computed || {};
  // Prefer document-specific displays if present (fallback to raw)
  const mat = computed?.materialsDisplayDocx?.lines || materials?.lines || [];
  const svc = computed?.servicesDisplayDocx?.lines || services?.lines || [];

  // Placeholders used in Angebot.docx
  const Nettobetrag = fmtCurrency(computed?.netAfterRabatt_and_Bonus ?? 0); // "Nettobetrag (ohne Rabatt)"
  const Rabatt = fmtCurrency(rabattAmount); // Materialrabatt Betrag
  const MwSt = fmtCurrency(computed?.vatOnNet ?? 0); // 19% MwSt (nach Rabatt, falls vorhanden)
  const Gesamtsumme = fmtCurrency(computed?.total ?? 0); // final Brutto
  const Gesamtsummerabatt = fmtCurrency(totalAfterRabatt); // "Gesamtbetrag nach Materialrabatt"

  // (If you actually use these in the template, keep them; otherwise you can delete)
  const Selbstkostenanteil = "";

  const MarkupPctStr = markupPct ? `${Math.round(markupPct * 100)}%` : "";
  const MarkupValue = fmtCurrency(markup);
  const TravelValue = fmtCurrency(travel);

  // Services block
  // Services block (prefer adjusted display for DOCX)
  // --- Group service lines into main and included ---
  // clone so we can append derived tasks
  const svcForDoc = [
    ...(computed.servicesDisplayDocx?.lines || computed.services?.lines || []),
  ];
  // --- Use aggregated materials qty to decide singular/plural for VIGOUR CL60 ---
  {
    // Robust numeric parser: handles "2", "2,0", "2.0", "2 Stk", etc.
    const parseQty = (v) => {
      if (typeof v === "number") return Number.isFinite(v) ? v : 0;
      const m = String(v ?? "").match(/[\d.,]+/);
      return m ? parseFloat(m[0].replace(",", ".")) || 0 : 0;
    };

    // Prefer the aggregated DOCX materials; fallback to computed/materials/body if needed
    const sources = [
      Array.isArray(computed?.materialsDisplayDocx?.lines)
        ? computed.materialsDisplayDocx.lines
        : null,
      Array.isArray(computed?.materials?.lines)
        ? computed.materials.lines
        : null,
      Array.isArray(body?.materials) ? body.materials : null,
    ].filter(Boolean);

    // Find qty of VIGOUR CL60 from the first source that contains it
    let cl60Qty = 0;
    for (const src of sources) {
      let sum = 0;
      for (const row of src) {
        const text = [
          row?.name,
          row?.label,
          row?.description,
          row?.title,
          row?.productId,
          row?.model,
        ]
          .map((x) => String(x || "").toLowerCase())
          .join(" ");
        if (text.includes("vigour") && /\bcl\s*60\b/.test(text)) {
          sum += parseQty(row?.qty ?? row?.quantity ?? row?.menge ?? 1);
        }
      }
      if (sum > 0) {
        cl60Qty = sum;
        break;
      } // take the first source that yields a count
    }

    // If we didn’t find it in materials, last-chance fallback to items (may be all 1s)
    if (cl60Qty === 0) {
      const list = Array.isArray(computed?.items)
        ? computed.items
        : Array.isArray(items)
          ? items
          : [];
      for (const it of list) {
        const s = [it?.name, it?.title, it?.label, it?.model]
          .map((x) => String(x || "").toLowerCase())
          .join(" ");
        if (s.includes("vigour") && /\bcl\s*60\b/.test(s)) {
          cl60Qty += parseQty(it?.qty ?? it?.quantity ?? 1);
        }
      }
    }

    // Decide target label
    if (cl60Qty > 0) {
      const singular = "Anbringen zusätzliches Waschbeckens ohne Unterschrank";
      const plural = "Anbringen zusätzlicher Waschbecken ohne Unterschrank";
      const target = cl60Qty === 1 ? singular : plural;

      // Rename the existing generic Waschtisch line (first match only)
      const waschRegex =
        /^\s*-?\s*auswechseln\s+eines\s+waschtisches(?:\s+ohne\s+unterschrank)?/i;
      for (const l of svcForDoc) {
        const lbl = String(l?.label || "");
        if (waschRegex.test(lbl)) {
          l.label = target;
          break;
        }
      }
    }

    // Optional: one-line debug
    docsLog.log("[svc] VIGOUR CL60 qty (aggregated):", cl60Qty);
  }
  // --- end CL60 singular/plural ---

  const norm = (s) => String(s || "").trim();
  const stripBullet = (s) =>
    norm(s)
      .replace(/^-+\s*/, "")
      .trim();

  // DW tasks that belong under "Auszuführende Arbeiten"
  const DW_TASKS = new Set([
    "Entfernen und Entsorgen der Badewanne inkl. Befliesung",
    "Entfernen und Entsorgen der Duschwanne inkl. Befliesung",
    "Entfernen und Entsorgen der Duschabtrennung",
    "Einbau der Duschwanne",
    "Einbau der Duschabtrennung",
    "Stilllegen der Armatur",
  ]);
  const isFehlstellen = (s) => /schließen der fehlstellen/i.test(s);

  const primary = [];
  const included = [];

  for (const l of svcForDoc) {
    if (!l || l.docxHide) continue;

    const label = String(l.label || "").trim();
    const bullet = label.startsWith("-") ? label : `- ${label}`;
    const plain = label.replace(/^\s*-\s*/, "");

    const goesIncluded =
      /fahrzeugbereitstellung/i.test(plain) ||
      /bereitstellung.*werkzeug/i.test(plain) ||
      /ber.?umung der baustelle/i.test(plain) ||
      /kilometerpauschale/i.test(plain) ||
      /facharbeiter/i.test(plain);
    if (goesIncluded) {
      included.push(bullet);
    } else {
      primary.push(bullet);
    }
  }

  // BWT: Einleitungszeile direkt unter "Auszuführende Arbeiten", gefolgt von
  // der Extra-Arbeitszeit (Arbeitszeit-Seite) und den freien "Weitere
  // Arbeiten"-Zeilen aus dem Arbeiten-Tab.
  const isBwtOffer =
    (body.activeOffer || body.currentOfferKey || computed.activeOffer || "") ===
    "bwt";
  if (isBwtOffer) {
    primary.unshift(
      "- Liefern und Montieren der nachfolgend aufgeführten Badewannentür",
    );
    // Extra Arbeitszeit (Arbeitszeit-Seite) …
    ExtraAzTasks.forEach((row) => primary.push(row.Text));
    // … dann die freien "Weitere Arbeiten"-Zeilen aus dem Arbeiten-Tab.
    const bwtArbeitenExtra = (Array.isArray(bwt?.extraTasks) ? bwt.extraTasks : [])
      .map((t) => String(t || "").trim())
      .filter(Boolean);
    bwtArbeitenExtra.forEach((t) => primary.push(`- ${t}`));
  }

  // HL: same idea as BWT above — static "Liefern und Montieren" line, then
  // the free "Weitere Arbeiten" lines from the HL Arbeiten tab.
  const isHlOfferForServices =
    (body.activeOffer || body.currentOfferKey || computed.activeOffer || "") ===
    "hl";
  if (isHlOfferForServices) {
    const hl = body.hl || {};
    primary.unshift(
      "- Liefern und Montieren der nachfolgend aufgeführten Handläufe",
    );
    const hlArbeitenExtra = (Array.isArray(hl?.extraTasks) ? hl.extraTasks : [])
      .map((t) => String(t || "").trim())
      .filter(Boolean);
    hlArbeitenExtra.forEach((t) => primary.push(`- ${t}`));
  }

  // Arrays exactly as the template expects:
  const PrimaryServiceLines = primary.map((txt) => ({ ServiceLine: txt }));
  // Duschwanne im Angebot: Wanne gewählt und Schalter nicht aus (Schalter fehlt bei Alt-Angeboten),
  // oder eine "Duschwanne"-Zeile unter den Arbeiten.
  const dwSel = body.duschwanne || {};
  const hasDuschwanne =
    (!!dwSel.chosenTrayProductId && dwSel.trayEnabled !== false) ||
    primary.some((t) => /duschwanne/i.test(String(t)));
  const IncludedServiceLines = included.map((txt) => ({ ServiceLine: txt }));
  const HasIncluded = included.length > 0;

  // (optional) quick sanity in server log
  docsLog.log("[docx] svc split:", {
    total: svcForDoc.length,
    primary: primary.length,
    included: included.length,
  });

  // Title and totals unchanged:
  const ServicePosTitle = services?.title || "Auszuführende Arbeiten";
  // Aktion Haltegriff: Material/Arbeit carry the fixed display values of the
  // free 30 cm grab bar and the bonus row takes them back off (net effect 0).
  // Snapshots priced before this existed lack the fields → old layout.
  const hasGrabDisplay = computed?.grabBonusMaterial !== undefined;
  const grabBonusMat = Number(computed?.grabBonusMaterial || 0);
  const grabBonusArb = Number(computed?.grabBonusArbeit || 0);
  const grabBonusTotal = grabBonusMat + grabBonusArb;

  const ServiceUnitPrice = fmtCurrency((services?.sum || 0) + grabBonusArb);
  const ServiceTotal = fmtCurrency((services?.sum || 0) + grabBonusArb);

  // Materials block
  const MaterialsPosTitle = materials?.title || "Material für Badumbau";
  const MaterialsUnitPrice = fmtCurrency((material_plus_aufschlag || 0) + grabBonusMat);

  //const MaterialsTotal = fmtCurrency(materials?.sum || 0);

  const MaterialsTotal = fmtCurrency((material_plus_aufschlag || 0) + grabBonusMat);

  // Materials block (lines for "Material für Badumbau")
  // Materials block
  const matForDoc =
    computed.materialsDisplayDocx?.lines || computed.materials?.lines || [];

  const docxBlockedWords = buildDocxWordBlocklist(body);
  if (docxBlockedWords.length) {
    docsLog.log('[docx] hidden word filter active:', docxBlockedWords);
  }

  // -------- BWT-specific Angebotspositionen --------
  const offerKey =
    body.activeOffer || body.currentOfferKey || computed.activeOffer || "";

  const renderedMaterialRows = matForDoc
    .map((l) => {
      const qtyStr = Number(l.qty || 0)
        .toFixed(2)
        .replace(/\.00$/, "");
      const nameOrId = stripBrandNames(l.name || l.productId || "");
      let rendered = l.label
        ? stripBrandNames(l.label)
        : `- ${qtyStr} Stk ${nameOrId}`;
      // Duschabtrennung (neu) / Duschvorhang configurator lines: show the
      // Ausführung (finish) — shared by the Angebot DOCX/PDF and the signing form.
      const finish = l.source === "vigour_config" ? stripBrandNames(l.finish) : "";
      if (finish && !rendered.includes(finish)) rendered += ` — ${finish}`;
      return { MaterialLine: rendered, _raw: l };
    })
    .filter((row) => {
      const hide = shouldSuppressDocxLine(row.MaterialLine, docxBlockedWords);
      if (hide) {
        docsLog.log('[docx] filtered material line:', row.MaterialLine);
      }
      return !hide;
    });

  // Group "Material für Badumbau" into fixed categories (BU offer only).
  // Kleinmaterial → Fußboden → Wandverkleidung → Zubehör → Duschwanne →
  // Duschabtrennung → Weiteres (fallback bucket, keeps nothing silently dropped).
  const isBuOffer = !offerKey || offerKey === "bu";
  // HL: group by Handläufe-Konfigurator name instead of a fixed category list —
  // order follows first appearance (i.e. the order configs were added).
  const isHlOffer = offerKey === "hl";
  const BU_CATEGORY_ORDER = [
    "Kleinmaterial",
    "Fußboden",
    "Wandverkleidung",
    "Zubehör",
    "Duschwanne",
    "Duschabtrennung",
    "Duschvorhang",
    "Badewanne",
    "Weiteres",
  ];
  // HL's fallback bucket (Speditionskosten and any other uncategorized line)
  // reads better as "Lieferkosten" than the generic BU-style "Weiteres".
  const uncategorizedLabel = isHlOffer ? "Lieferkosten" : "Weiteres";
  const resolveMaterialCategory = (raw) => {
    if (raw?.category) return raw.category;
    if (raw?.source === "optional" || raw?.source === "optional_reha") return "Zubehör";
    return uncategorizedLabel;
  };

  let MaterialsLines;
  if (isBuOffer || isHlOffer) {
    const grouped = new Map();
    const firstSeenOrder = [];
    for (const row of renderedMaterialRows) {
      const cat = resolveMaterialCategory(row._raw);
      if (!grouped.has(cat)) {
        grouped.set(cat, []);
        firstSeenOrder.push(cat);
      }
      grouped.get(cat).push(row);
    }
    const categoryOrder = isBuOffer ? BU_CATEGORY_ORDER : firstSeenOrder;
    MaterialsLines = [];
    for (const cat of categoryOrder) {
      const rows = grouped.get(cat);
      if (!rows || !rows.length) continue;
      // IsSub marks a bold, spaced subcategory header (e.g. KLEINMATERIAL or
      // HANDLAUFE 1); item lines are IsSub:false. Consumed by the
      // {#IsSub}/{^IsSub} condition in the Angebot docx's MaterialsLines loop.
      // BU (owner 2026-11-27): each line ends with the Kürzel of ITS supplier
      // (" · WV-WW"), the heading carries none; "Qualität und Normen" once per
      // Kürzel present in the category, after its rows (lineSupplierCode).
      MaterialsLines.push({ MaterialLine: cat.toUpperCase(), IsSub: true });
      const codes = [];
      for (const row of rows) {
        const code = isBuOffer ? lineSupplierCode(row._raw, body) : null;
        if (code && !codes.includes(code)) codes.push(code);
        MaterialsLines.push({ MaterialLine: code ? `${row.MaterialLine} · ${code}` : row.MaterialLine, IsSub: false });
      }
      for (const code of codes)
        if (SUPPLIER_QUALITY[code])
          MaterialsLines.push({ MaterialLine: `Qualität und Normen: ${SUPPLIER_QUALITY[code]}`, IsSub: false });
      // Einbauskizze (owner 2026-11-30): the sentence the app made from the tray and the VIGOUR
      // configuration, under the Duschabtrennung. Offers without it: nothing changes.
      const einbau = isBuOffer && cat === "Duschabtrennung" ? String(body?.duschabtrennung?.einbauskizze?.text || "").trim() : "";
      if (einbau)
        MaterialsLines.push({ MaterialLine: `Einbau: ${einbau} (Blick aus dem Bad auf die Dusche, Rückwand oben)`, IsSub: false });
    }
  } else {
    MaterialsLines = renderedMaterialRows.map(({ MaterialLine }) => ({
      MaterialLine,
      IsSub: false,
    }));
  }
  const PayerKind = services?.payer || b.payer || "";

  let BwtRows = []; // Tür rows (usually 0 or 1)
  // let BwtGrabRows = [];   // Haltegriff rows (0 or 1)

  if (offerKey === "bwt") {
    const docxLines = Array.isArray(computed?.materialsDisplayDocx?.lines)
      ? computed.materialsDisplayDocx.lines
      : Array.isArray(materials?.lines)
        ? materials.lines
        : [];

    const findLine = (id) =>
      docxLines.find((l) => String(l.productId || l.id || "").trim() === id);

    // Menge in der Tabelle: "1 Stk", "2 Stk", ...
    const formatQty = (q) => {
      const n = Number(q || 0);
      if (!Number.isFinite(n) || n <= 0) return "";
      const base = n.toFixed(2).replace(/\.00$/, "");
      return `${base} Stk`;
    };

    // Plain number "1,00", "254,00" für Enthält je Einheit
    const formatPlain = (q) => {
      const n = Number(q || 0);
      if (!Number.isFinite(n) || n <= 0) return "";
      return n.toFixed(2).replace(".", ",");
    };

    // All BWT door productIds (materials)
    const doorProductIds = ["1226", "1225", "1228", "1320", "1227"];

    const doorLines = docxLines.filter((l) =>
      doorProductIds.includes(String(l.productId || l.id || "").trim()),
    );

    // total door quantity over all variants
    const doorQty = doorLines.reduce(
      (sum, l) => sum + (Number(l.qty || 0) || 0),
      0,
    );

    const hasDoor = doorQty > 0;

    // sum of material totals over all selected doors
    const doorMaterialsTotal = doorLines.reduce(
      (sum, l) => sum + (Number(l.lineTotal || 0) || 0),
      0,
    );

    // --- Door variant text for bullets -------------------------
    const DOOR_VARIANTS = [
      { key: "bwtDoorStdQty", label: "Universal / Standard Tür" },
      { key: "bwtDoorBudgetQty", label: "Budget Tür" },
      { key: "bwtDoorIndWienGlasQty", label: "Individuelle Tür Wien Glas" },
      { key: "bwtDoorVariodoorQty", label: "Variodoor" },
      { key: "bwtDoorIndWienQty", label: "Individuelle Tür Wien" },
    ];

    const doorLabelParts = [];
    DOOR_VARIANTS.forEach((v) => {
      const q = Number(bwt?.[v.key] || 0) || 0;
      if (q > 0) doorLabelParts.push(v.label);
    });

    let doorVariantText = "";
    if (doorLabelParts.length === 1) {
      doorVariantText = doorLabelParts[0];
    } else if (doorLabelParts.length > 1) {
      doorVariantText = doorLabelParts.join(", ");
    }

/*  let bullet1Text = "Liefern und Montieren einer Badewannentür";
if (doorVariantText) {
  bullet1Text = `Liefern und Montieren einer Badewannentür (${doorVariantText})`;
}
const doorColor = (bwt?.bwtDoorStdColor || "").trim();
if (doorColor) bullet1Text += ` — Farbe: ${doorColor}`; */

let bullet1Text = "Liefern und Montieren einer Badewannentür";

// Türtyp
if (doorVariantText) {
  bullet1Text = `Liefern und Montieren einer Badewannentür (${doorVariantText})`;
}

// Türanschlag
const doorAnschlag = (bwt?.bwtAnschlag || "").trim();
if (doorAnschlag) {
  bullet1Text += ` - Türanschlag: ${doorAnschlag}`;
}

// Farbe of the selected door; old offers saved it in the removed "Farbe der Tür" card (tray_color)
const colorByDoorType = {
  "Universal / Standard Tür": bwt?.bwtDoorStdColor,
  "Budget Tür - Verona": bwt?.bwtDoorBudgetColor,
  Variodoor: bwt?.bwtDoorVariodoorColor,
};
const rawDoorColor = String(
  bwt?.tray_color ||
    [].concat(bwt?.bwtDoorType || []).map((t) => colorByDoorType[t]).find(Boolean) ||
    "",
).trim();
const doorColor =
  { "weiß": "Weiß", Beige: "Bahama Beige", bahama_beige: "Bahama Beige", manhattan: "Manhattan" }[rawDoorColor] ||
  rawDoorColor;

if (doorColor) {
  bullet1Text += ` - Farbe: ${doorColor}`;
}


// ✅ append door info lines (only when exactly 1 door pid is selected)
const doorInfoById = bwt?.doorInfoById || {};

// we already detected selected door materials lines above (doorLines)
const selectedDoorPids = doorLines
  .map((l) => String(l.productId || l.id || "").trim())
  .filter(Boolean);

// normally exactly 1 door pid; if not, skip (no ambiguity)
const selectedDoorPid = selectedDoorPids.length === 1 ? selectedDoorPids[0] : "";

if (selectedDoorPid) {
  const raw = doorInfoById[selectedDoorPid];
  let infoLines = Array.isArray(raw)
    ? raw.map((x) => String(x || "").trim()).filter(Boolean)
    : [];
  // ponytail: strip empty placeholder caption lines (e.g. "Höhe cm") that
  // may still be saved in older drafts alongside the real "Höhe: 20 cm" lines
  if (selectedDoorPid === "1227" || selectedDoorPid === "1228") {
    const PLACEHOLDER_DOOR_LINE_RE = /^•?\s*(höhe|breite|standardbreiten?|tiefe\s*[ou])\b(?!:)/i;
    infoLines = infoLines.filter((line) => !PLACEHOLDER_DOOR_LINE_RE.test(line));
  }

  if (infoLines.length) {
    // New lines in DOCX (docxtemplater linebreaks:true)
    bullet1Text += "\n" + infoLines.map((t) => "    " + t).join("\n");
  }
}

// Label for "Enthält je Einheit" Tür-Zeile
const enthDoorLabel = doorVariantText || "Universal / Standard Tür";


    // average unit price per door (only door materials)
    const doorUnitPrice =
      hasDoor && doorQty > 0 ? doorMaterialsTotal / doorQty : 0;

    //  collect all Haltegriff lines (40 / 60 / 80 cm)
    const grabIds = ["CLPESG30", "CLPESG40", "CLPESG60", "CLPESG80"];
    const grabLines = docxLines.filter((l) =>
      grabIds.includes(String(l.productId || l.id || "").trim()),
    );

    // Freier Posten (BWT) → aus materials, markiert mit source = "BWT_EXTRA"
    const extraLines = docxLines.filter(
      (l) => String(l.source || "").trim() === "BWT_EXTRA",
    );

    // Alle Zusatzartikel (Haltegriffe + Freier Posten BWT)
    const additionalLines = [...grabLines, ...extraLines];

    // These will show under "Enthält je Einheit" in the template
    const EnthExtraItems = additionalLines.map((line) => {
      // strip leading "- " if present in the label
      const rawLabel = String(line.label || "").trim();
      const cleaned = rawLabel.replace(/^-\s*/, "");
      return { Text: cleaned };
    });

    // Map productId -> human name
   const grabLabelMap = {
  CLPESG30: "Haltegriff 30 cm",
  CLPESG40: "Haltegriff 40 cm",
  CLPESG60: "Haltegriff 60 cm",
  CLPESG80: "Haltegriff 80 cm",
};


    // Build a unique list of names for the selected grab bars
    const grabLabelsUnique = [
      ...new Set(
        grabLines.map((l) => {
          const id = String(l.productId || l.id || "").trim();
          return grabLabelMap[id] || "";
        }),
      ),
    ].filter(Boolean);

    // Build the actual Bullet7 text
    let bullet7Text = "";
    if (grabLabelsUnique.length === 1) {
      // e.g. "Montage Haltegriff 40 cm"
      bullet7Text = `Montage ${grabLabelsUnique[0]}`;
    } else if (grabLabelsUnique.length > 1) {
      // e.g. "Montage Haltegriffe (40 cm, 60 cm)"
      const sizes = grabLabelsUnique.map((t) => t.replace("Haltegriff ", "")); // "40 cm"
      bullet7Text = `Montage Haltegriffe (${sizes.join(", ")})`;
    }

    const hasAnyGrab = grabLines.length > 0;

    // Free-text "Weitere Arbeiten" from the BWT Arbeiten tab, appended after
    // the Extra-Arbeitszeit bullets.
    const BwtArbeitenTasks = (Array.isArray(bwt?.extraTasks) ? bwt.extraTasks : [])
      .map((t) => String(t || "").trim())
      .filter(Boolean)
      .map((t) => ({ Text: t }));
    const BwtAllExtraTasks = [...ExtraAzTasks, ...BwtArbeitenTasks];

    // --- Tür row (Pos 001) ---
    if (hasDoor) {
      const roundTripKm = Number(services?.distanceKm || 0);
      const EnthKmQty = formatPlain(roundTripKm);
      const doorQtyPlain = formatPlain(doorQty);

      // "Summe Leistungen" from pricing.js (already incl. BWT + Extra Arbeitszeit)
      const serviceSum = Number(services?.sum || 0) || 0;
      const bwtPos001 =
        bonusGross + netAfterRabatt_and_Bonus +
        (hasGrabDisplay ? grabBonusTotal - Number(computed?.grabBonusReal || 0) : 0);

      BwtRows.push({
        Pos: "001",
        Menge: formatQty(doorQty),

        // add Summe Leistungen to both unit price and total to the door price 
        // Pre-bonus value; the Aktion-Haltegriff counts with its display value.
        Einheitspreis: fmtCurrency(bwtPos001), //Einheitspreis: fmtCurrency(doorUnitPrice + serviceSum)
        Gesamt: fmtCurrency(bwtPos001), // fmtCurrency(doorMaterialsTotal + serviceSum)

        Title: "Liefern und Montieren einer Badewannentür",
        Bullet1: bullet1Text,
        Bullet2: "inkl. dazugehörige Materialien",
        Bullet3: "inkl. An- & Abfahrten / Dieselzuschlag",
        Bullet4: "inkl. Bereitstellung Maschinen / Werkzeug",
        Bullet5: "inkl. Vorhaltung und Beräumung der Baustelle",
        Bullet6: "inkl. Lieferkosten",

        // Bullet7 only if at least one Haltegriff gewählt ist
        HasBullet7: !!bullet7Text,
        Bullet7: bullet7Text,

        // Extra Arbeitszeit bullets + free-text "Weitere Arbeiten" (Arbeiten tab)
        HasExtraTasks: BwtAllExtraTasks.length > 0,
        ExtraTasks: BwtAllExtraTasks,

        EnthKmQty,
        EnthDeliverQty: doorQtyPlain,
        EnthDoorQty: doorQtyPlain,
        EnthDoorLabel: enthDoorLabel,
        EnthKleinQty: doorQtyPlain,
        EnthExtraItems,
      });
    }

  }

  // -------- END of BWT-specific Angebotspositionen --------

  const ZoneChosen = services?.zoneLabel || "";
  const DistanceKm =
    services &&
    services.distanceKm !== undefined &&
    services.distanceKm !== null
      ? services.distanceKm
      : Number(b.distanceKm ?? 0) || 0;
  const LaborHours =
    services &&
    services.laborHours !== undefined &&
    services.laborHours !== null
      ? services.laborHours
      : Number(b.laborHours ?? 0) || 0;
  const LaborRate = services?.laborRate ?? 0;

  const hasRabatt = (rabattAmount ?? 0) > 0;
  const hasBonus = (bonusGross ?? 0) > 0;

  // --- bonus detection (prefer pricing flags, fallback to payload.rabatt) ---
  const pricingFlags = computed?.flags || {};
  const payloadRabatt = body?.rabatt || {};

  const hasBonusGrab = Boolean(
    pricingFlags.bonusGrab ?? payloadRabatt.bonusGrab ?? false,
  );

  // Pricing reports the Neukundenbonus it actually applied (0 below the
  // threshold); older saved pricing lacks it → fall back to the flag.
  const hasBonus300 = computed?.bonusNeuNet != null
    ? Number(computed.bonusNeuNet) > 0
    : Boolean(pricingFlags.bonus300 ?? payloadRabatt.bonus300 ?? false);
  const bonusNeuNet = Number(computed?.bonusNeuNet ?? 252.1);
  const bonusNeuPreis = `-${bonusNeuNet.toFixed(2).replace(".", ",")} €`;
  const bonusNeuDetail = `-- Rabatt von ${Number(computed?.bonusNeuGross ?? 300).toLocaleString("de-DE")} € ab einem Gesamtwert von ${Number(computed?.bonusNeuThreshold ?? 3000).toLocaleString("de-DE")}`;

  // Assemble up to two rows; first present gets pos "003", second "004"
  const BonusRows = [];

  // 001 = Arbeiten, 002 = Material (beide fest im Template) → Bonus startet bei 003
  let pos = "003";

  if (hasGrabDisplay ? grabBonusTotal > 0 : hasBonusGrab) {
    BonusRows.push({
      Bonus: pos,
      BonusMenge: "1 Stk",
      // New rule (only the 30 cm value free) → new wording; older offers keep
      // the text they were sent with.
      BonusLabel: body?.pricingRules?.grabBonusRefId ? "Aktion" : "Aktion: Haltegriff",
      BonusDetail: body?.pricingRules?.grabBonusRefId
        ? "Haltegriff-Bonus - für Ihre Sicherheit 175 € Rabatt auf Ihren gewählten Haltegriff"
        : "1 Haltegriff gratis im Wert von 175 € inkl. Lieferung und Montage",
      preis: hasGrabDisplay ? `-${fmtCurrency(grabBonusTotal)}` : "0,00 €",
      gesamt: hasGrabDisplay ? `-${fmtCurrency(grabBonusTotal)}` : "0,00 €",
    });
    pos = "004";
  }

  if (hasBonus300) {
    BonusRows.push({
      Bonus: pos,
      BonusMenge: "1 Stk",
      BonusLabel: "Neukundenbonus:",
      BonusDetail: bonusNeuDetail,
      preis: bonusNeuPreis,
      gesamt: bonusNeuPreis,
    });
  }

  // Set hasBonus based on whether we actually have rows to render
  const hasBonusrows = BonusRows.length > 0;

  // --- Selbstkostenanteil for DOCX ---
  const toNum = (v) =>
    typeof v === "number" ? v : Number(String(v || "").replace(",", ".")) || 0;

  const subsidyAmountNum = toNum(computed?.subsidyAmount);
  const totalNum = toNum(computed?.total);
  const selfPayAmountNum = toNum(computed?.selfPayAmount);

  const SelbstkostenanteilFmt = fmtCurrency(selfPayAmountNum);
  const Zuschusskrankenkasse = fmtCurrency(subsidyAmountNum);

  // Show line iff a subsidy actually applied
  const hasZuschuss = subsidyAmountNum > 0;

  // Build the summary rows exactly as you want them to appear:
  /*const baseTotals = [
    {
      label: hasRabatt ? 'Nettobetrag (ohne Rabatt)' : 'Nettobetrag',
      value: fmtCurrency(netBeforeDiscount)
    },
    ...(hasRabatt ? [{ label: 'Rabatt', value: fmtCurrency(rabattAmount) }] : []),
    { label: 'zzgl. 19% MwSt.', value: fmtCurrency(vatOnNet) },
    { label: 'Gesamtsumme', value: fmtCurrency(total) },
    ...(hasRabatt ? [{ label: 'Gesamtbetrag nach Materialrabatt', value: fmtCurrency(totalAfterRabatt) }] : []),
    ...(hasBonus ? [{ label: 'Gesamtbetrag nach Neukundenbonus', value: fmtCurrency(totalAfterBonus) }] : []),
    ...(hasZuschuss ? [{ label: 'Zuschuss Krankenkasse', value: Zuschusskrankenkasse }] : []),
    ...(hasZuschuss ? [{ label: 'Selbstkostenanteil', value: SelbstkostenanteilFmt }] : []),
  ]; */

  // Pick Regie-Stundensatz based on payer
  const payerNorm = String(PayerKind || "").toUpperCase();
  const isKK = payerNorm === "KK" || payerNorm === "KASSENKUNDE";
  const isSZ = payerNorm === "SZ" || payerNorm === "SELBSTZAHLER";

  const baseTotals = [
    { label: "Nettobetrag", value: fmtCurrency(netAfterRabatt_and_Bonus) },
    { label: "zzgl. 19% MwSt.", value: fmtCurrency(vatOnNet) },
    { label: "Gesamtsumme", value: fmtCurrency(total) },
    // Kassenkunde: Zuschuss und Eigenanteil als eigene Zeilen, immer sichtbar
    // (bei BWT, HL und BL nicht gewünscht — dort endet die Tabelle mit der
    // Gesamtsumme, der Eigenanteil steht darunter im {#hasSubsidyLine}-Satz).
    // Zuschuss zeigt den vollen Anspruch (4180 € / 8360 €), reduziert um
    // bereits genutzte Wohnumfeld-Beträge (subsidyAmount_max aus pricing.js)
    // — bewusst NICHT auf die Gesamtsumme gedeckelt, damit bei "Nein" immer
    // 4180/8360 steht statt der (kleineren) Gesamtsumme.
    ...(isKK && offerKey !== "bwt" && offerKey !== "hl" && offerKey !== "bl"
      ? [
          {
            label:
              "Ihr voraussichtlicher Zuschuss nach §40 SGB XI abzüglich bereits erhaltener Leistung",
            value: fmtCurrency(
              toNum(computed?.subsidyAmount_max ?? computed?.subsidyAmount),
            ),
          },
          {
            label: "Ihr Eigenanteil",
            value: SelbstkostenanteilFmt,
          },
        ]
      : []),
  ];

  // mark every second row (0-based: 1,3,5,...) as "alt"
  const Totals = baseTotals.map((r, i) => ({
    ...r,
    isAlt: i % 2 === 0,
    isGesamtsumme: r.label === "Gesamtsumme",
    // Stable hook for the docx template to give this exact row its own
    // formatting (blue box), independent of isAlt/row position.
    isEigenanteil: r.label === "Ihr Eigenanteil",
    // Groups Zuschuss + Eigenanteil into their own table, apart from the
    // Nettobetrag/MwSt/Gesamtsumme table (BU-KK offer layout).
    isSubsidyRow: r.label === "Ihr Eigenanteil" || r.label.startsWith("Ihr voraussichtlicher Zuschuss"),
  }));

  // Flat placeholders for the BU-KK docx template, which renders Zuschuss/
  // Eigenanteil as two static rows in their own table (no docxtemplater loop)
  // rather than looping over Totals — mirrors the already-existing flat
  // Nettobetrag/MwSt/Gesamtsumme/Selbstkostenanteil placeholders below.
  const hasSubsidyTotals = isKK;
  const IhrZuschussFmt = fmtCurrency(
    toNum(computed?.subsidyAmount_max ?? computed?.subsidyAmount),
  );

  const BASE_SELF_PAY_SENTENCE =
    "Dieser wird bei Auftragsbestätigung vorab fällig.";

  // Vermieter-Zustimmung: same condition as the "Wichtige Hinweise" sentence below.
  const needsLandlord =
    (!offerKey || ["bu", "bwt", "hl"].includes(offerKey)) &&
    toBoolish(b.vermieterGenehmigungErforderlich) &&
    b.vermieterGenehmigung !== "Ja";
  const KK_INVOICE_LINE =
    "Sie erhalten für Ihren Eigenanteil eine eigene Rechnung. Bitte zahlen Sie erst nach Erhalt und geben Sie die Rechnungsnummer im Verwendungszweck an.";

  // KK, Eigenanteil >= Schwelle: Wahlmöglichkeit Flexibel (50/50) oder Sparen (100 % Skonto).
  // "O …" lines are the options (ticked by mapPayLines / signing), "•" lines are their details.
  const PARA_kk_uber2000_LINES = [
    "Wählen Sie, wie Sie Ihren Eigenanteil begleichen möchten (bitte ankreuzen):",
    "O Flexibel:",
    "• 50 % vorab*, 50 % nach Fertigstellung",
    "• ohne Abzug",
    "O Sparen:",
    "• 100 % vorab*",
    "• abzüglich 2 % Skonto",
    needsLandlord
      ? "* Erst wenn alles sicher ist: Zahlung fällig nach Zusage Ihrer Krankenkasse und Zustimmung Ihres Vermieters. Vorher entstehen Ihnen keine Kosten."
      : "* Erst wenn alles sicher ist: Zahlung fällig nach Zusage Ihrer Krankenkasse. Vorher entstehen Ihnen keine Kosten.",
    KK_INVOICE_LINE,
  ];

  // KK, Eigenanteil < Schwelle: keine Wahl, 100 % sofort ohne Skonto (kein Ankreuzen nötig)
  const PARA_kk_unter2000_LINES = [
    "Zahlungsbedingungen für den Eigenanteil:",
    "100 % sofort, ohne Skonto",
    KK_INVOICE_LINE,
  ];

  // SZ: Selbstzahler-Zahlungsbedingungen (20/30/40 % Anzahlung)
  const PARA_sz_LINES = [
    "Wählen Sie aus folgenden Zahlungsbedingungen (bitte ankreuzen):",
    "O 20 % Anzahlung - ohne Abzug oder",
    "O 30 % Anzahlung abzüglich 1 % Skonto vom Anzahlungsbetrag oder",
    "O 40 % Anzahlung abzüglich 2 % Skonto vom Anzahlungsbetrag",
    "Für die Anzahlung wird eine separate Rechnung erstellt. Die Zahlung bitte erst nach Erhalt dieser Rechnung unter Angabe der Rechnungsnummer im Verwendungszweck durchführen.",
  ];

  // Default: nichts anzeigen
  let SelfPayLines = [];

  // Optional: vom Kunden gewählte Zahlungsbedingung (0-basiert über die "O"-Zeilen).
  // Wird beim Online-Signieren gesetzt; leer => alle Optionen bleiben "O".
  const selectedPayIdx = Number.isFinite(Number(b.selectedPaymentTermIdx))
    ? Number(b.selectedPaymentTermIdx)
    : -1;

  // Map the payment lines, ticking the chosen "O" line (option index is 0-based
  // over the "O …" lines, i.e. the title line at idx 0 is skipped).
  const mapPayLines = (lines) => {
    let optionIdx = -1;
    return lines.map((text, idx) => {
      let out = text;
      if (idx > 0 && /^O\s/.test(text)) {
        optionIdx += 1;
        if (optionIdx === selectedPayIdx) out = text.replace(/^O\s/, "☒ ");
      }
      // "•" lines render as a real Word list item (IsBullet paragraph in the template).
      const IsBullet = /^•\s/.test(out);
      return { Text: IsBullet ? out.replace(/^•\s+/, "") : out, IsTitle: idx === 0, IsBullet };
    });
  };

  // Kassenkunde (KK): KK-Block nur wenn ein Eigenanteil anfällt;
  // unter der Schwelle nur die 100%-Zeile ohne Auswahlmöglichkeit.
  if (isKK && selfPayAmountNum > 0) {
    const kkLines =
      selfPayAmountNum >= cfg.get("KK_PAYMENT_THRESHOLD", 2000)
        ? PARA_kk_uber2000_LINES
        : PARA_kk_unter2000_LINES;
    SelfPayLines = mapPayLines(kkLines);
  }
  // Selbstzahler (SZ): immer den SZ-Block anzeigen
  else if (isSZ) {
    SelfPayLines = mapPayLines(PARA_sz_LINES);
  }

  // Prefer explicit rates per payer; fallback to computed laborRate if neither was selected yet
  let regieRateNum;
  // Regie-Stundensatz ist für KK und SZ gleich (69,50 € netto)
  if (isKK || isSZ) regieRateNum = 69.5;
  else regieRateNum = Number(services?.laborRate) || 0;

  // Format exactly like "69,50€" (no space) to match your paragraph
  const RegieRateFmt = regieRateNum
    ? `${regieRateNum.toFixed(2).replace(".", ",")}€`
    : "";

  // ---- Address block ({KundenAnschrift}) + letter greeting ({GreetingLine}) ----
  // The template holds each as a single placeholder (linebreaks:true renders \n).
  // For one person the composed value is byte-identical to the legacy
  // {Anrede}\n{Vorname} {Nachname} / {Greeting} {Nachname} layout. For two
  // persons both names are included. The Zusammenfassung fields (kundenName /
  // greetingLine) are free-text overrides that win when present.
  // AH has its own "2 Personen" switch + p2* fields (Kundendaten); BU uses
  // twoPersons + partner*. Both feed the same composition below.
  const _isAhOffer = /^ah/.test(String(body.activeOffer || "").toLowerCase());
  const _sal = b.salutation || "";
  const _pSal = (_isAhOffer ? b.p2Salutation : b.partnerSalutation) || "";
  const _pLast = (_isAhOffer ? b.p2LastName : b.partnerLastName) || "";
  const _custName = [b.firstName, b.lastName].filter(Boolean).join(" ").trim();
  const _partnerName = [_isAhOffer ? b.p2FirstName : b.partnerFirstName, _pLast]
    .filter(Boolean).join(" ").trim();
  const _isTwo =
    (_isAhOffer ? b.ahZweiPersonen === "on" || b.ahZweiPersonen === true : !!b.twoPersons) &&
    !!_partnerName;

  const _nameFrag = (sal, name) => [sal, name].filter(Boolean).join(" ").trim();
  const _greetOne = (sal) =>
    sal === "Frau" ? "Sehr geehrte Frau"
    : sal === "Herr" ? "Sehr geehrter Herr"
    : sal === "Familie" ? "Sehr geehrte Familie"
    : "Guten Tag";
  const _greetFrag = (sal, last) => {
    const l = (last || "").trim();
    if (sal === "Frau") return `sehr geehrte Frau ${l}`.trim();
    if (sal === "Herr") return `sehr geehrter Herr ${l}`.trim();
    if (sal === "Familie") return `sehr geehrte Familie ${l}`.trim();
    return "sehr geehrte Damen und Herren";
  };

  const _kundenNameOverride = String(b.kundenName || "").trim();
  const _greetingOverride = String(b.greetingLine || "").replace(/,\s*$/, "").trim();

  const KundenAnschrift =
    _kundenNameOverride ||
    (_isTwo
      ? `${_nameFrag(_sal, _custName)} und ${_nameFrag(_pSal, _partnerName)}`.trim()
      : [_sal, _custName].filter(Boolean).join("\n"));

  let GreetingLine;
  if (_greetingOverride) {
    GreetingLine = _greetingOverride;
  } else if (_isTwo) {
    const two = `${_greetFrag(_sal, b.lastName)}, ${_greetFrag(_pSal, _pLast)}`;
    GreetingLine = two.charAt(0).toUpperCase() + two.slice(1);
  } else {
    GreetingLine = [_greetOne(_sal), b.lastName].filter(Boolean).join(" ").trim();
  }

  return {
    // Address / meta
    KundenAnschrift,
    GreetingLine,
    Anrede: b.salutation || "",
    Vorname: b.firstName || "",
    Nachname: b.lastName || "",
    PartnerAnrede: _pSal,
    PartnerVorname: (_isAhOffer ? b.p2FirstName : b.partnerFirstName) || "",
    PartnerNachname: _pLast,
    PflegegradKunde: b.pflegegrad || "",
    PflegegradPartner: (_isAhOffer ? b.p2Pflegegrad : b.partnerPflegegrad) || "",
    KrankenkasseKunde: b.kassenkundeName || "",
    KrankenkassePartner: b.partnerKassenkundeName || "",
    Adresse: b.street || "",
    Stadt: b.city || "",
    PLZ: b.postalCode || "",
    Datum: fmtDateDE(b.date),
    ValidityDate: ValidityDateFormatted, 
    // Signature fields for DOCX image template tags
    SignatureImage: hasSignature ? sig.dataUrl : null,
    OurSignatureImage: ourSignatureDataUrl,
    SignaturePresentText: hasSignature ? "" : "Unterschrift fehlt",
    SignatureDate: signatureDateFmt,
    Ansprechpartner: (b.emc2_contact || "").trim(),
    Kundennummer: body.auftragId || b.customerNumber || b.bitrixContactId || "",
    // "Referenz" in Angebot.docx (BU) + AH-Angebot.docx = Bitrix deal.
    DealId: body.auftragId || body.dealId || b.dealId || "",
    Greeting:
      b.salutation === "Frau"
        ? "Sehr geehrte Frau"
        : b.salutation === "Herr"
          ? "Sehr geehrter Herr"
          : b.salutation === "Familie"
            ? "Sehr geehrter Familie"
            : "Guten Tag",
    Angebotsnummer: body.offerNumber || `ANG-${Date.now()}`,
    PflegekasseAntrag: b.pflegekasseAntrag || "",
    PflegekasseGenehmigung: b.pflegekasseGenehmigung || "",
    PflegekasseEmc2Antrag: b.pflegekasseEmc2Antrag || "",
    Wohnsituation: b.wohnsituation || "",
    VermieterGenehmigung: b.vermieterGenehmigung || "",
    Wohnungszugang: b.wohnungszugang || "",
    StockwerkBad:
      b.stockwerkBad === "Sonstiges"
        ? (b.stockwerkBadSonst || "")
        : (b.stockwerkBad || ""),
    ParkenMoeglich: b.parkenMoeglich || "",
    ParksituationHinweis: b.parksituationHinweis || "",

    // Legacy/optional price fields
    Arbeit: fmtCurrency(services?.sum ?? 0),
    Material: fmtCurrency(materials?.sum ?? 0),

    // Text blocks
    Long1: tb.long1 ?? "",
    Long3: tb.long3 ?? "",
    Long: tb.long ?? "",

    // Totals (single placeholders)
    Nettobetrag,
    Rabatt,
    MwSt,
    Gesamtsumme,
    Selbstkostenanteil,
    Zuschusskrankenkasse,
    Gesamtsummerabatt,

    // Computed summary
    // eslint-disable-next-line no-dupe-keys
    Nettobetrag: fmtCurrency(netAfterRabatt_and_Bonus),
    MarkupPct: MarkupPctStr,
    MarkupValue,
    TravelValue,

    // Items (legacy)
    Items: (items || []).map((i) => ({
      ProduktId: i.productId,
      Menge: i.qty,
      Einzelpreis: fmtCurrency(i.unitPrice),
      Zwischensumme: fmtCurrency(i.lineTotal),
    })),
    ProdukteZwischensumme: fmtCurrency(productsSubtotal),

    // Service position
    ServicePosTitle,
    ServiceUnitPrice,
    ServiceTotal,

    PrimaryServiceLines,
    IncludedServiceLines,
    HasIncluded,

    // Materials position
    MaterialsPosTitle,
    MaterialsUnitPrice,
    MaterialsTotal,
    MaterialsLines,

    // Meta
    PayerKind,
    ZoneChosen,
    DistanceKm,
    LaborHours,
    LaborRate: LaborRate ? `${LaborRate.toFixed(2)} €` : "",

    // for summary rows / conditionals
    hasRabatt,
    hasBonus,
    hasBonusrows,
    Totals,
    BonusRows,

    // for selbstkostenanteil.
    // eslint-disable-next-line no-dupe-keys
    Selbstkostenanteil: SelbstkostenanteilFmt, // keeps {Selbstkostenanteil} working
    SelbstkostenanteilFmt, // if you use this tag directly
    // eslint-disable-next-line no-dupe-keys
    Zuschusskrankenkasse, // formatted subsidy for template
    hasSubsidyLine: hasZuschuss,

    // BU-KK offer: Zuschuss/Eigenanteil rendered as their own static table,
    // separate from the Nettobetrag/MwSt/Gesamtsumme table — flat tags so
    // the docx template doesn't need a loop for these two fixed rows.
    hasSubsidyTotals,
    IhrZuschussFmt,

    // Textblock zur Fälligkeit des Eigenanteils unter oder nach 2000 fur kk
    SelfPayLines,

    // Free-text lines the user added after "Wichtige Hinweise" (payload.offerOverrides.extraHinweise)
    ExtraHinweise: (Array.isArray(body?.offerOverrides?.extraHinweise) ? body.offerOverrides.extraHinweise : [])
      .map((t) => String(t ?? "").trim())
      .filter(Boolean)
      .map((Text) => ({ Text })),

    // for Regie-Stundensatz
    RegieRateFmt,
    // for the toggle is on (ebenerdigNote / ebenerdigeMontage)
    // Nur Badumbau — bei BWT/HL/BL nie (Wichtige Hinweise).
    // Gleiche Bedingung für DOCX/PDF und Online-Signing (signing-docs.js liest dieses Feld):
    // Toggle an UND Duschwanne im Angebot (Wanne gewählt + Schalter nicht aus, oder Arbeiten-Zeile).
    EbenerdigHinweis:
      ["bwt", "hl", "bl"].includes(offerKey) ||
      !hasDuschwanne
        ? []
        : EbenerdigHinweis,

    // "Wichtige Hinweise" — Doku: docs/vermieter-genehmigung.md
    // Vermieter-Satz: BU/BWT/HL, Checkbox an und Genehmigung liegt nicht schon vor.
    VermieterZustimmungHinweis:
      (!offerKey || ["bu", "bwt", "hl"].includes(offerKey)) &&
      toBoolish(b.vermieterGenehmigungErforderlich) &&
      b.vermieterGenehmigung !== "Ja",
    // Pflegekassen-Bewilligungs-Satz: alle Kassenkunden-Angebote.
    IsKassenkunde: isKK,

    // BWT table rows (used only in Angebot-BWT.docx)
    BwtRows,
    //BwtGrabRows,

    // BWT specific additions (existing free text)
    BwtFreeText: (bwt.bwtNote || "").trim(),

    // compute raw texts once
    // (you can also move these consts above the return if you prefer)
    BwtSteelNote:
      bwt.bwtSteelNoteEnabled === true || bwt.bwtSteelNoteEnabled === "on"
        ? (bwt.bwtSteelNoteText || "").trim()
        : "",
    BwtSteelNoteEnabled:
      bwt.bwtSteelNoteEnabled === true || bwt.bwtSteelNoteEnabled === "on",

    BwtProxyNote:
      bwt.bwtProxyNoteEnabled === true || bwt.bwtProxyNoteEnabled === "on"
        ? (bwt.bwtProxyNoteText || "").trim()
        : "",
    BwtProxyNoteEnabled:
      bwt.bwtProxyNoteEnabled === true || bwt.bwtProxyNoteEnabled === "on",

    // ── AH (Alltagshilfe) data ──────────────────────────────────────────
    ...(await buildAhOfferDataFor(body, { fmtCurrency, haushaltTasks: AH_GENERIC_HAUSHALT_TASKS, begleitungTasks: AH_GENERIC_BEGLEITUNG_TASKS })), // v2: ADR 028
  };
}

// ── AH task label lookup (mirrors script.js ALLTAGSTASKS + BEGLEITUNG_TASKS) ──
const AH_TASK_LABELS = {
  // Haushaltsnahedienstleistungen
  wohnungsreinigung: "Wohnungsreinigung (Staubsaugen, Wischen, Bad, Küche)",
  fensterputzen: "Fenster putzen",
  waeschewaschen: "Wäsche waschen, aufhängen, bügeln",
  einkaufen: "Einkaufen (Lebensmittel, Drogerie, Apotheke)",
  kochen: "Kochen / Mahlzeiten zubereiten",
  geschirrspuelen: "Geschirr spülen / Küche aufräumen",
  muell: "Müll rausbringen / Mülltrennung",
  waeschereinigung: "Wäsche zum Reinigungsdienst bringen/abholen",
  post: "Post holen und sortieren",
  haustiere: "Haustierversorgung (Füttern, Gassi gehen)",
  // Alltagsbegleitung
  arzttermine: "Begleitung zu Arztterminen",
  behoerdengaenge: "Begleitung zu Behördengängen",
  einkaufen_begl: "Begleitung zum Einkaufen (gemeinsam)",
  spaziergaenge: "Spaziergänge / Bewegung an der frischen Luft",
  gesellschaft: "Gesellschaft leisten / Gespräche führen",
  vorlesen: "Vorlesen (Zeitung, Bücher)",
  aktivitaeten: "Gemeinsame Aktivitäten (Spiele, Basteln, Kochen)",
  gedaechtnis: "Gedächtnistraining / kognitive Aktivierung",
  korrespondenz: "Unterstützung bei Korrespondenz (Briefe, Formulare)",
  fahrdienste: "Fahrdienste (zum Friedhof, Friseur, Veranstaltungen)",
  entlastung: "Entlastung pflegender Angehöriger (stundenweise Betreuung)",
};

// ── Fixed generic task bullet lists shown in the PDF (independent of svc.tasks selection) ──
const AH_GENERIC_HAUSHALT_TASKS = [
  "Reinigungsarbeiten",
  "Fenster putzen",
  "Böden saugen und wischen",
  "Wäschepflege",
  "etc.",
];
const AH_GENERIC_BEGLEITUNG_TASKS = [
  "Begleitung zu Terminen (Arzt, Friseur, o.ä.)",
  "gemeinsame Freizeitgestaltung",
  "Begleitung bei der Pflege sozialer Kontakte",
  "Einkäufe oder Besorgungen",
  "10-Minuten-Aktivierung",
  "leichte Gartenarbeiten (nach Absprache)",
];

// ── AH pricing constants (mirrors script.js computeAHGesamt) ──────────────
const AH_FREQ = {
  "Wöchentlich":      52 / 12,
  "14-tägig":         26 / 12,
  "alle drei Wochen": 52 / 3 / 12,
  "Monatlich":        1,
  "Vierteljährlich":  4 / 12,
  "Halbjährlich":     2 / 12,
  "Jährlich":         1 / 12,
};
const AH_ANFAHRT_PER_EINSATZ = 7.96;
const AH_STUNDENSATZ_HND     = 40.56;
const AH_STUNDENSATZ_AB      = 53.04;
// Sätze oben sind netto; Selbstzahler sehen zzgl. 7 % MwSt. (Buchhaltung, 10/2026)
const AH_MWST_SATZ           = 0.07;

function r2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }

// Parse "HH:MM" or decimal string → decimal hours
function parseHHMM(str) {
  if (!str) return 0;
  const s = String(str).trim();
  const colonIdx = s.indexOf(":");
  if (colonIdx !== -1) {
    const h = parseInt(s.slice(0, colonIdx), 10) || 0;
    const m = parseInt(s.slice(colonIdx + 1), 10) || 0;
    return h + m / 60;
  }
  return parseFloat(s) || 0;
}

// Format decimal hours as "H:MM h"
function fmtHHMM(hours) {
  if (!hours || !Number.isFinite(hours) || hours <= 0) return "";
  const h = Math.floor(hours);
  const m = Math.round((hours - h) * 60);
  return `${h}:${String(m).padStart(2, "0")} h`;
}

// Format a count as German decimal (e.g. 4.33 → "4,33")
function fmtCount(n) {
  if (!n || !Number.isFinite(n)) return "";
  return n.toFixed(2).replace(".", ",");
}

const AH_SERVICE_ORDER = { Haushaltsnahedienstleistungen: 0, Alltagsbegleitung: 1 };

function buildAhData(body) {
  const ah = body?.ah || {};
  // HD always prints before AB, regardless of the order they were added in.
  const rawServices = (Array.isArray(ah.services) ? ah.services : [])
    .slice()
    .sort((a, b) => (AH_SERVICE_ORDER[a.type] ?? 99) - (AH_SERVICE_ORDER[b.type] ?? 99));
  const ahNote = (ah.ahNote || "").trim();

  // One-way travel time per visit — use zone billing minutes (ahTravelZone → billMin = (zone-1)*10+10)
  // if zone is set; otherwise fall back to raw routing time. Hinfahrt only (return trip not billed).
  const zoneNum = parseInt(body?.Arbeitszeit?.ahTravelZone || "0") || 0;
  const travelTimeH = zoneNum > 0
    ? ((zoneNum - 1) * 10 + 10) / 60
    : parseHHMM(body?.Arbeitszeit?.travelTimeHHMM || "");

  // ── Compute AH pricing (same logic as computeAHGesamt on frontend) ──────
  function computeAhSvc(svc) {
    let totalEinsaetze = 0, totalMonatlichH = 0;
    if (!svc) return { totalEinsaetze, totalMonatlichH };
    const scheds = Array.isArray(svc.schedules) ? svc.schedules : [];
    scheds.forEach((sched) => {
      const dauerH = parseHHMM(sched.dauer);
      const freq   = AH_FREQ[sched.regelmaessigkeit] || 0;
      if (!dauerH || !freq) return;
      totalEinsaetze  += freq;
      totalMonatlichH += (dauerH + travelTimeH) * freq;
    });
    return { totalEinsaetze, totalMonatlichH };
  }

  const hndSvc = rawServices.find((s) => s.type === "Haushaltsnahedienstleistungen");
  const abSvc  = rawServices.find((s) => s.type === "Alltagsbegleitung");

  const hnd = computeAhSvc(hndSvc);
  const ab  = computeAhSvc(abSvc);

  // Same visit as HnD: on shared days (min of both visit counts) HnD keeps the
  // trip — Anfahrt and Reisezeit — so AB bills neither for those visits.
  // Mirrors computeAHGesamt in script.js.
  const abCombinedVisit    = !!(abSvc && abSvc.combinedVisit);
  const abSharedEinsaetze  = abCombinedVisit ? Math.min(hnd.totalEinsaetze, ab.totalEinsaetze) : 0;
  ab.totalMonatlichH       = Math.max(0, ab.totalMonatlichH - abSharedEinsaetze * travelTimeH);
  const abAnfahrtEinsaetze = ab.totalEinsaetze - abSharedEinsaetze;

  const totalMonatlichH = (hnd.totalMonatlichH || 0) + (ab.totalMonatlichH || 0);
  const totalEinsaetze  = (hnd.totalEinsaetze  || 0) + abAnfahrtEinsaetze;

  const anfahrtTotal    = r2(hnd.totalEinsaetze * AH_ANFAHRT_PER_EINSATZ);
  const leistungenTotal = r2(hnd.totalMonatlichH * AH_STUNDENSATZ_HND);
  const abAnfahrtTotal    = r2(abAnfahrtEinsaetze * AH_ANFAHRT_PER_EINSATZ);
  const abLeistungenTotal = r2(ab.totalMonatlichH * AH_STUNDENSATZ_AB);
  const gesamt = r2(anfahrtTotal + leistungenTotal + abAnfahrtTotal + abLeistungenTotal);

  // ── Eigenanteil (Kassenkunde) — mirrors computeAHGesamt in script.js ────
  // Only sources the consultant confirmed on the Finanzierung step count:
  // Entlastungsbetrag § 45b (×2 for "2 Personen mit Pflegegrad"),
  // Verhinderungspflege § 39, Umwidmung § 45a Abs. 4.
  const finAh = body?.Finanzierung || {};
  const on = (v) => v === "on" || v === true;
  const isKassenkunde =
    String(body?.Kundendaten?.payer || "").toUpperCase() === "KASSENKUNDE";
  const ebProPerson = Number(cfg.get("ENTLASTUNGSBETRAG_MONAT", 131)) || 0;
  const kd = body?.Kundendaten || {};
  const zweiPersonen = on(kd.ahZweiPersonen);
  const entlastungsbetrag =
    isKassenkunde && on(finAh.ahEntlastungsbetragNutzen)
      ? ebProPerson * (zweiPersonen ? 2 : 1)
      : 0;
  const verhinderungspflege = isKassenkunde ? Number(finAh.ahVerhinderungspflegeMonat) || 0 : 0;
  const umwidmung =
    isKassenkunde && on(finAh.ahUmwidmungBeantragt) ? Number(finAh.ahUmwidmungBetrag) || 0 : 0;
  const abzug = r2(entlastungsbetrag + verhinderungspflege + umwidmung);
  const ahEigenanteil = r2(Math.max(0, gesamt - abzug));
  const hasEigenanteil = gesamt > 0 && abzug > 0;
  const abzugParts = [];
  if (entlastungsbetrag > 0) {
    abzugParts.push(
      zweiPersonen
        ? `Entlastungsbetrag § 45b SGB XI (2 × ${fmtCurrency(ebProPerson)})`
        : "Entlastungsbetrag § 45b SGB XI",
    );
  }
  if (verhinderungspflege > 0) abzugParts.push("Verhinderungspflege § 39 SGB XI");
  if (umwidmung > 0) abzugParts.push("Umwidmung § 45a Abs. 4 SGB XI");
  const abzugLabel = "abzgl. " + abzugParts.join(", ");

  // Selbstzahler: Netto / MwSt. / Brutto ausweisen (Kassenkunde unverändert)
  const isSelbstzahler =
    String(body?.Kundendaten?.payer || "").toUpperCase() === "SELBSTZAHLER";
  const ahMwst = r2(gesamt * AH_MWST_SATZ);
  const ahBrutto = r2(gesamt + ahMwst);

  // ── Build per-service rows ──────────────────────────────────────────────
  const AhServices = rawServices.map((svc, idx) => {
    const isHaushalt   = svc.type === "Haushaltsnahedienstleistungen";
    const isBegleitung = svc.type === "Alltagsbegleitung";

    const title    = isHaushalt   ? "Angebot zur Unterstützung im Haushalt"
                   : isBegleitung ? "Angebot zur Unterstützung im Alltag"
                   : svc.type || "Dienstleistung";
    const subtitle = isHaushalt   ? "– Haushaltsnahe Dienstleistung*"
                   : isBegleitung ? "– Alltagsbegleitung*"
                   : "";

    // Task labels — fixed generic list per category, independent of which
    // checkboxes the customer actually selected.
    const genericTasks = isHaushalt   ? AH_GENERIC_HAUSHALT_TASKS
                       : isBegleitung ? AH_GENERIC_BEGLEITUNG_TASKS
                       : [];
    const AhServiceTasks = genericTasks.map((label) => ({ AhTaskLabel: label }));

    // Pricing per service
    let menge = "", einzelpreis = "", serviceGesamt = "";
    if (isHaushalt && hnd.totalMonatlichH > 0) {
      menge         = fmtHHMM(hnd.totalMonatlichH);
      einzelpreis   = `${AH_STUNDENSATZ_HND.toFixed(2).replace(".", ",")} €`;
      serviceGesamt = fmtCurrency(leistungenTotal);
    } else if (isBegleitung && ab.totalMonatlichH > 0) {
      menge         = fmtHHMM(ab.totalMonatlichH);
      einzelpreis   = `${AH_STUNDENSATZ_AB.toFixed(2).replace(".", ",")} €`;
      serviceGesamt = fmtCurrency(abLeistungenTotal);
    } else {
      const sched0 = (Array.isArray(svc.schedules) ? svc.schedules : [])[0] || {};
      menge = sched0.dauer ? `${sched0.dauer} h` : "";
    }

    return {
      AhServicePos:         `${idx + 2}.`,
      AhServiceTitle:       title,
      AhServiceSubtitle:    subtitle,
      AhServiceTasks,
      AhServiceMenge:       menge,
      AhServiceEinzelpreis: einzelpreis,
      AhServiceGesamt:      serviceGesamt,
    };
  });

  // ── Determine if HnD is among services (shows Servicepauschale) ────────
  const hasHnD = rawServices.some((s) => s.type === "Haushaltsnahedienstleistungen");
  const hasAb  = rawServices.some((s) => s.type === "Alltagsbegleitung");

  // ── Konditionen rows — one set per service (HnD / AB), each built from
  // that service's own schedule so both print in full when both are booked ──
  function buildKondRows(svc, monatlichH) {
    const rows = [];
    const sched = (svc?.schedules || []).find((s) => s.dauer);
    if (sched?.dauer) {
      rows.push({
        AhKondLabel: "Gewünschter Stundenumfang pro Einsatz:",
        AhKondValue: `${sched.dauer} h`,
      });
    }
    if (travelTimeH > 0 && sched) {
      const dauerH     = parseHHMM(sched.dauer);
      const inkAnfahrt = dauerH + travelTimeH;
      const zoneLabel  = zoneNum > 0
        ? `Zone ${zoneNum}${body?.Arbeitszeit?.distanceKm ? ` / ${body.Arbeitszeit.distanceKm} km` : ""}`
        : "Zone";
      rows.push({
        AhKondLabel: `Stundenumfang pro Einsatz inkl. Anfahrt (${zoneLabel}):`,
        AhKondValue: fmtHHMM(inkAnfahrt),
      });
    }
    if (monatlichH > 0) {
      rows.push({
        AhKondLabel: "Monatlicher Stundenumfang:",
        AhKondValue: fmtHHMM(monatlichH),
      });
    }
    if (sched?.regelmaessigkeit) {
      rows.push({
        AhKondLabel: "Regelmäßigkeit:",
        AhKondValue: sched.regelmaessigkeit,
      });
    }
    if (sched?.bevorzugteTage) {
      rows.push({ AhKondLabel: "Bevorzugte Tage:",   AhKondValue: sched.bevorzugteTage });
    }
    if (sched?.bevorzugteUhrzeit) {
      rows.push({ AhKondLabel: "Bevorzugte Uhrzeit:", AhKondValue: sched.bevorzugteUhrzeit });
    }
    return rows;
  }

  const AhKondRowsHnD = buildKondRows(hndSvc, hnd.totalMonatlichH);
  const AhKondRowsAB  = buildKondRows(abSvc, ab.totalMonatlichH);
  if (abSharedEinsaetze > 0) {
    // Every AB visit rides along with HnD → no AB visit has Anfahrt, so the
    // "inkl. Anfahrt" row would be wrong; drop it.
    if (abAnfahrtEinsaetze <= 1e-9) {
      const j = AhKondRowsAB.findIndex((r) => r.AhKondLabel.includes("inkl. Anfahrt"));
      if (j >= 0) AhKondRowsAB.splice(j, 1);
    }
    // Insert after the "inkl. Anfahrt" row so it reads as its exception.
    const i = AhKondRowsAB.findIndex((r) => r.AhKondLabel.startsWith("Monatlicher"));
    AhKondRowsAB.splice(i < 0 ? AhKondRowsAB.length : i, 0, {
      AhKondLabel: "Gemeinsamer Termin mit Haushaltsnahen Dienstleistungen:",
      AhKondValue: `${fmtCount(abSharedEinsaetze)} Einsätze/Monat ohne Anfahrt`,
    });
  }

  // Kept for any template still on the old single-table tag; now HnD-first.
  const AhKondRows = [...AhKondRowsHnD, ...AhKondRowsAB];
  if (AhKondRows.length === 0) {
    AhKondRows.push({ AhKondLabel: "", AhKondValue: "" });
  }

  // ── Anfahrt Menge: number of monthly trips formatted as "X,XX Stück" ───
  const anfahrtMengeStr = totalEinsaetze > 0
    ? `${fmtCount(totalEinsaetze)} Stück`
    : "";

  const anfahrtGesamtCombined = r2(anfahrtTotal + abAnfahrtTotal);
  // Kept only for the Bitrix sync fields below (unrelated to the docx Konditionen tables).
  const firstSched = (hndSvc?.schedules || []).find((s) => s.dauer) || (abSvc?.schedules || []).find((s) => s.dauer);

  return {
    AhNote: ahNote,
    AhAnfahrtMenge:       anfahrtMengeStr,
    AhAnfahrtEinzelpreis: totalEinsaetze > 0 ? `${AH_ANFAHRT_PER_EINSATZ.toFixed(2).replace(".", ",")} €` : "",
    AhAnfahrtGesamt:      totalEinsaetze > 0 ? fmtCurrency(anfahrtGesamtCombined) : "",
    AhServices,
    AhHasServicepauschale: hasHnD,
    AhServicepausEinzelpreis: "1,20 €",
    AhGesamtbetrag: gesamt > 0 ? fmtCurrency(gesamt) : "",
    // Template: {#AhIsSZ} Netto / zzgl. MwSt. / Gesamtbetrag brutto {/AhIsSZ}
    AhIsSZ: isSelbstzahler && gesamt > 0,
    AhGesamtLabel: isSelbstzahler && gesamt > 0 ? "Nettobetrag" : "Gesamtbetrag",
    AhMwstLabel: `zzgl. ${Math.round(AH_MWST_SATZ * 100)} % MwSt.`,
    AhMwst: fmtCurrency(ahMwst),
    AhBrutto: fmtCurrency(ahBrutto),
    // Eigenanteil-Zeile im Template: {#AhHasEigenanteil} … {AhEigenanteil} … {/AhHasEigenanteil}
    AhHasEigenanteil: hasEigenanteil,
    AhAbzugLabel: abzugLabel,
    AhEntlastungsbetrag: fmtCurrency(abzug),
    // leer, wenn keine Eigenanteil-Zeile gilt: so druckt auch ein Template mit
    // falsch platziertem {/AhHasEigenanteil} keinen Betrag ohne Beschriftung
    AhEigenanteil: hasEigenanteil ? fmtCurrency(ahEigenanteil) : "",
    AhKondRows,
    AhKondRowsHnD,
    AhKondRowsAB,
    // Raw numbers (not formatted strings) so the email route can prefill the
    // "Betrag" field on the deal-move dialog — AH prices client-side, so the
    // generic pricing.computePrices() total is always 0 for this offer type.
    AhGesamtNum: gesamt,
    AhEigenanteilNum: hasEigenanteil ? ahEigenanteil : 0,
    AhHasHnD: hasHnD,
    AhHasAb: hasAb,
    // Hinweis zur zusätzlichen Alltagsbegleitung – nur zeigen, wenn ein Angebot
    // besteht und Alltagsbegleitung noch nicht gebucht ist.
    AhShowAbHinweis: gesamt > 0 && !hasAb,
    // Umgekehrter Hinweis: Alltagsbegleitung gebucht, aber keine HnD-Leistung.
    AhShowHndHinweis: gesamt > 0 && hasAb && !hasHnD,

    // Raw numeric data for the Bitrix CRM sync on deal-stage-move — purely
    // additive, doesn't affect the DOCX template fields above.
    AhBitrix: {
      zoneNum,
      hasHnD,
      hasAb,
      stundenProEinsatz: firstSched ? parseHHMM(firstSched.dauer) : 0,
      tatsaechlicherStundenumfang: firstSched ? r2(parseHHMM(firstSched.dauer) + travelTimeH) : 0,
      regelmaessigkeit: firstSched?.regelmaessigkeit || "",
      monatlicherStundenumfang: r2(totalMonatlichH),
      anzahlAnfahrtspauschalen: r2(totalEinsaetze),
      anfahrtGesamt: anfahrtGesamtCombined,
      gesamtpreisAB: abLeistungenTotal,
      gesamtpreisHnD: leistungenTotal,
      gesamtbetragAB: r2(abLeistungenTotal + anfahrtGesamtCombined),
      gesamtbetragHnD: r2(leistungenTotal + anfahrtGesamtCombined),
    },
  };
}

/* ===========================
   Routes
   =========================== */

// -------- Existing Angebot DOCX route --------
// -------- Angebot DOCX route --------
// -------- Angebot DOCX route --------
router.post("/", async (req, res) => {
  try {
    const templatePath = getAngebotTemplatePath(req.body);
    docsLog.log("[docx] Using template path:", templatePath);
    docsLog.log("[docx] Template exists?", fsSync.existsSync(templatePath));

    const computed = await pricing.computePrices(req.body || {});
    docsLog.log("[docx] computed subsidy:", {
      subsidyAmount: computed?.subsidyAmount,
      total: computed?.total,
      selfPayAmount: computed?.selfPayAmount,
      userInput: computed?.subsidyInput,
    });

    const dataRaw = await mapData(req.body || {}, computed);
    const data = sanitizeRenderData(dataRaw);

    if (STATIC_DOCX_WORD_BLOCKLIST.length) {
      docsLog.log(
        "[docx-template] static word blocklist active:",
        STATIC_DOCX_WORD_BLOCKLIST,
      );
    }

    docsLog.log("[docx-template] Angebotsnummer in data:", data.Angebotsnummer);
    docsLog.log("[docx-template] replacing keys:", Object.keys(data));
    docsLog.log("[docx] subsidyKind:", computed?.subsidyKind);
    docsLog.log("[docx] SignatureImage present?", !!data.SignatureImage);

    // ✅ use shared image-enabled renderer
    const out = await renderDocx(templatePath, data, offerWordingRules(req.body?.offerOverrides));

    try {
      const verifyOut = path.join(docsRoot(), "out-Angebot.docx");
      fsSync.writeFileSync(verifyOut, out);
      docsLog.log(
        "[docx-template] wrote generated DOCX:",
        verifyOut,
        "size:",
        out.length,
      );
    } catch (e) {
      docsLog.warn(
        "[docx-template] could not write verify file:",
        e?.message || e,
      );
    }

    const baseName = safeFileNameFromOffer(data.Angebotsnummer, "Angebot");
    const fname = `${baseName}.docx`;

    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    );
    res.setHeader("Content-Disposition", `attachment; filename="${fname}"`);
    res.send(out);
  } catch (e) {
    docsLog.error("DOCX generation failed:", e);
    res.status(500).json({
      error: "DOCX generation failed",
      detail: e.message || String(e),
    });
  }
});

// ✅ UPDATED: Material overview DOCX route with enhanced aggregation and name resolution
router.post("/material-overview", async (req, res) => {
  try {
    const computed = await pricing.computePrices(req.body || {});
    const rows = await aggregateMaterialsForOverview(req.body || {}, computed);

    const materials = rows.map((m, i) => ({
      pos: i + 1,
      // Prefer the color-specific article number (e.g. Wandverkleidung) so the
      // Materialübersicht matches the Hassmann CSV; blank stays blank for V5FB02.
      materialNumber: m.hassmannArticle || m.materialNumber || "", // blank for V5FB02 (floor panels)
      name: stripBrandNames(m.name || ""),
      quantity: formatQtyForOverview(m.hassmannQty || m.quantity, m.unit || "Stck."),
      unit: m.unit || "Stck.",
      remarks: m.remarks || "",
    }));

    // Build customer header fields
    const b = req.body?.Kundendaten || {};
    const salutation = b.salutation || "";
    const firstName = b.firstName || "";
    const lastName = b.lastName || "";
    const kundeName =
      [salutation, firstName, lastName].filter(Boolean).join(" ") || "";
    const street = b.street || "";
    const city = b.city || "";
    const plz = b.postalCode || "";
    const adresse = [street, [plz, city].filter(Boolean).join(" ")]
      .filter(Boolean)
      .join(", ");

    const data = {
      angebotNummer: req.body?.offerNumber || "ANG-0001",
      datum: b.date || dayjs().format("YYYY-MM-DD"),
      kunde: kundeName,
      adresse,
      ansprechpartner: (b.emc2_contact || "").trim(),
      salutation,
      firstName,
      lastName,
      street,
      plz,
      city,
      materials,
    };

    const templatePath = path.join(
      docsRoot(),
      "src",
      "templates",
      "Materialuebersicht.docx",
    );
    const out = await renderDocx(templatePath, data);

    try {
      const verifyOut = path.join(docsRoot(), "out-Materialuebersicht.docx");
      fsSync.writeFileSync(verifyOut, out);
      docsLog.log(
        "[material-overview] wrote generated DOCX:",
        verifyOut,
        "size:",
        out.length,
      );
    } catch (e) {
      docsLog.warn(
        "[material-overview] could not write verify file:",
        e?.message || e,
      );
    }

    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    );
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="Materialuebersicht.docx"',
    );
    res.send(out);
  } catch (e) {
    docsLog.error("Materialübersicht generation failed:", e);
    res
      .status(500)
      .json({
        error: "Materialübersicht generation failed",
        detail: e.message || String(e),
      });
  }
});

// ✅ IMPROVED: PDF route with much more robust LibreOffice handling
router.post("/pdf", async (req, res) => {
  try {
    const { pdfBuffer, data } = await generateOfferPdfBuffer(req.body || {});

    const baseName = safeFileNameFromOffer(data.Angebotsnummer, "Angebot");
    const fname = `${baseName}.pdf`;

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${fname}"`);
    res.send(pdfBuffer);
  } catch (e) {
    docsLog.error("DOCX->PDF conversion failed:", e);
    res.status(500).json({
      error: "DOCX->PDF conversion failed",
      detail: e.message || String(e),
    });
  }
});

export default router;
export {
  renderDocx,
  convertDocxToPdf,
  mapData,
  getAngebotTemplatePath,
  generateOfferPdfBuffer,
  getOfferRenderData,
  deepSanitizeDocxPayload,
  sanitizeRenderData,
  STATIC_DOCX_WORD_BLOCKLIST,
  buildAhData,
  fmtCurrency,
  AH_GENERIC_HAUSHALT_TASKS,
  AH_GENERIC_BEGLEITUNG_TASKS,
};
