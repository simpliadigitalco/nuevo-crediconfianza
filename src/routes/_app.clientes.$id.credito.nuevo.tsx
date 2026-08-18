import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
import { crearCredito } from "@/lib/creditos.functions";
import { getInteresPolicy } from "@/lib/interes.functions";
import { useServerFn } from "@tanstack/react-start";
import { fmtMoneda } from "@/lib/format";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Loader2, FilePlus2, Calculator, Lock } from "lucide-react";
import { toast } from "sonner";
import { enqueue } from "@/lib/sync-queue";

export const Route = createFileRoute("/_app/clientes/$id/credito/nuevo")({
  component: NuevoCreditoPage,
  head: () => ({ meta: [{ title: "Nuevo crédito — CrediConfianza" }] }),
});

function addDays(iso: string, n: number): string {
  if (!iso) return "";
  const d = new Date(iso + "T00:00:00");
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
}

function NuevoCreditoPage() {
  const { id } = Route.useParams();
  const { user, isAdmin } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();

  const { data: cliente } = useQuery({
    queryKey: ["cliente-credito", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("clientes")
        .select("id, nombre_completo, codigo_cliente, permitir_quincenal")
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

  const policyFn = useServerFn(getInteresPolicy);
  const { data: policy } = useQuery({
    queryKey: ["interes-policy", id],
    queryFn: () => policyFn({ data: { cliente_id: id } }),
  });



  const [creditoActivoCount, setCreditoActivoCount] = useState<number | null>(null);
  useQuery({
    queryKey: ["credito-activo-check", id],
    queryFn: async () => {
      const { count, error } = await supabase
        .from("creditos")
        .select("id", { count: "exact", head: true })
        .eq("cliente_id", id)
        .eq("estado", "activo")
        .is("deleted_at", null);
      if (error) throw error;
      setCreditoActivoCount(count ?? 0);
      return count ?? 0;
    },
  });

  const [fechaDesembolso, setFechaDesembolso] = useState<string>(hoyISO());
  const [form, setForm] = useState<CreditoForm>({
    monto_prestado: "" as unknown as number,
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

  // Ajustar defaults según configuración global
  useEffect(() => {
    if (!cfg) return;
    setForm((f) => ({
      ...f,
      numero_cuotas: f.numero_cuotas || Number(cfg.plazo_diario_default ?? 20),
    }));
  }, [cfg]);

  // Forzar interés según política del admin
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


  const set = <K extends keyof CreditoForm>(k: K, v: CreditoForm[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  // Al cambiar frecuencia, ajustar nº de cuotas al default lógico
  const setFrecuencia = (f: Frecuencia) => {
    if (!allowedFrequencies.includes(f)) return;
    setForm((prev) => ({ ...prev, frecuencia_pago: f, numero_cuotas: defaultCuotas(f) }));
  };

  // Vista previa (preview) — siempre se intenta calcular
  const preview = useMemo(() => {
    const parsed = creditoSchema.safeParse(form);
    if (!parsed.success) return null;
    try {
      return calcularCredito(parsed.data);
    } catch {
      return null;
    }
  }, [form]);

  const mut = useMutation({
    mutationFn: async () => {
      if (!user) throw new Error("Sesión expirada");
      if (!cliente) throw new Error("Cliente no encontrado");
      if (creditoActivoCount && creditoActivoCount > 0) {
        throw new Error("El cliente ya tiene un crédito activo");
      }
      const parsed = creditoSchema.safeParse(form);
      if (!parsed.success) {
        const errs: Record<string, string> = {};
        parsed.error.issues.forEach((i) => (errs[i.path[0] as string] = i.message));
        setErrors(errs);
        throw new Error("Revisa los campos marcados");
      }
      setErrors({});

      const input = {
        cliente_id: id,
        monto_prestado: Number(parsed.data.monto_prestado),
        interes_porcentaje: Number(parsed.data.interes_porcentaje),
        seguro_valor: Number(parsed.data.seguro_valor ?? 0),
        frecuencia_pago: parsed.data.frecuencia_pago,
        numero_cuotas: Number(parsed.data.numero_cuotas),
        fecha_inicio: parsed.data.fecha_inicio,
      };

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        // Offline: encolar input crudo; el servidor recalculará al sincronizar
        await enqueue({ kind: "credito_srv", payload: input });
        return { offline: true };
      }

      // Online: cálculo y persistencia en el servidor (autoritativo)
      await crearCredito({ data: input });
      return { offline: false };
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["cliente", id] });
      qc.invalidateQueries({ queryKey: ["perfil-credit", id] });
      qc.invalidateQueries({ queryKey: ["historial", id] });
      qc.invalidateQueries({ queryKey: ["clientes"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success("Préstamo creado correctamente");
      nav({ to: "/clientes/$id", params: { id } });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const allowedFrequencies = ((policy?.allowed_frequencies as Frecuencia[] | undefined) ?? ["diario", "semanal"])
    .filter((f) => f !== "quincenal" || isAdmin);
  const plazos = policy?.plazos ?? { diario_min: 1, diario_max: 24, diario_default: 20, semanal_cuotas: 4, quincenal_cuotas: 2 };
  const defaultCuotas = (f: Frecuencia) => f === "diario" ? plazos.diario_default : f === "semanal" ? plazos.semanal_cuotas : plazos.quincenal_cuotas;
  const quincenalHab = allowedFrequencies.includes("quincenal") && !!policy?.quincenal_enabled;

  return (
    <div className="space-y-5 pb-6">
      <div className="flex items-center gap-2">
        <Link to="/clientes/$id" params={{ id }} className="p-2 -ml-2 rounded-lg hover:bg-muted">
          <ArrowLeft className="size-5" />
        </Link>
        <div className="min-w-0">
          <h1 className="font-display text-2xl text-[var(--deep)] leading-tight">Nuevo crédito</h1>
          {cliente && (
            <p className="text-xs text-muted-foreground truncate">
              {cliente.nombre_completo} · #{cliente.codigo_cliente}
            </p>
          )}
        </div>
      </div>

      {creditoActivoCount && creditoActivoCount > 0 ? (
        <div className="rounded-2xl bg-[var(--danger)]/10 border border-[var(--danger)]/30 p-4 text-sm text-[var(--danger)]">
          Este cliente ya tiene un crédito activo. Liquídalo o refinancíalo antes de crear uno nuevo.
        </div>
      ) : null}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          mut.mutate();
        }}
        className="space-y-4"
      >
        <div className="rounded-2xl bg-card border border-border p-4 space-y-4">
          <Campo label="Monto a prestar (S/) *" error={errors.monto_prestado}>
            <Input
              inputMode="decimal"
              value={String(form.monto_prestado ?? "")}
              onChange={(e) => set("monto_prestado", e.target.value as unknown as number)}
              placeholder="500.00"
              className="h-12 text-lg font-semibold"
              autoFocus
            />
          </Campo>

          {/* Interés — bloqueado, administrado por admin */}
          <div className="rounded-xl border border-border bg-muted/40 p-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
                Interés aplicado
              </div>
              <div className="font-display text-2xl text-[var(--deep)] leading-tight flex items-center gap-2">
                {policy ? `${policy.interes_default}%` : "—"}
                <Lock className="size-4 text-muted-foreground" />
              </div>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {policy?.fuente === "cliente" && "🔒 Configurado para este cliente"}
                {policy?.fuente === "asesor" && "🔒 Configurado por administrador (asesor)"}
                {policy?.fuente === "global" && "🔒 Configuración global"}
                {!policy && "Cargando política…"}
              </p>
              <p className="text-[10px] text-muted-foreground mt-1 italic">
                El porcentaje es administrado por CrediConfianza y no puede modificarse.
              </p>
            </div>
          </div>

          <Campo label="Seguro (S/)" error={errors.seguro_valor}>
            <Input
              inputMode="decimal"
              value={String(form.seguro_valor ?? "")}
              onChange={(e) => set("seguro_valor", e.target.value as unknown as number)}
              placeholder="0"
              className="h-12"
            />
          </Campo>



          <Campo label="Frecuencia de pago *">
            <div className="grid grid-cols-3 gap-2">
              {allowedFrequencies.map((f) => {
                const activo = form.frecuencia_pago === f;
                return (
                  <button
                    type="button"
                    key={f}
                    onClick={() => setFrecuencia(f)}
                    className={`h-12 rounded-xl border text-sm font-semibold transition ${
                      activo
                        ? "bg-[var(--jungle)] text-white border-[var(--jungle)]"
                        : "bg-card border-border text-[var(--deep)] hover:bg-muted"
                    }`}
                  >
                    {LABEL_FRECUENCIA[f]}
                  </button>
                );
              })}
            </div>
            {!quincenalHab && (
              <p className="text-[11px] text-muted-foreground mt-1">
                Quincenal deshabilitado por administrador
              </p>
            )}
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
                <p className="text-[11px] text-muted-foreground mt-1">
                  Rango autorizado: {plazos.diario_min}–{plazos.diario_max} días
                </p>
              </>
            )}
            {form.frecuencia_pago === "semanal" && <div className="h-12 rounded-xl border border-border bg-muted grid place-items-center text-sm font-semibold text-muted-foreground">{plazos.semanal_cuotas} semanas</div>}
            {form.frecuencia_pago === "quincenal" && <div className="h-12 rounded-xl border border-border bg-muted grid place-items-center text-sm font-semibold text-muted-foreground">{plazos.quincenal_cuotas} cuotas</div>}
          </Campo>

          <div className="grid grid-cols-2 gap-3">
            <Campo label="Fecha desembolso *">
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

        {/* Vista previa de cálculo */}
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
                <PrevRow label="Termina" valor={preview.fecha_fin_estimada.split("-").reverse().join("/")} />
              </div>
            </>
          ) : (
            <p className="text-sm opacity-80">Completa los datos para ver el cálculo</p>
          )}
        </div>

        <Button
          type="submit"
          disabled={mut.isPending || !preview || (creditoActivoCount ?? 0) > 0}
          className="w-full h-14 text-base font-semibold bg-[var(--gold)] text-[var(--deep)] hover:bg-[var(--gold)]/90"
        >
          {mut.isPending ? (
            <Loader2 className="size-5 animate-spin" />
          ) : (
            <>
              <FilePlus2 className="size-5 mr-2" />
              Crear préstamo
            </>
          )}
        </Button>
      </form>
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
