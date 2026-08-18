import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import {
  pagoSchema,
  LABEL_METODO,
  calcularMora,
  hoyISO,
  type MetodoPago,
  type PagoForm,
} from "@/lib/cobros";
import { registrarPago } from "@/lib/creditos.functions";
import { fmtMoneda, fmtFecha } from "@/lib/format";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Loader2, DollarSign, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { enqueue } from "@/lib/sync-queue";

export const Route = createFileRoute("/_app/clientes/$id/cobrar")({
  component: CobrarPage,
  head: () => ({ meta: [{ title: "Registrar cobro — CrediConfianza" }] }),
});

function CobrarPage() {
  const { id } = Route.useParams();
  const { user } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();

  const { data: ctx, isLoading } = useQuery({
    queryKey: ["cobrar-ctx", id],
    queryFn: async () => {
      const { data: cliente, error: e1 } = await supabase
        .from("clientes")
        .select("id, nombre_completo, codigo_cliente")
        .eq("id", id)
        .is("deleted_at", null)
        .maybeSingle();
      if (e1) throw e1;
      const { data: credito, error: e2 } = await supabase
        .from("creditos")
        .select("*")
        .eq("cliente_id", id)
        .eq("estado", "activo")
        .is("deleted_at", null)
        .maybeSingle();
      if (e2) throw e2;
      return { cliente, credito };
    },
  });

  const credito = ctx?.credito as any | null;
  const cliente = ctx?.cliente;

  const mora = useMemo(() => {
    if (!credito) return null;
    return calcularMora({
      fecha_inicio: credito.fecha_inicio,
      frecuencia_pago: credito.frecuencia_pago,
      numero_cuotas: credito.numero_cuotas,
      cuotas_pagadas: credito.cuotas_pagadas ?? 0,
      valor_cuota: Number(credito.valor_cuota),
    });
  }, [credito]);

  const [form, setForm] = useState<PagoForm>({
    monto_abono: "" as unknown as number,
    metodo_pago: "efectivo",
    fecha_pago: hoyISO(),
  });
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Defaults sugeridos cuando carga el crédito
  useMemo(() => {
    if (!credito || form.monto_abono) return;
    const sug = mora && mora.cuotasAtrasadas > 0
      ? Number(credito.valor_cuota) * mora.cuotasAtrasadas
      : Number(credito.valor_cuota);
    setForm((f) => ({ ...f, monto_abono: sug as unknown as number }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [credito]);

  const set = <K extends keyof PagoForm>(k: K, v: PagoForm[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const sugerencias = useMemo(() => {
    if (!credito) return [];
    const c = Number(credito.valor_cuota);
    const saldo = Number(credito.saldo_pendiente);
    const arr = [{ label: "1 cuota", v: c }];
    if (mora && mora.cuotasAtrasadas > 1) arr.push({ label: `${mora.cuotasAtrasadas} cuotas`, v: c * mora.cuotasAtrasadas });
    arr.push({ label: "Saldo total", v: saldo });
    return arr.filter((x) => x.v > 0 && x.v <= saldo);
  }, [credito, mora]);

  const mut = useMutation({
    mutationFn: async () => {
      if (!user) throw new Error("Sesión expirada");
      if (!credito || !cliente) throw new Error("Crédito no encontrado");

      const parsed = pagoSchema.safeParse(form);
      if (!parsed.success) {
        const errs: Record<string, string> = {};
        parsed.error.issues.forEach((i) => (errs[i.path[0] as string] = i.message));
        setErrors(errs);
        throw new Error("Revisa los campos");
      }
      setErrors({});

      const monto = Number(parsed.data.monto_abono);
      const saldoActual = Number(credito.saldo_pendiente);
      if (monto > saldoActual + 0.001) {
        throw new Error(`El abono supera el saldo (${fmtMoneda(saldoActual)})`);
      }

      const input = {
        credito_id: credito.id,
        monto_abono: monto,
        metodo_pago: parsed.data.metodo_pago,
        fecha_pago: parsed.data.fecha_pago,
      };

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        await enqueue({ kind: "pago_srv", payload: input });
        const saldoRestanteOpt = Math.round((saldoActual - monto) * 100) / 100;
        return { cancelado: saldoRestanteOpt <= 0.001, saldoRestante: saldoRestanteOpt, offline: true };
      }

      const r = await registrarPago({ data: input });
      return { cancelado: r.cancelado, saldoRestante: r.saldo_restante, offline: false };
    },
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["cliente", id] });
      qc.invalidateQueries({ queryKey: ["clientes"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.invalidateQueries({ queryKey: ["cobros-dia"] });
      qc.invalidateQueries({ queryKey: ["pagos-hoy"] });
      qc.invalidateQueries({ queryKey: ["perfil-credit", id] });
      if (r.offline) {
        toast.success("Guardado sin conexión. Se subirá cuando vuelva el internet.");
      } else {
        toast.success(r.cancelado ? "¡Crédito cancelado!" : "Abono registrado");
      }
      nav({ to: "/clientes/$id", params: { id } });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (isLoading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="size-6 animate-spin text-[var(--jungle)]" />
      </div>
    );
  }

  if (!credito) {
    return (
      <div className="space-y-4">
        <Link to="/clientes/$id" params={{ id }} className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <ArrowLeft className="size-4" /> Volver
        </Link>
        <div className="rounded-2xl border border-dashed border-border p-8 text-center">
          <p className="text-muted-foreground">Este cliente no tiene crédito activo.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-6">
      <div className="flex items-center gap-2">
        <Link to="/clientes/$id" params={{ id }} className="p-2 -ml-2 rounded-lg hover:bg-muted">
          <ArrowLeft className="size-5" />
        </Link>
        <div className="min-w-0">
          <h1 className="font-display text-2xl text-[var(--deep)] leading-tight">Registrar cobro</h1>
          <p className="text-xs text-muted-foreground truncate">
            {cliente?.nombre_completo} · #{cliente?.codigo_cliente}
          </p>
        </div>
      </div>

      {/* Resumen del crédito */}
      <div className="rounded-2xl bg-gradient-to-br from-[var(--jungle)] to-[var(--jungle)]/85 text-white p-5 shadow-md">
        <div className="text-[11px] uppercase opacity-80">Saldo pendiente</div>
        <div className="font-display text-4xl font-bold leading-tight">
          {fmtMoneda(credito.saldo_pendiente)}
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
          <Mini label="Cuota" v={fmtMoneda(credito.valor_cuota)} />
          <Mini label="Pagadas" v={`${credito.cuotas_pagadas ?? 0}/${credito.numero_cuotas}`} />
          <Mini label="Frecuencia" v={String(credito.frecuencia_pago)} />
        </div>
      </div>

      {/* Aviso de mora */}
      {mora && mora.cuotasAtrasadas > 0 && (
        <div className="rounded-2xl p-4 bg-[var(--danger)]/10 border border-[var(--danger)]/30 flex items-start gap-3">
          <AlertTriangle className="size-5 text-[var(--danger)] shrink-0 mt-0.5" />
          <div className="flex-1 text-sm">
            <div className="font-semibold text-[var(--danger)]">
              {mora.cuotasAtrasadas} cuota{mora.cuotasAtrasadas === 1 ? "" : "s"} en mora · {mora.diasAtraso}d
            </div>
            <div className="text-muted-foreground">
              Vencido: <span className="font-semibold text-foreground">{fmtMoneda(mora.montoVencido)}</span>
            </div>
          </div>
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          mut.mutate();
        }}
        className="space-y-4"
      >
        <div className="rounded-2xl bg-card border border-border p-4 space-y-4">
          <div className="space-y-1.5">
            <Label className="text-xs uppercase tracking-wider text-muted-foreground">Monto a abonar (S/) *</Label>
            <Input
              inputMode="decimal"
              value={String(form.monto_abono ?? "")}
              onChange={(e) => set("monto_abono", e.target.value as unknown as number)}
              className="h-14 text-2xl font-bold text-[var(--deep)]"
              autoFocus
            />
            {errors.monto_abono && <p className="text-xs text-[var(--danger)]">{errors.monto_abono}</p>}
            {sugerencias.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-2">
                {sugerencias.map((s) => (
                  <button
                    key={s.label}
                    type="button"
                    onClick={() => set("monto_abono", s.v as unknown as number)}
                    className="text-xs font-semibold rounded-full px-3 py-1.5 bg-[var(--jungle)]/10 text-[var(--jungle)] hover:bg-[var(--jungle)]/20"
                  >
                    {s.label} · {fmtMoneda(s.v)}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs uppercase tracking-wider text-muted-foreground">Método de pago *</Label>
            <div className="grid grid-cols-4 gap-2">
              {(["efectivo", "yape", "bcp", "plin"] as MetodoPago[]).map((m) => {
                const activo = form.metodo_pago === m;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => set("metodo_pago", m)}
                    className={`h-12 rounded-xl border text-xs font-semibold transition ${
                      activo
                        ? "bg-[var(--jungle)] text-white border-[var(--jungle)]"
                        : "bg-card border-border text-[var(--deep)] hover:bg-muted"
                    }`}
                  >
                    {LABEL_METODO[m]}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs uppercase tracking-wider text-muted-foreground">Fecha del pago *</Label>
            <Input
              type="date"
              value={form.fecha_pago}
              onChange={(e) => set("fecha_pago", e.target.value)}
              className="h-12"
              max={hoyISO()}
            />
            {errors.fecha_pago && <p className="text-xs text-[var(--danger)]">{errors.fecha_pago}</p>}
          </div>
        </div>

        <Button
          type="submit"
          disabled={mut.isPending}
          className="w-full h-14 text-base font-semibold bg-[var(--jungle)] hover:bg-[var(--jungle)]/90"
        >
          {mut.isPending ? (
            <Loader2 className="size-5 animate-spin" />
          ) : (
            <>
              <DollarSign className="size-5 mr-2" />
              Confirmar abono
            </>
          )}
        </Button>
        <p className="text-[11px] text-center text-muted-foreground">
          Crédito iniciado el {fmtFecha(credito.fecha_inicio)}
        </p>
      </form>
    </div>
  );
}

function Mini({ label, v }: { label: string; v: string }) {
  return (
    <div className="rounded-lg bg-white/10 p-2">
      <div className="text-[10px] uppercase opacity-75">{label}</div>
      <div className="font-semibold capitalize truncate">{v}</div>
    </div>
  );
}
