// Reload with a fresh copy of the app: forget cached files and service workers first (as today's
// "App neu laden"). Used by the user menu and by the notice of a new version.
export async function reloadApp(): Promise<void> {
  try {
    if ("caches" in window) await Promise.all((await caches.keys()).map((n) => caches.delete(n)));
    if ("serviceWorker" in navigator) await Promise.all((await navigator.serviceWorker.getRegistrations()).map((r) => r.unregister()));
  } catch { /* reload anyway */ }
  window.location.reload();
}
