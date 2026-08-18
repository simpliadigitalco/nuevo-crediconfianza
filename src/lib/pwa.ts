// Registro del Service Worker con guardas anti-iframe / preview de Lovable.
// El SW SOLO se registra en hosts productivos reales (instalación PWA del asesor).

import { initSyncListeners } from "./sync-queue";

function isInIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function isPreviewHost(): boolean {
  const h = window.location.hostname;
  return (
    h.includes("id-preview--") ||
    h.includes("lovableproject.com") ||
    h.endsWith(".lovable.app") === false && h === "localhost"
  );
}

export function registerPWA() {
  if (typeof window === "undefined") return;

  // Iniciar listeners de sincronización en cualquier contexto (también preview)
  initSyncListeners();

  if (!("serviceWorker" in navigator)) return;

  // En iframe o preview: desregistrar cualquier SW previo y NO registrar
  if (isInIframe() || isPreviewHost()) {
    navigator.serviceWorker.getRegistrations().then((regs) => {
      regs.forEach((r) => r.unregister());
    });
    return;
  }

  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .catch((err) => console.warn("[pwa] SW registro falló", err));
  });
}
