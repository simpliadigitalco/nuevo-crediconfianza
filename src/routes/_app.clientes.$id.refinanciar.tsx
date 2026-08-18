import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMemo, useState, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import {
  calcularCredito,
  creditoSchema,
  hoyISO,
  LABEL_FRECUENCIA,
  type CreditoForm,
  type Frecuencia,
} from "@/lib/creditos";
import { refinanciarCredito } from "@/lib/refinanciacion.functions";
import { getInteresPolicy } from "@/lib/interes.functions";

import { fmtMoneda } from "@/lib/format";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Loader2, RefreshCcw, Calculator, Lock } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_app/clientes/$id/refinanciar")({
  component: RefinanciarPage,
  head: () => ({ meta: [{ title: "Refinanciar — CrediConfianza" }] }),
});

function addDays(iso: string, n: number): string {
  if (!iso) return "";
  const d = new Date(iso + "T00:00:00");
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
}

function RefinanciarPage() {
  const { id } = Route.useParams();
  const { user, isAdmin } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();

  const { data: cliente, isLoading } = useQuery({
    queryKey: ["cliente-refi", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("clientes")
        .select("id, nombre_completo, codigo_cliente, permitir_quincenal, total_refinanciaciones, creditos(*)")
        .eq("id", id)
        .is("deleted_at", null)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const { data: cfg } = useQuery({
    queryKey: ["cfg-global"],
    queryFn: async () => {
      const { data } = await supabase
        .from("configuracion_global")
        .select("interes_default, plazo_diario_default, semanas_default, quincenal_habilitado")
        .limit(1)
        .maybeSingle();
      return data;
    },
  });

  const fnPolicy = useServerFn(getInteresPolicy);
  const { data: policy } = useQuery({
    queryKey: ["interes-policy", id],
    queryFn: () => fnPolicy({ data: { cliente_id: id } }),
    enabled: !!id,
  });
  const interesAplicado = policy?.interes_default ?? Number(cfg?.interes_default ?? 20);

  const allowedFrequencies = ((policy?.allowed_frequencies as Frecuencia[] | undefined) ?? ["diario", "semanal"])
    .filter((f) => f !== "quincenal" || isAdmin);
  const plazos = policy?.plazos ?? { diario_min: 1, diario_max: 24, diario_default: 20, semanal_cuotas: 4, quincenal_cuotas: 2 };
  const defaultCuotas = (f: Frecuencia) => f === "diario" ? plazos.diario_default : f === "semanal" ? plazos.semanal_cuotas : plazos.quincenal_cuotas;
  const quincenalHab = allowedFrequencies.includes("quincenal") && !!policy?.quincenal_enabled;


  const creditos = ((cliente?.creditos ?? []) as any[]).filter((c) => !c.deleted_at);
  const activo = creditos.find((c) => c.estado === "activo");
  const cancelados = creditos
    .filter((c) => c.estado !== "activo" && c.habilitado_refinanciar)
    .sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
  const padre = activo ?? cancelados[0];
  const saldoAnterior = Number(activo?.saldo_pendiente ?? 0);
  const tipo: "renovacion" | "refinanciacion" = activo ? "renovacion" : "refinanciacion";

  const [fechaDesembolso, setFechaDesembolso] = useState<string>(hoyISO());
  const [form, setForm] = useState<CreditoForm>({
    monto_prestado: "" as unknown as number, // este es el monto ADICIONAL
    interes_porcentaje: 20,
    seguro_valor: 0,
    frecuencia_pago: "diario",
    numero_cuotas: 20,
    fecha_inicio: addDays(hoyISO(), 1),
  });
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Auto-calcular primer pago al cambiar desembolso o frecuencia
  useEffect(() => {
    if (!fechaDesembolso) return;
    const offset = form.frecuencia_pago === "diario" ? 1 : form.frecuencia_pago === "semanal" ? 7 : 15;
    setForm((f) => ({ ...f, fecha_inicio: addDays(fechaDesembolso, offset) }));
  }, [fechaDesembolso, form.frecuencia_pago]);

  const set = <K extends keyof CreditoForm>(k: K, v: CreditoForm[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  // Forzar interés, frecuencia y plazo según la política del admin
  useEffect(() => {
    if (!policy) return;
    setForm((f) => {
      const allowed = policy.allowed_frequencies as Frecuencia[];
      const nextFreq = allowed.includes(f.frecuencia_pago) ? f.frecuencia_pago : allowed[0] ?? "diario";
      const p = policy.plazos;
      let nextCuotas: number;
      if (nextFreq === "diario") {
        const n = Number(f.numero_cuotas);
        nextCuotas = Number.isInteger(n) && n >= p.diario_min && n <= p.diario_max ? n : p.diario_default;
      } else if (nextFreq === "semanal") {
        nextCuotas = p.semanal_cuotas;
      } else {
        nextCuotas = p.quincenal_cuotas;
      }
      return { ...f, interes_porcentaje: policy.interes_default, frecuencia_pago: nextFreq, numero_cuotas: nextCuotas };
    });
  }, [policy]);

  const setFrecuencia = (f: Frecuencia) => {
    if (!allowedFrequencies.includes(f)) return;
    setForm((prev) => ({ ...prev, frecuencia_pago: f, numero_cuotas: defaultCuotas(f) }));
  };

  const montoAdicional = Number(form.monto_prestado || 0);
  const nuevoTotalFinanciado = saldoAnterior + montoAdicional;

  // Para preview, calculamos sobre el total (saldo anterior + adicional)
  const preview = useMemo(() => {
    if (!nuevoTotalFinanciado || nuevoTotalFinanciado <= 0) return null;
    const parsed = creditoSchema.safeParse({
      ...form,
      monto_prestado: nuevoTotalFinanciado,
    });
    if (!parsed.success) return null;
    try {
      return calcularCredito(parsed.data);
    } catch {
      return null;
    }
  }, [form, nuevoTotalFinanciado]);

  const cuotasPagadasPadre = Number(padre?.cuotas_pagadas ?? 0);
  const MIN = 0;
  const puedeRefinanciar = !!padre;
  const cuotasRestantes = 0;

  const refinanciarFn = useServerFn(refinanciarCredito);
  const mut = useMutation({
    mutationFn: async () => {
      if (!user) throw new Error("Sesión expirada");
      if (!cliente) throw new Error("Cliente no encontrado");
      const parsed = creditoSchema.safeParse({ ...form, monto_prestado: nuevoTotalFinanciado });
      if (!parsed.success) {
        const errs: Record<string, string> = {};
        parsed.error.issues.forEach((i) => (errs[i.path[0] as string] = i.message));
        setErrors(errs);
        throw new Error("Revisa los campos marcados");
      }
      setErrors({});
      return await refinanciarFn({
        data: {
          cliente_id: id,
          monto_adicional: montoAdicional,
          interes_porcentaje: interesAplicado, // ignorado por el servidor; recalculado desde política
          seguro_valor: Number(parsed.data.seguro_valor ?? 0),
          frecuencia_pago: parsed.data.frecuencia_pago,
          numero_cuotas: Number(parsed.data.numero_cuotas),
          fecha_inicio: parsed.data.fecha_inicio,
        },
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["cliente", id] });
      qc.invalidateQueries({ queryKey: ["perfil-credit", id] });
      qc.invalidateQueries({ queryKey: ["clientes"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.invalidateQueries({ queryKey: ["historial", id] });
      toast.success(tipo === "renovacion" ? "Renovación realizada" : "Refinanciación realizada");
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

  return (
    <div className="space-y-5 pb-6">
      <div className="flex items-center gap-2">
        <Link to="/clientes/$id" params={{ id }} className="p-2 -ml-2 rounded-lg hover:bg-muted">
          <ArrowLeft className="size-5" />
        </Link>
        <div className="min-w-0">
          <h1 className="font-display text-2xl text-[var(--deep)] leading-tight">
            {tipo === "renovacion" ? "Prestar más" : "Refinanciar"}
          </h1>
          {cliente && (
            <p className="text-xs text-muted-foreground truncate">
              {cliente.nombre_completo} · #{cliente.codigo_cliente}
            </p>
          )}
        </div>
      </div>

      {!padre && (
        <div className="rounded-2xl bg-[var(--danger)]/10 border border-[var(--danger)]/30 p-4 text-sm text-[var(--danger)]">
          Este cliente no tiene crédito activo ni créditos habilitados para refinanciar.
        </div>
      )}

      {padre && !puedeRefinanciar && (
        <div className="rounded-2xl bg-[var(--gold)]/15 border border-[var(--gold)]/40 p-4 text-sm text-[var(--deep)] flex items-start gap-2">
          <Lock className="size-4 mt-0.5 shrink-0" />
          <div>
            <p className="font-semibold">Aún no se puede refinanciar</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              El cliente lleva {cuotasPagadasPadre} cuota(s) pagada(s). Faltan {cuotasRestantes} para alcanzar el mínimo de {MIN}.
            </p>
          </div>
        </div>
      )}

      {puedeRefinanciar && (
        <>
          {/* Resumen origen */}
          <div className="rounded-2xl bg-[var(--deep)] text-white p-4 space-y-1">
            <div className="text-[11px] uppercase opacity-70">
              {tipo === "renovacion" ? "Renovación sobre crédito activo" : "Refinanciación de crédito cerrado"}
            </div>
            <div className="text-xs font-mono opacity-80">#{padre.numero_credito}</div>
            <div className="grid grid-cols-2 gap-3 pt-2">
              <div>
                <div className="text-[10px] uppercase opacity-70">Saldo anterior</div>
                <div className="font-display text-xl font-bold">{fmtMoneda(saldoAnterior)}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase opacity-70">+ Adicional</div>
                <div className="font-display text-xl font-bold text-[var(--gold)]">
                  {fmtMoneda(montoAdicional)}
                </div>
              </div>
            </div>
            <div className="pt-2 border-t border-white/10 mt-2">
              <div className="text-[10px] uppercase opacity-70">Nuevo monto financiado</div>
              <div className="font-display text-2xl font-bold">{fmtMoneda(nuevoTotalFinanciado)}</div>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              mut.mutate();
            }}
            className="space-y-4"
          >
            <div className="rounded-2xl bg-card border border-border p-4 space-y-4">
              <Campo
                label={
                  tipo === "renovacion"
                    ? "Monto adicional a prestar (S/) *"
                    : "Monto a prestar (S/) *"
                }
                error={errors.monto_prestado}
              >
                <Input
                  inputMode="decimal"
                  value={String(form.monto_prestado ?? "")}
                  onChange={(e) => set("monto_prestado", e.target.value as unknown as number)}
                  placeholder="0.00"
                  className="h-12 text-lg font-semibold"
                  autoFocus
                />
              </Campo>

              <div className="grid grid-cols-2 gap-3">
                <Campo label="Interés aplicado">
                  <div className="h-12 rounded-xl border border-border bg-muted/50 px-3 flex items-center gap-2">
                    <Lock className="size-4 text-muted-foreground" />
                    <span className="font-display text-lg font-bold text-[var(--deep)]">{interesAplicado}%</span>
                    <span className="ml-auto text-[10px] uppercase tracking-wider text-muted-foreground">
                      {policy?.fuente === "cliente" ? "Cliente" : policy?.fuente === "asesor" ? "Asesor" : "Global"}
                    </span>
                  </div>
                </Campo>

                <Campo label="Seguro (S/)" error={errors.seguro_valor}>
                  <Input
                    inputMode="decimal"
                    value={String(form.seguro_valor ?? "")}
                    onChange={(e) => set("seguro_valor", e.target.value as unknown as number)}
                    placeholder="0"
                    className="h-12"
                  />
                </Campo>
              </div>

              <Campo label="Frecuencia de pago *">
                <div className={`grid gap-2 ${allowedFrequencies.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
                  {allowedFrequencies.map((f) => {
                    const disabled = f === "quincenal" && !quincenalHab;
                    const sel = form.frecuencia_pago === f;
                    return (
                      <button
                        type="button"
                        key={f}
                        disabled={disabled}
                        onClick={() => setFrecuencia(f)}
                        className={`h-12 rounded-xl border text-sm font-semibold transition ${
                          disabled
                            ? "bg-muted text-muted-foreground/50 border-border cursor-not-allowed"
                            : sel
                            ? "bg-[var(--jungle)] text-white border-[var(--jungle)]"
                            : "bg-card border-border text-[var(--deep)] hover:bg-muted"
                        }`}
                      >
                        {LABEL_FRECUENCIA[f]}
                      </button>
                    );
                  })}
                </div>
              </Campo>

              <Campo label="Plazo (cuotas)" error={errors.numero_cuotas}>
                {form.frecuencia_pago === "diario" && (
                  <>
                    <Input
                      inputMode="numeric"
                      type="number"
                      min={plazos.diario_min}
                      max={plazos.diario_max}
                      value={String(form.numero_cuotas ?? "")}
                      onChange={(e) => set("numero_cuotas", e.target.value as unknown as number)}
                      className="h-12 text-lg font-semibold"
                    />
                    <p className="text-[11px] text-muted-foreground mt-1">Rango autorizado: {plazos.diario_min}–{plazos.diario_max} días</p>
                  </>
                )}
                {form.frecuencia_pago === "semanal" && (
                  <div className="h-12 rounded-xl border border-border bg-muted grid place-items-center text-sm font-semibold text-muted-foreground">
                    {plazos.semanal_cuotas} semanas
                  </div>
                )}
                {form.frecuencia_pago === "quincenal" && (
                  <div className="h-12 rounded-xl border border-border bg-muted grid place-items-center text-sm font-semibold text-muted-foreground">
                    {plazos.quincenal_cuotas} cuotas
                  </div>
                )}
              </Campo>

              <div className="grid grid-cols-2 gap-3">
                <Campo label="Fecha inicio *">
                  <Input
                    type="date"
                    value={fechaDesembolso}
                    onChange={(e) => setFechaDesembolso(e.target.value)}
                    className="h-12"
                  />
                </Campo>
                <Campo label="Primer cobro *" error={errors.fecha_inicio}>
                  <Input
                    type="date"
                    value={form.fecha_inicio}
                    onChange={(e) => set("fecha_inicio", e.target.value)}
                    className="h-12"
                  />
                </Campo>
              </div>
            </div>

            {/* Vista previa */}
            <div className="rounded-2xl bg-gradient-to-br from-[var(--jungle)] to-[var(--jungle)]/85 text-white p-5 shadow-md">
              <div className="flex items-center gap-2 mb-3 opacity-90">
                <Calculator className="size-4" />
                <span className="text-xs uppercase tracking-wider font-semibold">Vista previa</span>
              </div>
              {preview ? (
                <>
                  <div className="text-[11px] uppercase opacity-80">Total a cobrar</div>
                  <div className="font-display text-4xl font-bold leading-tight">
                    {fmtMoneda(preview.total_a_cobrar)}
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                    <PrevRow label="Cuota" valor={fmtMoneda(preview.valor_cuota)} fuerte />
                    <PrevRow label="N° cuotas" valor={String(preview.numero_cuotas)} fuerte />
                    <PrevRow label="Interés" valor={fmtMoneda(preview.interes_valor)} />
                    <PrevRow label="Seguro" valor={fmtMoneda(preview.seguro_valor)} />
                    <PrevRow label="Plazo" valor={`${preview.plazo_dias} días`} />
                    <PrevRow
                      label="Termina"
                      valor={preview.fecha_fin_estimada.split("-").reverse().join("/")}
                    />
                  </div>
                </>
              ) : (
                <p className="text-sm opacity-80">Ingresa el monto para ver el cálculo</p>
              )}
            </div>

            <Button
              type="submit"
              disabled={mut.isPending || !preview || !puedeRefinanciar}
              className="w-full h-14 text-base font-semibold bg-[var(--gold)] text-[var(--deep)] hover:bg-[var(--gold)]/90"
            >
              {mut.isPending ? (
                <Loader2 className="size-5 animate-spin" />
              ) : (
                <>
                  <RefreshCcw className="size-5 mr-2" />
                  Confirmar {tipo === "renovacion" ? "renovación" : "refinanciación"}
                </>
              )}
            </Button>
          </form>
        </>
      )}
    </div>
  );
}

function Campo({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs uppercase tracking-wider text-muted-foreground">{label}</Label>
      {children}
      {error && <p className="text-xs text-[var(--danger)]">{error}</p>}
    </div>
  );
}

function PrevRow({ label, valor, fuerte }: { label: string; valor: string; fuerte?: boolean }) {
  return (
    <div>
      <div className="text-[10px] uppercase opacity-75">{label}</div>
      <div className={fuerte ? "font-semibold" : ""}>{valor}</div>
    </div>
  );
}
