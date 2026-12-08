// Handlauf-Planer (ADR 045) · the drawings as an SVG string for paper: the same geometry as the page,
// every section, point and end piece present, fixed colours only (no CSS variables, no classes).
import { describe, expect, it } from "vitest";
import { KIND_NAME, addSection, newPlan, pointName, setJoint, sideGeo, sideViewSvg, topGeo, topViewSvg, type Plan } from "../src/handlauf-plan/index.js";

/** inside, A 3 m up, B 1 m level after a left Bogen, Wandabschlussbogen at both ends */
const plan = (): Plan => setJoint(addSection(newPlan("inside"), "inside"), 0, { part: "b90", turn: "l" });

describe("topViewSvg / sideViewSvg", () => {
  it("draws every section with its letter and length, every point and both end pieces", () => {
    const p = plan();
    for (const svg of [topViewSvg(p), sideViewSvg(p)]) {
      expect(svg.startsWith("<svg")).toBe(true);
      expect(svg).toContain("A · 3,00 m");
      expect(svg).toContain(">B");
      p.sections.forEach((s, i) => s.points.forEach((k, q) => {
        expect(svg).toContain(`data-point="${i}-${q}"`);
        expect(svg).toContain(`<title>${pointName(i, q)} · ${KIND_NAME[k]}</title>`);
      }));
      expect(svg).toContain("<title>A1 · frei</title>"); // beside the Wandabschlussbogen: no Wandhalter (owner 2026-12-08)
      expect(svg).toContain('data-end="start" data-kind="wall-bend"');
      expect(svg).toContain('data-end="end" data-kind="wall-bend"');
    }
    expect(topViewSvg(p)).toContain("B · 1,00 m · eben");
    expect(sideViewSvg(p)).toContain("<title>Bogen 90°</title>");
  });

  it("`free: false` (paper) leaves out the empty points; the page's default keeps them", () => {
    const p = plan();
    for (const draw of [topViewSvg, sideViewSvg]) {
      expect(draw(p)).toContain("<title>A1 · frei</title>");
      const paper = draw(p, { free: false });
      expect(paper).not.toContain("· frei</title>");
      expect(paper).not.toContain("stroke-dasharray");
      expect(paper).toContain("<title>A2 · Wandhalter</title>");
    }
  });

  it("uses the page's geometry (same viewBox) and fixed colours only", () => {
    const p = plan();
    expect(topViewSvg(p)).toContain(`viewBox="${topGeo(p).viewBox}"`);
    expect(sideViewSvg(p)).toContain(`viewBox="${sideGeo(p).viewBox}"`);
    for (const svg of [topViewSvg(p), sideViewSvg(p)]) {
      expect(svg).not.toContain("var(");
      expect(svg).not.toContain("class=");
      expect(svg).not.toContain("currentColor");
    }
  });

  it("gives each drawing its own gradient ids (several sit in one page) and escapes text", () => {
    const p = plan();
    expect(topViewSvg(p, { id: "hl1top" })).toContain('id="hl1topros"');
    expect(topViewSvg(p, { id: "hl1top" })).not.toContain('id="topros"');
    const ghost = topViewSvg(p, { ghosts: [{ name: "Rechts <b>", plan: { ...p, side: "r" } }] });
    expect(ghost).toContain("Rechts &lt;b&gt;");
    expect(ghost).not.toContain("<b>");
  });

  it("an outside plan with posts draws the posts", () => {
    const p = newPlan("outside");
    const out: Plan = { ...p, sections: [{ ...p.sections[0]!, slope: "eben", points: ["s", "s", "w"] }] };
    expect(topViewSvg(out)).toContain("<title>A1 · Stütze</title>");
    expect(sideViewSvg(out)).toContain("<title>A3 · Wandhalter</title>");
  });
});
