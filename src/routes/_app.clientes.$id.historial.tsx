import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getHistorialCliente } from "@/lib/refinanciacion.functions";
import { fmtFecha, fmtFechaHora, fmtMoneda } from "@/lib/format";
import { ArrowLeft, Loader2, Banknote, AlertTriangle, RefreshCcw, FileText, Settings, Trash2 } from "lucide-react";
import { useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { modificarPagoAdmin, reasignarPagoAdmin, anularPagoAdmin, eliminarPagoAdmin } from "@/lib/creditos.functions";

export const Route = createFileRoute("/_app/clientes/$id/historial")({
  component: HistorialPage,
  head: () => ({ meta: [{ title: "Historial — CrediConfianza" }] }),
});

type Evento = {
  ts: number;
  fecha: string;
  tipo: "credito" | "pago" | "multa" | "refinanciacion";
  titulo: string;
  detalle?: string;
  monto?: number;
  signo?: "+" | "-";
  raw?: any;
};

function HistorialPage() {
  const { id } = Route.useParams();
  const qc = useQueryClient();
  const { isAdmin } = useAuth();
  
  const fetchFn = useServerFn(getHistorialCliente);
  const { data, isLoading, error } = useQuery({
    queryKey: ["historial", id],
    queryFn: () => fetchFn({ data: { cliente_id: id } }),
  });

  const { data: clientesDestino = [] } = useQuery({
    queryKey: ["clientes-destino-reasignar"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("clientes")
        .select("id, nombre_completo, creditos(id, estado)")
        .eq("activo", true)
        .is("deleted_at", null)
        .order("nombre_completo", { ascending: true });
      if (error) throw error;
      return (data ?? []).filter((c: any) =>
        c.creditos?.some((cr: any) => cr.estado === "activo")
      );
    },
    enabled: isAdmin,
  });

  // Modal State
  const [selectedPago, setSelectedPago] = useState<any>(null);
  const [monto, setMonto] = useState<string>("");
  const [metodoPago, setMetodoPago] = useState<string>("efectivo");
  const [fechaPago, setFechaPago] = useState<string>("");
  const [reasignar, setReasignar] = useState<boolean>(false);
  const [nuevoClienteId, setNuevoClienteId] = useState<string>("");
  const [motivo, setMotivo] = useState<string>("");

  const handleOpenCorrection = (pago: any) => {
    setSelectedPago(pago);
    setMonto(String(pago.monto_abono));
    setMetodoPago(pago.metodo_pago);
    setFechaPago(pago.fecha_pago);
    setReasignar(false);
    setNuevoClienteId("");
    setMotivo("");
  };

  const fnModificar = useServerFn(modificarPagoAdmin);
  const fnReasignar = useServerFn(reasignarPagoAdmin);
  const fnAnular = useServerFn(anularPagoAdmin);
  const fnEliminar = useServerFn(eliminarPagoAdmin);

  const editMutation = useMutation({
    mutationFn: async () => {
      if (reasignar) {
        if (!nuevoClienteId) throw new Error("Debe seleccionar un cliente destino");
        await fnReasignar({
          data: {
            pago_id: selectedPago.id,
            nuevo_cliente_id: nuevoClienteId,
            motivo: motivo.trim(),
          },
        });
      } else {
        await fnModificar({
          data: {
            pago_id: selectedPago.id,
            monto: Number(monto),
            metodo_pago: metodoPago as any,
            fecha_pago: fechaPago,
            motivo: motivo.trim(),
          },
        });
      }
    },
    onSuccess: () => {
      toast.success(reasignar ? "Abono reasignado correctamente" : "Abono modificado correctamente");
      qc.invalidateQueries({ queryKey: ["historial", id] });
      qc.invalidateQueries({ queryKey: ["cliente", id] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      setSelectedPago(null);
    },
    onError: (err: any) => {
      toast.error(err.message || "Error al guardar los cambios");
    },
  });

  const anularMutation = useMutation({
    mutationFn: async () => {
      await fnAnular({
        data: {
          pago_id: selectedPago.id,
          motivo: motivo.trim(),
        },
      });
    },
    onSuccess: () => {
      toast.success("Abono anulado correctamente");
      qc.invalidateQueries({ queryKey: ["historial", id] });
      qc.invalidateQueries({ queryKey: ["cliente", id] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      setSelectedPago(null);
    },
    onError: (err: any) => {
      toast.error(err.message || "Error al anular el abono");
    },
  });

  const eliminarMutation = useMutation({
    mutationFn: async () => {
      await fnEliminar({
        data: {
          pago_id: selectedPago.id,
          motivo: motivo.trim(),
        },
      });
    },
    onSuccess: () => {
      toast.success("Abono eliminado permanentemente");
      qc.invalidateQueries({ queryKey: ["historial", id] });
      qc.invalidateQueries({ queryKey: ["cliente", id] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      setSelectedPago(null);
    },
    onError: (err: any) => {
      toast.error(err.message || "Error al eliminar el abono");
    },
  });

  if (isLoading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="size-6 animate-spin text-[var(--jungle)]" />
      </div>
    );
  }
  if (error || !data) {
    return (
      <div className="text-center py-10 text-sm text-[var(--danger)]">
        No se pudo cargar el historial.
      </div>
    );
  }

  const eventos: Evento[] = [
    ...data.creditos.map((c: any) => ({
      ts: +new Date(c.created_at),
      fecha: c.created_at,
      tipo: "credito" as const,
      titulo: `Crédito ${c.tipo_credito ?? "nuevo"} — #${c.numero_credito}`,
      detalle: `Cuota ${fmtMoneda(c.valor_cuota)} · ${c.numero_cuotas} ${c.frecuencia_pago} · ${c.estado}`,
      monto: Number(c.monto_prestado),
      signo: "+" as const,
    })),
    ...data.pagos.map((p: any) => ({
      ts: +new Date(`${p.fecha_pago}T${p.hora_pago ?? "00:00:00"}`),
      fecha: `${p.fecha_pago}T${p.hora_pago ?? "00:00:00"}`,
      tipo: "pago" as const,
      titulo: `Pago ${p.metodo_pago}`,
      detalle: `Saldo restante ${fmtMoneda(p.saldo_restante)}${p.ajustado_por_admin ? " · ajustado" : ""}`,
      monto: Number(p.monto_abono),
      signo: "-" as const,
      raw: p,
    })),
    ...data.multas.map((m: any) => ({
      ts: +new Date(m.fecha_multa),
      fecha: m.fecha_multa,
      tipo: "multa" as const,
      titulo: `Multa: ${m.motivo}`,
      detalle: m.pagada ? "Pagada" : "Pendiente",
      monto: Number(m.valor_multa),
      signo: "+" as const,
    })),
    ...data.refinanciaciones.map((r: any) => ({
      ts: +new Date(r.fecha_operacion),
      fecha: r.fecha_operacion,
      tipo: "refinanciacion" as const,
      titulo: r.tipo === "ampliacion" ? "Ampliación de crédito" : "Refinanciación",
      detalle: `Saldo anterior ${fmtMoneda(r.saldo_anterior)} + ${fmtMoneda(r.monto_adicional)}`,
      monto: Number(r.nuevo_total_financiado),
    })),
  ].sort((a, b) => b.ts - a.ts);

  const r = data.resumen;

  return (
    <div className="space-y-5 pb-6">
      <div className="flex items-center gap-2">
        <Link to="/clientes/$id" params={{ id }} className="p-2 -ml-2 rounded-lg hover:bg-muted">
          <ArrowLeft className="size-5" />
        </Link>
        <h1 className="font-display text-2xl text-[var(--deep)]">Historial crediticio</h1>
      </div>

      <div className="rounded-2xl bg-[var(--deep)] text-white p-5 grid grid-cols-2 gap-3">
        <Stat label="Créditos" valor={String(r.total_creditos)} />
        <Stat label="Refinanciaciones" valor={String(r.total_refinanciaciones)} />
        <Stat label="Total prestado" valor={fmtMoneda(r.total_prestado)} />
        <Stat label="Total cobrado" valor={fmtMoneda(r.total_cobrado)} />
        <Stat label="Interés generado" valor={fmtMoneda(r.total_interes)} />
        <Stat label="Multas" valor={fmtMoneda(r.total_multas)} />
      </div>

      <section className="space-y-2">
        <h2 className="font-display text-lg text-[var(--deep)]">Línea de tiempo</h2>
        {eventos.length === 0 ? (
          <p className="text-sm text-muted-foreground py-6 text-center">Sin movimientos.</p>
        ) : (
          <ol className="relative border-l-2 border-border ml-3 space-y-3 pl-4">
            {eventos.map((e, i) => {
              const rawPago = e.raw;
              return (
                <li key={i} className="relative">
                  <span className={`absolute -left-[26px] top-2 size-4 rounded-full border-2 border-background ${pillColor(e.tipo)}`} />
                  <div className="rounded-xl bg-card border border-border p-3">
                    <div className="flex justify-between items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="text-xs text-muted-foreground flex items-center gap-1">
                          {iconFor(e.tipo)}
                          <span className="capitalize">{e.tipo}</span> · {fmtFechaHora(e.fecha)}
                        </div>
                        <div className="font-semibold text-[var(--deep)] text-sm leading-tight mt-0.5 truncate">
                          {e.titulo}
                        </div>
                        {e.detalle && (
                          <div className="text-xs text-muted-foreground mt-0.5">{e.detalle}</div>
                        )}
                      </div>
                      {typeof e.monto === "number" && (
                        <div className={`font-display text-base font-bold whitespace-nowrap ${
                          e.signo === "-" ? "text-[var(--success)]" : "text-[var(--deep)]"
                        }`}>
                          {e.signo ?? ""}{fmtMoneda(e.monto)}
                        </div>
                      )}
                    </div>
                    {isAdmin && e.tipo === "pago" && rawPago && (
                      <div className="mt-2 pt-2 border-t border-border/50 flex justify-end">
                        <button
                          type="button"
                          onClick={() => handleOpenCorrection(rawPago)}
                          className="text-[11px] font-semibold text-[var(--deep)] hover:underline flex items-center gap-1 py-1 px-2 rounded hover:bg-muted"
                        >
                          <Settings className="size-3" /> Corregir abono
                        </button>
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="font-display text-lg text-[var(--deep)]">Créditos</h2>
        <div className="space-y-2">
          {data.creditos.map((c: any) => (
            <div key={c.id} className="rounded-xl bg-card border border-border p-3 text-sm">
              <div className="flex justify-between">
                <div className="font-semibold text-[var(--deep)]">#{c.numero_credito}</div>
                <div className="text-xs capitalize text-muted-foreground">{c.estado}</div>
              </div>
              <div className="text-xs text-muted-foreground">
                {fmtFecha(c.fecha_inicio)} → {fmtFecha(c.fecha_fin_estimada)}
              </div>
              <div className="grid grid-cols-3 gap-2 mt-2 text-xs">
                <Mini label="Prestado" valor={fmtMoneda(c.monto_prestado)} />
                <Mini label="Total" valor={fmtMoneda(c.total_a_cobrar)} />
                <Mini label="Saldo" valor={fmtMoneda(c.saldo_pendiente)} />
                <Mini label="Cuota" valor={fmtMoneda(c.valor_cuota)} />
                <Mini label="Pagadas" valor={`${c.cuotas_pagadas ?? 0}/${c.numero_cuotas}`} />
                <Mini label="Atraso" valor={`${c.dias_atraso ?? 0}d`} />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Modal de Corrección de Abonos */}
      {selectedPago && (
        <Dialog open={!!selectedPago} onOpenChange={(o) => { if (!o) setSelectedPago(null); }}>
          <DialogContent className="max-w-md rounded-2xl bg-card border border-border text-foreground">
            <DialogHeader>
              <DialogTitle>Corregir Abono</DialogTitle>
              <DialogDescription>
                Ajusta los detalles del abono registrado. Estos cambios se registrarán en la bitácora de auditoría.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 my-2 text-sm">
              <div className="flex gap-4">
                <div className="flex-1 space-y-1.5">
                  <label className="text-xs font-semibold text-muted-foreground uppercase">Abono (Monto)</label>
                  <Input
                    type="number"
                    disabled={reasignar}
                    value={monto}
                    onChange={(e) => setMonto(e.target.value)}
                    className="h-10"
                    placeholder="Monto"
                  />
                </div>
                <div className="flex-1 space-y-1.5">
                  <label className="text-xs font-semibold text-muted-foreground uppercase">Método</label>
                  <select
                    disabled={reasignar}
                    value={metodoPago}
                    onChange={(e) => setMetodoPago(e.target.value)}
                    className="w-full h-10 rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm"
                  >
                    <option value="efectivo">Efectivo</option>
                    <option value="yape">Yape</option>
                    <option value="bcp">BCP</option>
                    <option value="plin">Plin</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground uppercase">Fecha del Pago</label>
                <Input
                  type="date"
                  disabled={reasignar}
                  value={fechaPago}
                  onChange={(e) => setFechaPago(e.target.value)}
                  className="h-10"
                />
              </div>

              <div className="flex items-center space-x-2 py-2 border-y border-border/50">
                <input
                  type="checkbox"
                  id="chk-reasignar"
                  checked={reasignar}
                  onChange={(e) => setReasignar(e.target.checked)}
                  className="size-4 rounded border-gray-300 text-[var(--deep)] focus:ring-[var(--deep)]"
                />
                <label htmlFor="chk-reasignar" className="text-xs font-bold text-[var(--deep)] uppercase cursor-pointer select-none">
                  Reasignar abono a otro cliente
                </label>
              </div>

              {reasignar && (
                <div className="space-y-1.5 bg-muted/30 p-3 rounded-xl border border-border/40">
                  <label className="text-xs font-semibold text-muted-foreground uppercase">Cliente Destino (Con crédito activo)</label>
                  <select
                    value={nuevoClienteId}
                    onChange={(e) => setNuevoClienteId(e.target.value)}
                    className="w-full h-10 rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm"
                  >
                    <option value="">Selecciona un cliente...</option>
                    {clientesDestino.map((c: any) => (
                      <option key={c.id} value={c.id}>
                        {c.nombre_completo}
                      </option>
                    ))}
                  </select>
                  <p className="text-[10px] text-muted-foreground">
                    Nota: El abono se restará de este cliente y se sumará al crédito activo del cliente seleccionado.
                  </p>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground uppercase flex items-center gap-1">
                  Motivo de la Modificación <span className="text-[var(--danger)]">*</span>
                </label>
                <Textarea
                  value={motivo}
                  onChange={(e) => setMotivo(e.target.value)}
                  placeholder="Explique el motivo del ajuste (mínimo 5 caracteres)"
                  className="min-h-[80px]"
                />
              </div>
            </div>

            <DialogFooter className="flex flex-col gap-2 sm:flex-row sm:justify-between pt-2">
              <div className="flex gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  disabled={editMutation.isPending || anularMutation.isPending || eliminarMutation.isPending || motivo.trim().length < 5}
                  onClick={() => {
                    if (confirm("¿Estás seguro de que deseas ANULAR este abono? El saldo se recalculará automáticamente.")) {
                      anularMutation.mutate();
                    }
                  }}
                  className="flex-1 sm:flex-initial h-10 px-4 rounded-xl border border-[var(--danger)] text-[var(--danger)] hover:bg-[var(--danger)]/10 text-xs font-semibold disabled:opacity-50 disabled:pointer-events-none"
                >
                  Anular
                </button>
                <button
                  type="button"
                  disabled={editMutation.isPending || anularMutation.isPending || eliminarMutation.isPending || motivo.trim().length < 5}
                  onClick={() => {
                    if (confirm("ATENCIÓN: ¿Estás seguro de que deseas ELIMINAR PERMANENTEMENTE este abono de la base de datos? Esta acción es irreversible.")) {
                      eliminarMutation.mutate();
                    }
                  }}
                  className="size-10 grid place-items-center rounded-xl bg-[var(--danger)] text-white hover:bg-[var(--danger)]/90 disabled:opacity-50 disabled:pointer-events-none"
                  title="Eliminar permanentemente"
                >
                  <Trash2 className="size-4" />
                </button>
              </div>

              <div className="flex gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setSelectedPago(null)}
                  className="flex-1 sm:flex-initial h-10 px-4 rounded-xl border border-border bg-background hover:bg-muted text-xs font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={editMutation.isPending || anularMutation.isPending || eliminarMutation.isPending || motivo.trim().length < 5 || (reasignar && !nuevoClienteId)}
                  onClick={() => editMutation.mutate()}
                  className="flex-1 sm:flex-initial h-10 px-4 rounded-xl bg-[var(--jungle)] text-white hover:bg-[var(--jungle)]/90 text-xs font-semibold disabled:opacity-50 disabled:pointer-events-none"
                >
                  {editMutation.isPending ? "Guardando..." : "Guardar"}
                </button>
              </div>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

function pillColor(t: Evento["tipo"]) {
  switch (t) {
    case "credito": return "bg-[var(--jungle)]";
    case "pago": return "bg-[var(--success)]";
    case "multa": return "bg-[var(--danger)]";
    case "refinanciacion": return "bg-[var(--gold)]";
  }
}

function iconFor(t: Evento["tipo"]) {
  const cls = "size-3";
  if (t === "pago") return <Banknote className={cls} />;
  if (t === "multa") return <AlertTriangle className={cls} />;
  if (t === "refinanciacion") return <RefreshCcw className={cls} />;
  return <FileText className={cls} />;
}

function Stat({ label, valor }: { label: string; valor: string }) {
  return (
    <div>
      <div className="text-[10px] uppercase opacity-70">{label}</div>
      <div className="font-display text-lg font-bold leading-tight">{valor}</div>
    </div>
  );
}

function Mini({ label, valor }: { label: string; valor: React.ReactNode }) {
  return (
    <div className="rounded-lg bg-muted/40 p-2">
      <div className="text-[10px] uppercase text-muted-foreground">{label}</div>
      <div className="font-semibold text-[var(--deep)] truncate">{valor}</div>
    </div>
  );
}
