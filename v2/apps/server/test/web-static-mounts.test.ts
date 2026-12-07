// /assets/* and /configurator/* come from their own folders (not today's UI catch-all): public,
// legacy content types, a plain 404 for a missing file, no path traversal.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Fastify from "fastify";
import { afterAll, describe, expect, it } from "vitest";
import { registerWeb } from "../src/modules/web/register.js";
import { registerAuthGate } from "../src/platform/auth-gate.js";

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const SECRET = "web-static-mounts-secret-0123456789";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oc-static-mounts-"));
const dir = (name: string) => { const p = path.join(tmp, name); fs.mkdirSync(p, { recursive: true }); return p; };
const publicDir = dir("public"); // empty: today's UI has nothing to offer here
const assetsDir = dir("assets"), configuratorDir = dir("configurator");
fs.writeFileSync(path.join(assetsDir, "logo.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
fs.writeFileSync(path.join(configuratorDir, "model.json"), '{"ok":true}');
fs.writeFileSync(path.join(tmp, "secret.txt"), "outside");
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const build = async (pub = publicDir) => {
  const app = Fastify();
  registerAuthGate(app, SECRET); // the real gate: only `config.public` routes answer without a login
  await registerWeb(app, { publicDir: pub, assetsDir, configuratorDir, logicDir: ROOT + "src/logic", fontAwesomeDir: ROOT + "node_modules/@fortawesome/fontawesome-free", authSecret: SECRET });
  return app;
};

describe("static mounts /assets and /configurator", () => {
  it("serve their own folders without a login, with the legacy content type", async () => {
    const app = await build();
    const png = await app.inject({ url: "/assets/logo.png" });
    expect([png.statusCode, png.headers["content-type"]]).toEqual([200, "image/png"]);
    expect(png.rawPayload).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const json = await app.inject({ url: "/configurator/model.json?v=1", headers: { accept: "text/html" } });
    expect([json.statusCode, json.headers["content-type"], json.body]).toEqual([200, "application/json; charset=utf-8", '{"ok":true}']);
  });

  it("a missing file is a plain 404, never today's index.html", async () => {
    const app = await build(ROOT + "src/public"); // a real index.html the catch-all would fall back to
    for (const url of ["/assets/missing.png", "/configurator/missing.json", "/assets/"]) {
      const r = await app.inject({ url, headers: { accept: "text/html" } });
      expect([r.statusCode, r.body], url).toEqual([404, "Not Found"]);
      expect(r.headers["content-type"], url).not.toContain("text/html");
    }
  });

  it("path traversal is refused; malformed encoding is a 400", async () => {
    const app = await build();
    for (const url of ["/assets/..%2fsecret.txt", "/configurator/..%2f..%2fsecret.txt"]) {
      const r = await app.inject({ url });
      expect([r.statusCode, r.body], url).toEqual([404, "Not Found"]);
    }
    // a literal "/../" is resolved before routing (→ "/secret.txt", today's UI, login required) — never the file
    const lit = await app.inject({ url: "/assets/../secret.txt" });
    expect([lit.statusCode, lit.body.includes("outside")]).toEqual([401, false]);
    expect((await app.inject({ url: "/assets/%E0%A4%A" })).statusCode).toBe(400);
  });

  it("a file only under publicDir/assets is not served when assetsDir points elsewhere (no catch-all)", async () => {
    const pub = dir("public-with-assets");
    fs.mkdirSync(path.join(pub, "assets"));
    fs.writeFileSync(path.join(pub, "assets", "only-public.png"), "x");
    fs.writeFileSync(path.join(pub, "index.html"), "<!DOCTYPE html><html><head></head><body></body></html>");
    const app = await build(pub);
    const r = await app.inject({ url: "/assets/only-public.png", headers: { accept: "text/html" } });
    expect([r.statusCode, r.body]).toEqual([404, "Not Found"]);
  });
});
