import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowLeft, CloudUpload, Loader2, Trash2, WifiOff, CheckCircle2 } from "lucide-react";
import { listQueue, flushQueue, removeFromQueue, getLastSync, type QueuedOp } from "@/lib/sync-queue";
import { toast } from "sonner";
import { fmtMoneda, fmtFechaHora } from "@/lib/format";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_app/sincronizacion")({
  component: SyncPage,
  head: () => ({ meta: [{ title: "Sincronización — CrediConfianza" }] }),
});

function SyncPage() {
  const [items, setItems] = useState<QueuedOp[]>([]);
  const [online, setOnline] = useState(typeof navigator !== "undefined" ? navigator.onLine : true);
  const [busy, setBusy] = useState(false);
  const [lastSync, setLastSync] = useState<number | null>(getLastSync());

  const refresh = () => {
    listQueue().then(setItems);
    setLastSync(getLastSync());
  };

  useEffect(() => {
    refresh();
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    window.addEventListener("cc:queue-changed", refresh);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
      window.removeEventListener("cc:queue-changed", refresh);
    };
  }, []);

  const sync = async () => {
    if (!online) {
      toast.error("Sin conexión");
      return;
    }
    setBusy(true);
    const r = await flushQueue();
    setBusy(false);
    if (r.ok > 0) toast.success(`${r.ok} operación(es) sincronizada(s)`);
    if (r.failed > 0) toast.error(`${r.failed} con error`);
    if (r.ok === 0 && r.failed === 0) toast.message("Todo está al día");
    refresh();
  };

  const descartar = async (id: string) => {
    if (!confirm("¿Descartar esta operación pendiente? No se podrá recuperar.")) return;
    await removeFromQueue(id);
    refresh();
  };

  const state: "ok" | "pending" | "offline" = !online
    ? "offline"
    : items.length > 0
    ? "pending"
    : "ok";

  const headerCls =
    state === "ok"
      ? "bg-[var(--success)] text-white"
      : state === "pending"
      ? "bg-[var(--gold)] text-[var(--deep)]"
      : "bg-[var(--danger)] text-white";

  return (
    <div className="space-y-5 pb-6">
      <div className="flex items-center gap-2">
        <Link to="/mas" className="p-2 -ml-2 rounded-lg hover:bg-muted">
          <ArrowLeft className="size-5" />
        </Link>
        <div>
          <h1 className="font-display text-2xl text-[var(--deep)] leading-tight">Sincronización</h1>
          <p className="text-xs text-muted-foreground">Operaciones guardadas sin conexión</p>
        </div>
      </div>

      <div className={`rounded-2xl p-4 ${headerCls}`}>
        <div className="flex items-center justify-between text-sm">
          <div className="flex items-center gap-2">
            {state === "offline" ? (
              <WifiOff className="size-4" />
            ) : state === "pending" ? (
              <CloudUpload className="size-4" />
            ) : (
              <CheckCircle2 className="size-4" />
            )}
            <span className="font-semibold">
              {state === "offline" ? "Sin conexión" : state === "pending" ? "Pendientes por subir" : "Todo al día"}
            </span>
          </div>
          <span className="opacity-90 font-mono">{items.length}</span>
        </div>
        <div className="text-[11px] opacity-80 mt-1">
          Última sincronización: {lastSync ? fmtFechaHora(new Date(lastSync)) : "—"}
        </div>
      </div>

      <Button
        onClick={sync}
        disabled={!online || busy}
        className="w-full h-12 bg-[var(--jungle)] hover:bg-[var(--jungle)]/90"
      >
        {busy ? <Loader2 className="size-4 animate-spin mr-2" /> : <CloudUpload className="size-4 mr-2" />}
        Sincronizar ahora
      </Button>


      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          No hay operaciones pendientes. Todo está al día.
        </div>
      ) : (
        <ul className="space-y-2">
          {items.map((op) => (
            <li key={op.id} className="rounded-xl bg-white border border-border p-3 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-sm font-medium text-[var(--deep)]">
                  {op.kind === "pago" ? "Cobro" : op.kind === "gasto" ? "Gasto" : "Actualización"}
                  {op.kind === "pago" || op.kind === "gasto" ? (
                    <span className="ml-2 text-[var(--jungle)] tabular-nums">
                      {fmtMoneda(Number((op.payload as any).monto_abono ?? (op.payload as any).monto ?? 0))}
                    </span>
                  ) : null}
                </div>
                <div className="text-[11px] text-muted-foreground mt-0.5">
                  {new Date(op.createdAt).toLocaleString("es-PE")}
                </div>
                {op.kind === "gasto" ? (
                  <div className="text-xs text-muted-foreground mt-0.5 truncate">
                    {(op.payload as any).descripcion}
                  </div>
                ) : null}
              </div>
              <button
                onClick={() => descartar(op.id)}
                className="shrink-0 p-2 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                aria-label="Descartar"
              >
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
