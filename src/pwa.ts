// Making the page an app: the service worker (so it opens with no network), the Install button, and files opened
// from Finder or the Dock (the browser hands them over through the launch queue).

interface InstallEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: string }>;
}

declare global {
  interface Window {
    launchQueue?: { setConsumer(f: (p: { files: FileSystemFileHandle[] }) => void): void };
  }
}

export function setupPwa(badge: HTMLElement, install: HTMLButtonElement, say: (m: string) => void, updateReady: (apply: () => void) => void): void {
  let deferred: InstallEvent | null = null;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as InstallEvent;
    install.hidden = false;
  });
  window.addEventListener("appinstalled", () => {
    install.hidden = true;
    say("GR Sheet is installed. Find it in your Applications or Dock.");
  });
  install.addEventListener("click", async () => {
    if (!deferred) return;
    await deferred.prompt();
    deferred = null;
    install.hidden = true;
  });
  if (window.matchMedia("(display-mode: standalone)").matches) install.hidden = true;

  const show = (text: string) => {
    badge.hidden = false;
    badge.textContent = text;
  };
  const online = () => (navigator.onLine ? undefined : show("Offline: everything still works"));
  window.addEventListener("offline", online);
  window.addEventListener("online", () => badge.textContent && show("Works offline"));

  if (!("serviceWorker" in navigator) || !import.meta.env.PROD) return;
  navigator.serviceWorker
    .register("/sw.js")
    .then((reg) => {
      const done = () => show(navigator.onLine ? "Works offline" : "Offline: everything still works");
      if (reg.active) done();
      // a new version of the app has been fetched and waits: offer it (a first visit has no page to protect, so none is offered)
      const offer = (w: ServiceWorker) => {
        updateReady(() => {
          let reloaded = false;
          navigator.serviceWorker.addEventListener("controllerchange", () => {
            if (reloaded) return;
            reloaded = true;
            location.reload();
          });
          w.postMessage("skip-waiting");
        });
      };
      if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
      reg.addEventListener("updatefound", () => {
        const w = reg.installing;
        w?.addEventListener("statechange", () => {
          if (w.state === "activated") done();
          if (w.state === "installed" && navigator.serviceWorker.controller) offer(w);
        });
      });
      navigator.serviceWorker.ready.then(done).catch(() => {});
      // an app that stays open for days still looks for a new version now and then
      const look = () => void reg.update().catch(() => {});
      document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && look());
      window.setInterval(look, 60 * 60 * 1000);
    })
    .catch(() => show("Offline copy not available"));
}
