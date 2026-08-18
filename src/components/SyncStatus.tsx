import { useEffect, useState } from "react";
import { Wifi, WifiOff, CloudUpload } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { countQueue } from "@/lib/sync-queue";

/**
 * Indicador de sincronización con 3 estados:
 *  🟢 verde  → online y sin pendientes
 *  🟡 ámbar  → online con pendientes por subir
 *  🔴 rojo   → sin conexión
 */
export function SyncStatus() {
  const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
  const [pending, setPending] = useState(0);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    const refresh = () => countQueue().then(setPending).catch(() => {});
    refresh();
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    window.addEventListener("cc:queue-changed", refresh);
    const id = setInterval(refresh, 15_000);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
      window.removeEventListener("cc:queue-changed", refresh);
      clearInterval(id);
    };
  }, []);

  const state: "ok" | "pending" | "offline" = !online
    ? "offline"
    : pending > 0
    ? "pending"
    : "ok";

  const cls =
    state === "ok"
      ? "bg-[var(--success)]/15 text-[var(--success)]"
      : state === "pending"
      ? "bg-[var(--gold)]/25 text-[color:oklch(0.45_0.12_70)]"
      : "bg-[var(--danger)]/15 text-[var(--danger)]";

  const dot =
    state === "ok"
      ? "bg-[var(--success)]"
      : state === "pending"
      ? "bg-[var(--gold)]"
      : "bg-[var(--danger)]";

  const label =
    state === "ok"
      ? "Sincronizado"
      : state === "pending"
      ? `${pending} pendiente${pending === 1 ? "" : "s"}`
      : "Sin conexión";

  return (
    <Link
      to="/sincronizacion"
      className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium ${cls}`}
      title={label}
      aria-label={`Estado de sincronización: ${label}`}
    >
      <span className={`size-2 rounded-full ${dot} animate-pulse`} aria-hidden />
      {state === "offline" ? (
        <WifiOff className="size-3" />
      ) : state === "pending" ? (
        <CloudUpload className="size-3" />
      ) : (
        <Wifi className="size-3" />
      )}
      <span className="hidden sm:inline">{label}</span>
      {state === "pending" && (
        <span className="sm:hidden tabular-nums font-semibold">{pending}</span>
      )}
    </Link>
  );
}
