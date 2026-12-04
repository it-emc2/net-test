// Route table. The address is the navigation (ADR 006): reload and bookmarks keep the place.
//   /                              Hauptmenü
//   /neu/:type                     a new offer without a deal number → gets a temporary key
//   /deal/:dealId/:type[/:step]    an offer of a deal (or of a temporary key)
//   /admin/…                       the admin area (role admin; the server checks every call)
// Every feature is its own chunk and is loaded only when its route is opened (ADR 026).
import { lazy, Suspense } from "react";
import { Navigate, Outlet, type RouteObject } from "react-router";
import { RequireLogin } from "../features/auth/index.js";
import { ErrorPage, NotFoundPage } from "./ErrorPage.js";
import { Header } from "./Header.js";
import { UpdateCheck } from "./UpdateCheck.js";

// the toast library is its own chunk: it is not needed to show the first page
const Toaster = lazy(() => import("../shared/ui/toaster.js").then((m) => ({ default: m.Toaster })));

function Root() {
  return (
    <RequireLogin>
      <Header />
      <Outlet />
      <Suspense fallback={null}><Toaster /></Suspense>
      <UpdateCheck />
    </RequireLogin>
  );
}

const home = () => import("../features/home/index.js").then((m) => ({ Component: m.HomePage }));
const offer = () => import("../features/offer/index.js").then((m) => ({ Component: m.OfferShell }));
const newOffer = () => import("../features/offer/index.js").then((m) => ({ Component: m.NewOffer }));
const stepInLegacy = () => import("../features/offer/index.js").then((m) => ({ Component: m.StepInLegacy }));
// Steps that exist as React screens — one lazy chunk each. Every other step falls through to
// ":step" and continues in today's UI.
const kundendaten = () => import("../features/steps/index.js").then((m) => ({ Component: m.Kundendaten }));
const kassenantrag = () => import("../features/steps/index.js").then((m) => ({ Component: m.Kassenantrag }));
const arbeitszeit = () => import("../features/steps/index.js").then((m) => ({ Component: m.Arbeitszeit }));
const arbeiten = () => import("../features/steps/index.js").then((m) => ({ Component: m.Arbeiten }));
const duschwanne = () => import("../features/steps/index.js").then((m) => ({ Component: m.Duschwanne }));
const fussboden = () => import("../features/steps/index.js").then((m) => ({ Component: m.Fussboden }));
const wandverkleidung = () => import("../features/steps/index.js").then((m) => ({ Component: m.Wandverkleidung }));
const duschabtrennung = () => import("../features/steps/index.js").then((m) => ({ Component: m.Duschabtrennung }));
const duschvorhang = () => import("../features/steps/index.js").then((m) => ({ Component: m.Duschvorhang }));
const angebotscheck = () => import("../features/steps/index.js").then((m) => ({ Component: m.Angebotscheck }));
const optional = () => import("../features/steps/index.js").then((m) => ({ Component: m.Optional }));
const kosten = () => import("../features/steps/index.js").then((m) => ({ Component: m.Kosten }));
const checkliste = () => import("../features/steps/index.js").then((m) => ({ Component: m.Checkliste }));
const versand = () => import("../features/steps/index.js").then((m) => ({ Component: m.Versand }));
const bwt = () => import("../features/steps/index.js").then((m) => ({ Component: m.Badewannentuer }));
const bwtArbeiten = () => import("../features/steps/index.js").then((m) => ({ Component: m.BwtArbeiten }));
const hlArbeiten = () => import("../features/steps/index.js").then((m) => ({ Component: m.HlArbeiten }));
const hlk = () => import("../features/steps/index.js").then((m) => ({ Component: m.Handlaeufe }));
const referenzVorher = () => import("../features/steps/index.js").then((m) => ({ Component: m.ReferenzVorher }));
const referenzNachher = () => import("../features/steps/index.js").then((m) => ({ Component: m.ReferenzNachher }));
const rabatt = () => import("../features/steps/index.js").then((m) => ({ Component: m.Rabatt }));
const ahLeistungen = () => import("../features/steps/index.js").then((m) => ({ Component: m.AhLeistungen }));
const badelift = () => import("../features/steps/index.js").then((m) => ({ Component: m.Badelift }));
const ahFinanzierung = () => import("../features/steps/index.js").then((m) => ({ Component: m.AhFinanzierung }));
const hausmeister = () => import("../features/steps/index.js").then((m) => ({ Component: m.Hausmeister }));
const winterdienst = () => import("../features/steps/index.js").then((m) => ({ Component: m.Winterdienst }));
// the admin area: one chunk, loaded only when an admin opens it
const adminLayout = () => import("../features/admin/index.js").then((m) => ({ Component: m.AdminLayout }));
const adminSettings = () => import("../features/admin/index.js").then((m) => ({ Component: m.SettingsPage }));
const adminUsers = () => import("../features/admin/index.js").then((m) => ({ Component: m.UsersPage }));
const adminBitrix = () => import("../features/admin/index.js").then((m) => ({ Component: m.BitrixLogsPage }));
const adminUserLogs = () => import("../features/admin/index.js").then((m) => ({ Component: m.UserLogsPage }));
const adminPdf = () => import("../features/admin/index.js").then((m) => ({ Component: m.PdfStatsPage }));
const adminSigning = () => import("../features/admin/index.js").then((m) => ({ Component: m.SigningPage }));
const adminCatalog = () => import("../features/admin/index.js").then((m) => ({ Component: m.CatalogPage }));
const adminPlanning = () => import("../features/admin/index.js").then((m) => ({ Component: m.PlanningDebugPage }));
const adminKassenantrag = () => import("../features/admin/index.js").then((m) => ({ Component: m.KassenantragChipsPage }));

export const routes: RouteObject[] = [
  {
    path: "/",
    Component: Root,
    ErrorBoundary: ErrorPage,
    children: [
      { index: true, lazy: home },
      { path: "neu/:type", lazy: newOffer },
      {
        path: "deal/:dealId/:type",
        lazy: offer,
        children: [
          { index: true, element: null }, // the frame sends the address on to the first step
          { path: "Kundendaten", lazy: kundendaten },
          { path: "Kassenantrag", lazy: kassenantrag }, // only under a condition (features/offer/steps.ts SHOWN_WHEN)
          { path: "Arbeitszeit", lazy: arbeitszeit },
          { path: "Arbeiten", lazy: arbeiten },
          { path: "Duschwanne", lazy: duschwanne },
          { path: "Fussboden", lazy: fussboden },
          { path: "Wandverkleidung", lazy: wandverkleidung },
          { path: "DuschabtrennungNeu", lazy: duschabtrennung },
          { path: "Duschvorhang", lazy: duschvorhang },
          { path: "Optional", lazy: optional },
          { path: "Kosten", lazy: kosten },
          { path: "Rabatt", lazy: rabatt },
          { path: "bwtArbeiten", lazy: bwtArbeiten },
          { path: "bwt", lazy: bwt },
          { path: "hlArbeiten", lazy: hlArbeiten },
          { path: "hlk", lazy: hlk },
          { path: "Angebotscheck", lazy: angebotscheck },
          { path: "Checkliste", lazy: checkliste },
          { path: "Zusammenfassung", lazy: versand },
          { path: "referenzVorher", lazy: referenzVorher },
          { path: "referenzNachher", lazy: referenzNachher },
          { path: "ah", lazy: ahLeistungen },
          { path: "Finanzierung", lazy: ahFinanzierung },
          { path: "bl", lazy: badelift },
          { path: "wd", lazy: winterdienst },
          { path: "hms", lazy: hausmeister },
          { path: ":step", lazy: stepInLegacy },
        ],
      },
      {
        path: "admin",
        lazy: adminLayout,
        children: [
          { index: true, element: <Navigate to="einstellungen/shared" replace /> },
          { path: "einstellungen/:section", lazy: adminSettings },
          { path: "benutzer", lazy: adminUsers },
          { path: "katalog", lazy: adminCatalog },
          { path: "signatur-links", lazy: adminSigning },
          { path: "pdf-engine", lazy: adminPdf },
          { path: "bitrix-fehler", lazy: adminBitrix },
          { path: "aktivitaet", lazy: adminUserLogs },
          { path: "planung", lazy: adminPlanning },
          { path: "kassenantrag", lazy: adminKassenantrag }, // only while the server's switch KASSENANTRAG is on (the page says so otherwise)
        ],
      },
      { path: "home", element: <Navigate to="/" replace /> },
      { path: "*", Component: NotFoundPage },
    ],
  },
];

/** The app is served under /app; today's UI keeps "/" until every screen has moved. */
export const BASENAME = "/app";
