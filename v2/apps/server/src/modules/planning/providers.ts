// Geocoding + road routing — port of legacy src/routes/routing.js providers. Same order and
// fallbacks: geocode Photon → ORS (with key) → Nominatim (1.1 s pause, 1 req/s policy);
// route ORS (with key) → OSRM. Same request shapes. Difference: service base URLs are
// configurable (tests point them at a stub; defaults = the public services legacy uses).
// Since 2026-12-09 (U-169): openrouteservice answers under api.heigit.org (routes below
// `/openrouteservice`, the address search below `/pelias/v1`; the old host answers 410), every
// call has its own time limit, and a service that did not answer rests for two minutes — one
// hanging service no longer uses up the whole 5 s of a route suggestion.
// These services are read-only (no data changes), so no production guard is needed.
import { buildAddressVariants, geocodeResultMatchesInput, type AddressParts } from "./address.js";

export interface GeoPoint { lat: number; lng: number; displayName?: string; provider: string }
export interface RoutingConfig {
  orsApiKey?: string | undefined;
  photonUrl: string; nominatimUrl: string; orsUrl: string; osrmUrl: string;
  /** the openrouteservice address search (`<this>/search`); unset → `<orsUrl>/geocode` as before */
  orsGeocodeUrl?: string | undefined;
  /** time limit of one call to a service; default CALL_TIMEOUT_MS */
  callTimeoutMs?: number | undefined; now?: () => number;
  companyAddress: string; companyLat: number | null; companyLng: number | null;
  /** Alltagshilfe: its own start of the route (offer type "ah"); unset → the company address is used */
  companyAddressAh?: string | undefined; companyAhLat?: number | null | undefined; companyAhLng?: number | null | undefined;
  fetchImpl?: typeof fetch; sleep?: (ms: number) => Promise<void>;
  log?: { info(o: object, m: string): void; warn(o: object, m: string): void };
}
const UA = { "User-Agent": "emc2-configurator/1.0 (routing suggestion)" };
const msg = (e: unknown) => (e as Error)?.message;
/** one call to a geocoder or router may take this long, then the next service is asked */
export const CALL_TIMEOUT_MS = 1500;
/** a service that did not answer (time limit, no connection) is skipped for this long */
export const REST_MS = 2 * 60_000;
type Service = "photon" | "ors" | "nominatim" | "osrm";

export class RoutingService {
  private readonly f: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly restingUntil = new Map<Service, number>();
  constructor(readonly c: RoutingConfig) {
    const raw = c.fetchImpl ?? fetch, limit = c.callTimeoutMs ?? CALL_TIMEOUT_MS;
    this.f = ((url: Parameters<typeof fetch>[0], init?: RequestInit) => raw(url, { ...init, signal: AbortSignal.timeout(limit) })) as typeof fetch;
    this.sleep = c.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  /** Asks one service. No answer at all (time limit, no connection) → it rests; an answer that is
   *  an error or "not found" does not, the service is alive. */
  private async ask<T>(service: Service, run: () => Promise<T>): Promise<T> {
    const now = (this.c.now ?? Date.now)();
    if ((this.restingUntil.get(service) ?? 0) > now) throw new Error(`${service}: skipped, did not answer shortly before`);
    try { return await run(); } catch (err) {
      const name = (err as Error)?.name;
      if (name === "TimeoutError" || name === "AbortError" || name === "TypeError") {
        this.restingUntil.set(service, now + REST_MS);
        this.c.log?.warn({ service, err: msg(err) }, "routing service did not answer, resting");
      }
      throw err;
    }
  }

  private async nominatim(address: string): Promise<GeoPoint> {
    const res = await this.f(`${this.c.nominatimUrl}/search?format=json&limit=1&q=` + encodeURIComponent(address), { headers: UA });
    if (!res.ok) throw new Error(`Nominatim error: HTTP ${res.status}`);
    const data: any = await res.json();
    if (!Array.isArray(data) || data.length === 0) throw new Error(`Nominatim: Address not found`);
    return { lat: parseFloat(data[0].lat), lng: parseFloat(data[0].lon), displayName: data[0].display_name, provider: "nominatim" };
  }

  private async photon(address: string): Promise<GeoPoint> {
    const url = new URL(`${this.c.photonUrl}/api/`);
    url.searchParams.set("q", address); url.searchParams.set("limit", "1"); url.searchParams.set("lang", "de");
    const res = await this.f(url.toString(), { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`Photon error: HTTP ${res.status}`);
    const feature = ((await res.json()) as any)?.features?.[0];
    if (!feature?.geometry?.coordinates) throw new Error("Photon: Address not found");
    const [lng, lat] = feature.geometry.coordinates;
    const p = feature.properties || {};
    const displayName = [p.name, p.street, p.housenumber, p.postcode, p.city, p.country].filter(Boolean).join(", ");
    return { lat, lng, displayName: displayName || address, provider: "photon" };
  }

  private async orsGeocode(address: string): Promise<GeoPoint> {
    if (!this.c.orsApiKey) throw new Error("ORS API key not configured");
    const url = new URL(`${this.c.orsGeocodeUrl ?? `${this.c.orsUrl}/geocode`}/search`);
    url.searchParams.set("api_key", this.c.orsApiKey); url.searchParams.set("text", address);
    url.searchParams.set("boundary.country", "DE"); url.searchParams.set("size", "1");
    const res = await this.f(url.toString(), { headers: { Accept: "application/json", Authorization: this.c.orsApiKey } });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`ORS geocode error: HTTP ${res.status} - ${text.slice(0, 100)}`);
    }
    const feature = ((await res.json()) as any)?.features?.[0];
    if (!feature?.geometry?.coordinates) throw new Error("ORS: Address not found");
    const [lng, lat] = feature.geometry.coordinates;
    return { lat, lng, displayName: feature.properties?.label || address, provider: "ors" };
  }

  async geocodeSingle(address: string): Promise<GeoPoint> {
    const errors: string[] = [];
    try { return await this.ask("photon", () => this.photon(address)); } catch (err) { errors.push(`Photon: ${msg(err)}`); }
    if (this.c.orsApiKey) { try { return await this.ask("ors", () => this.orsGeocode(address)); } catch (err) { errors.push(`ORS: ${msg(err)}`); } }
    try { await this.sleep(1100); return await this.ask("nominatim", () => this.nominatim(address)); } catch (err) { errors.push(`Nominatim: ${msg(err)}`); }
    throw new Error(`All geocoders failed for "${address}": ${errors.join("; ")}`);
  }

  async geocodeWithVariants(parts: AddressParts) {
    const variants = buildAddressVariants(parts);
    if (variants.length === 0) throw new Error("Could not build any valid address from the provided fields");
    const allErrors: string[] = [];
    for (const variant of variants) {
      try {
        const result = await this.geocodeSingle(variant);
        if (!geocodeResultMatchesInput(result, parts)) {
          const m = `Geocode mismatch for "${variant}" -> "${result?.displayName || "unknown result"}"`;
          this.c.log?.warn({ variant }, m);
          allErrors.push(m);
          continue;
        }
        return { ...result, usedAddress: variant, originalParts: parts };
      } catch (err) {
        allErrors.push(`"${variant}": ${msg(err)}`);
      }
    }
    throw new Error(`All address variants failed: ${allErrors.join("; ")}`);
  }

  /** where the route starts: Alltagshilfe has its own address, every other offer type (and no type) the company address */
  originFor(offerType?: unknown): { address: string; lat: number | null; lng: number | null } {
    if (offerType === "ah" && this.c.companyAddressAh) return { address: this.c.companyAddressAh, lat: this.c.companyAhLat ?? null, lng: this.c.companyAhLng ?? null };
    return { address: this.c.companyAddress, lat: this.c.companyLat, lng: this.c.companyLng };
  }

  // Nothing is cached here: every request geocodes its own origin and customer address, so one
  // origin's result can never answer another's.
  async companyCoords(offerType?: unknown): Promise<GeoPoint> {
    const o = this.originFor(offerType);
    if (o.lat && o.lng) return { lat: o.lat, lng: o.lng, displayName: o.address, provider: "env" };
    return this.geocodeSingle(o.address);
  }

  private async osrm(a: GeoPoint, b: GeoPoint) {
    const res = await this.f(`${this.c.osrmUrl}/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=false`, { headers: UA });
    if (!res.ok) { const t = await res.text().catch(() => ""); throw new Error(`OSRM error: HTTP ${res.status} - ${t}`); }
    const data: any = await res.json();
    if (data.code !== "Ok") throw new Error(`OSRM error: ${data.code} - ${data.message || "Unknown error"}`);
    const route = data?.routes?.[0];
    if (typeof route?.distance !== "number" || !Number.isFinite(route.distance)) throw new Error("OSRM returned invalid distance data");
    if (typeof route?.duration !== "number" || !Number.isFinite(route.duration)) throw new Error("OSRM returned invalid duration data");
    return { km: route.distance / 1000, seconds: route.duration as number, provider: "osrm" };
  }

  private async orsRoute(a: GeoPoint, b: GeoPoint) {
    if (!this.c.orsApiKey) throw new Error("ORS_API_KEY not configured");
    const res = await this.f(`${this.c.orsUrl}/v2/directions/driving-car/geojson`, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: this.c.orsApiKey },
      body: JSON.stringify({ coordinates: [[a.lng, a.lat], [b.lng, b.lat]] }),
    });
    if (!res.ok) { const t = await res.text().catch(() => ""); throw new Error(`ORS error: HTTP ${res.status} - ${t.slice(0, 200)}`); }
    const summary = ((await res.json()) as any)?.features?.[0]?.properties?.summary;
    if (typeof summary?.distance !== "number" || !Number.isFinite(summary.distance)) throw new Error("ORS returned invalid distance data");
    if (typeof summary?.duration !== "number" || !Number.isFinite(summary.duration)) throw new Error("ORS returned invalid duration data");
    return { km: summary.distance / 1000, seconds: summary.duration as number, provider: "ors" };
  }

  async roadDistance(a: GeoPoint, b: GeoPoint) {
    const errors: string[] = [];
    if (this.c.orsApiKey) { try { return await this.ask("ors", () => this.orsRoute(a, b)); } catch (err) { errors.push(`ORS: ${msg(err)}`); this.c.log?.warn({ err: msg(err) }, "ORS routing failed"); } }
    try { return await this.ask("osrm", () => this.osrm(a, b)); } catch (err) { errors.push(`OSRM: ${msg(err)}`); }
    throw new Error(`All routers failed: ${errors.join("; ")}`);
  }
}
