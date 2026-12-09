// A routing service that does not answer must not use up the whole route suggestion (U-169):
// each call has its own time limit, the next service is asked, and the silent one rests.
import { describe, expect, it } from "vitest";
import { REST_MS, RoutingService } from "../src/modules/planning/providers.js";

function setup() {
  const asked: string[] = [];
  let now = 0;
  const fetchImpl = ((url: string, init?: RequestInit) => {
    const u = new URL(String(url));
    asked.push(`${u.hostname}${u.pathname}`);
    if (u.hostname === "photon.test") { // never answers; only the caller's time limit ends it
      return new Promise((_ok, fail) => init?.signal?.addEventListener("abort", () => fail(init.signal!.reason)));
    }
    if (u.hostname === "geo.test") return Promise.resolve(Response.json({ features: [{ geometry: { coordinates: [11.95, 50.32] }, properties: { label: "Musterweg 1, 95028 Hof" } }] }));
    if (u.hostname === "ors.test") return Promise.resolve(new Response("moved", { status: 410 }));
    if (u.hostname === "osrm.test") return Promise.resolve(Response.json({ code: "Ok", routes: [{ distance: 10000, duration: 900 }] }));
    return Promise.reject(new Error(`unexpected request ${url}`));
  }) as unknown as typeof fetch;
  const routing = new RoutingService({
    orsApiKey: "k", photonUrl: "http://photon.test", nominatimUrl: "http://nominatim.test", orsUrl: "http://ors.test/openrouteservice", orsGeocodeUrl: "http://geo.test/pelias/v1", osrmUrl: "http://osrm.test",
    companyAddress: "Kornhausacker 10, Hof", companyLat: 50.3, companyLng: 11.9,
    fetchImpl, sleep: async () => {}, callTimeoutMs: 30, now: () => now,
  });
  return { routing, asked, later: (ms: number) => { now += ms; } };
}
const hosts = (asked: string[]) => asked.map((a) => a.split("/")[0]);

describe("routing: a service that does not answer", () => {
  it("the address search goes on to the next service after the time limit", async () => {
    const { routing, asked } = setup();
    const p = await routing.geocodeSingle("Musterweg 1, 95028 Hof");
    expect(p.provider).toBe("ors");
    expect(asked).toEqual(["photon.test/api/", "geo.test/pelias/v1/search"]);
  });

  it("the silent service is skipped for two minutes, then asked again", async () => {
    const { routing, asked, later } = setup();
    await routing.geocodeSingle("A");
    await routing.geocodeSingle("B");
    expect(hosts(asked)).toEqual(["photon.test", "geo.test", "geo.test"]);
    later(REST_MS + 1);
    await routing.geocodeSingle("C");
    expect(hosts(asked).slice(3)).toEqual(["photon.test", "geo.test"]);
  });

  it("a service that answers with an error is not skipped; the route falls back to the next router", async () => {
    const { routing, asked } = setup();
    const a = { lat: 50.3, lng: 11.9, provider: "env" }, b = { lat: 50.32, lng: 11.95, provider: "ors" };
    expect((await routing.roadDistance(a, b)).provider).toBe("osrm");
    expect((await routing.roadDistance(a, b)).provider).toBe("osrm");
    expect(asked.filter((x) => x.startsWith("ors.test"))).toEqual(Array(2).fill("ors.test/openrouteservice/v2/directions/driving-car/geojson"));
  });
});
