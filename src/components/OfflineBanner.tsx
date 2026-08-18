import { useEffect, useState } from "react";
import { WifiOff, CloudUpload, Loader2 } from "lucide-react";
import { countQueue, flushQueue } from "@/lib/sync-queue";
import { toast } from "sonner";

export function OfflineBanner() {
  const [online, setOnline] = useState(
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );
  const [pending, setPending] = useState(0);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    const refresh = () => countQueue().then(setPending).catch(() => {});
    refresh();
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    window.addEventListener("cc:queue-changed", refresh);
    const i = setInterval(refresh, 8000);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
      window.removeEventListener("cc:queue-changed", refresh);
      clearInterval(i);
    };
  }, []);

  const sync = async () => {
    setSyncing(true);
    const r = await flushQueue();
    setSyncing(false);
    if (r.ok > 0) toast.success(`${r.ok} operación(es) sincronizada(s)`);
    if (r.failed > 0) toast.error(`${r.failed} falló al sincronizar`);
    countQueue().then(setPending);
  };

  if (online && pending === 0) return null;

  return (
    <div
      className={`px-3 py-2 text-xs font-medium flex items-center justify-between gap-2 ${
        !online ? "bg-amber-500 text-amber-950" : "bg-[var(--jungle)] text-white"
      }`}
    >
      <div className="flex items-center gap-2 min-w-0">
        {!online ? (
          <>
            <WifiOff className="size-4 shrink-0" />
            <span className="truncate">Sin conexión — los cobros se guardan localmente</span>
          </>
        ) : (
          <>
            <CloudUpload className="size-4 shrink-0" />
            <span className="truncate">{pending} operación(es) pendiente(s) de subir</span>
          </>
        )}
      </div>
      {online && pending > 0 ? (
        <button
          onClick={sync}
          disabled={syncing}
          className="shrink-0 rounded-md bg-white/20 hover:bg-white/30 px-2 py-1 text-[11px] flex items-center gap-1"
        >
          {syncing ? <Loader2 className="size-3 animate-spin" /> : null}
          Sincronizar
        </button>
      ) : (
        <span className="shrink-0 rounded-md bg-white/20 px-2 py-0.5 text-[11px]">
          {pending > 0 ? `${pending} en cola` : "offline"}
        </span>
      )}
    </div>
  );
}
