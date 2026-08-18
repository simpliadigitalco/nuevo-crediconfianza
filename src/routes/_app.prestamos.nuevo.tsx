import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMemo, useState, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { calcularCredito, creditoSchema, hoyISO, LABEL_FRECUENCIA, type CreditoForm, type Frecuencia } from "@/lib/creditos";
import { fmtMoneda } from "@/lib/format";
import { enqueue } from "@/lib/sync-queue";
import { crearCredito } from "@/lib/creditos.functions";
import { getInteresPolicy } from "@/lib/interes.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ArrowLeft, Calculator, FilePlus2, Loader2, Lock, Search } from "lucide-react";
import { toast } from "sonner";


export const Route = createFileRoute("/_app/prestamos/nuevo")({
  component: NuevoPrestamoPage,
  head: () => ({ meta: [{ title: "Nuevo préstamo — CrediConfianza" }] }),
});

function addDays(iso: string, n: number): string {
  if (!iso) return "";
  const d = new Date(iso + "T00:00:00");
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
}

function normalizar(str: string): string {
  return str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function NuevoPrestamoPage() {
  const { user, isAdmin } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [clienteId, setClienteId] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [fechaDesembolso, setFechaDesembolso] = useState<string>(hoyISO());
  const [form, setForm] = useState<CreditoForm>({
    monto_prestado: "" as unknown as number,
    interes_porcentaje: 20,
    seguro_valor: 0,
    frecuencia_pago: "diario",
    numero_cuotas: 20,
    fecha_inicio: addDays(hoyISO(), 1),
  });

  // Auto-calcular primer pago al cambiar desembolso o frecuencia
  useEffect(() => {
    if (!fechaDesembolso) return;
    const offset = form.frecuencia_pago === "diario" ? 1 : form.frecuencia_pago === "semanal" ? 7 : 15;
    setForm((f) => ({ ...f, fecha_inicio: addDays(fechaDesembolso, offset) }));
  }, [fechaDesembolso, form.frecuencia_pago]);

  const { data: clientes = [], isLoading: loadingClientes } = useQuery({
    queryKey: ["prestamo-clientes", user?.id, isAdmin],
    queryFn: async () => {
      let q = supabase
        .from("clientes")
        .select("id,codigo_cliente,nombre_completo,telefono,documento_identidad,barrio,permitir_quincenal,creditos(id,estado,deleted_at)")
        .eq("activo", true)
        .is("deleted_at", null);
      if (!isAdmin) q = q.eq("asesor_id", user!.id);
      const { data, error } = await q.order("nombre_completo");
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!user,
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

  // Política de interés administrada (cliente > asesor > global). Solo lectura.
  const fnPolicy = useServerFn(getInteresPolicy);
  const { data: policy } = useQuery({
    queryKey: ["interes-policy", clienteId],
    queryFn: () => fnPolicy({ data: { cliente_id: clienteId } }),
    enabled: !!clienteId,
  });


  const cliente = (clientes as any[]).find((c) => c.id === clienteId);
  const allowedFrequencies = ((policy?.allowed_frequencies as Frecuencia[] | undefined) ?? ["diario", "semanal"])
    .filter((f) => f !== "quincenal" || isAdmin);
  const plazos = policy?.plazos ?? { diario_min: 1, diario_max: 24, diario_default: 20, semanal_cuotas: 4, quincenal_cuotas: 2 };
  const defaultCuotas = (f: Frecuencia) => f === "diario" ? plazos.diario_default : f === "semanal" ? plazos.semanal_cuotas : plazos.quincenal_cuotas;
  const quincenalHab = allowedFrequencies.includes("quincenal") && !!policy?.quincenal_enabled;
  const filtrados = useMemo(() => {
    const term = normalizar(q.trim());
    return (clientes as any[])
      .filter((c) => !c.creditos?.some((cr: any) => cr.estado === "activo" && !cr.deleted_at))
      .filter((c) => {
        if (!term) return true;
        return [c.nombre_completo, c.telefono, c.documento_identidad, c.codigo_cliente]
          .some((v) => normalizar(String(v ?? "")).includes(term));
      })
      .slice(0, 8);
  }, [clientes, q]);

  const set = <K extends keyof CreditoForm>(k: K, v: CreditoForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  const setFrecuencia = (f: Frecuencia) => {
    if (!allowedFrequencies.includes(f)) return;
    setForm((prev) => ({ ...prev, frecuencia_pago: f, numero_cuotas: defaultCuotas(f) }));
  };
  // El interés del preview SIEMPRE viene de la política administrada (jamás del input).
  const interesAplicado = policy?.interes_default ?? Number(cfg?.interes_default ?? 20);
  const parsed = creditoSchema.safeParse({ ...form, interes_porcentaje: interesAplicado });
  const preview = parsed.success ? calcularCredito(parsed.data) : null;


  const fnCrear = useServerFn(crearCredito);
  const crear = useMutation({
    mutationFn: async () => {
      if (!user) throw new Error("Sesión expirada");
      if (!cliente) throw new Error("Selecciona un cliente");
      const res = creditoSchema.safeParse(form);
      if (!res.success) {
        const errs: Record<string, string> = {};
        res.error.issues.forEach((i) => (errs[i.path[0] as string] = i.message));
        setErrors(errs);
        throw new Error("Revisa los campos marcados");
      }
      setErrors({});
      // Backend decide el interés desde la política administrada — el frontend NO impone tasa.
      const payload = {
        cliente_id: cliente.id,
        monto_prestado: Number(res.data.monto_prestado),
        interes_porcentaje: 0, // ignorado por el servidor; conservado por el schema
        seguro_valor: Number(res.data.seguro_valor ?? 0),
        frecuencia_pago: res.data.frecuencia_pago,
        numero_cuotas: Number(res.data.numero_cuotas),
        fecha_inicio: res.data.fecha_inicio,
      };
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        await enqueue({ kind: "credito_srv", payload });
        return { offline: true };
      }
      await fnCrear({ data: payload });
      return { offline: false };
    },

    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["clientes"] });
      qc.invalidateQueries({ queryKey: ["cliente", clienteId] });
      qc.invalidateQueries({ queryKey: ["perfil-credit", clienteId] });
      qc.invalidateQueries({ queryKey: ["historial", clienteId] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success(r.offline ? "Préstamo guardado offline" : "Préstamo creado correctamente");
      if (clienteId) nav({ to: "/clientes/$id", params: { id: clienteId } });
      else nav({ to: "/clientes" });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="space-y-5 pb-6">
      <div className="flex items-center gap-2"><Link to="/dashboard" className="p-2 -ml-2 rounded-lg hover:bg-muted"><ArrowLeft className="size-5" /></Link><div><h1 className="font-display text-2xl text-[var(--deep)] leading-tight">Nuevo Préstamo</h1><p className="text-xs text-muted-foreground">Selecciona cliente y configura el crédito</p></div></div>
      <section className="rounded-2xl bg-card border border-border p-4 space-y-3">
        <Campo label="Seleccionar cliente"><div className="relative"><Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nombre, teléfono, documento o código" className="h-12 pl-9" /></div></Campo>
        <div className="space-y-2">{loadingClientes ? <div className="text-sm text-muted-foreground">Cargando clientes…</div> : filtrados.map((c: any) => <button type="button" key={c.id} onClick={() => setClienteId(c.id)} className={`w-full text-left rounded-xl border p-3 transition ${clienteId === c.id ? "border-[var(--jungle)] bg-[var(--jungle)]/10" : "border-border bg-background hover:bg-muted"}`}><div className="font-semibold text-[var(--deep)]">{c.nombre_completo}</div><div className="text-xs text-muted-foreground">#{c.codigo_cliente} · {c.telefono || "sin teléfono"} · {c.documento_identidad || "sin documento"}</div></button>)}</div>
        {!loadingClientes && filtrados.length === 0 && <Link to="/clientes/nuevo" className="inline-flex h-11 items-center justify-center rounded-xl bg-[var(--jungle)] px-4 text-sm font-semibold text-white">+ Nuevo Cliente</Link>}
      </section>
      <form onSubmit={(e) => { e.preventDefault(); crear.mutate(); }} className="space-y-4">
        <section className="rounded-2xl bg-card border border-border p-4 space-y-4">
          <Campo label="Valor préstamo *" error={errors.monto_prestado}><Input inputMode="decimal" value={String(form.monto_prestado ?? "")} onChange={(e) => set("monto_prestado", e.target.value as unknown as number)} placeholder="500.00" className="h-12 text-lg font-semibold" /></Campo>
          <div className="grid grid-cols-2 gap-3">
            <Campo label="Interés aplicado">
              <div className="h-12 rounded-xl border border-border bg-muted/50 px-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Lock className="size-4 text-muted-foreground" />
                  <span className="font-display text-lg font-bold text-[var(--deep)]">{interesAplicado}%</span>
                </div>
                <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  {policy?.fuente === "cliente"
                    ? "Configurado para este cliente"
                    : policy?.fuente === "asesor"
                      ? "Por administrador (asesor)"
                      : "Configuración global"}
                </span>
              </div>
              <p className="text-[10px] text-muted-foreground mt-1">Administrado por CrediConfianza — no editable.</p>
            </Campo>
            <Campo label="Seguro" error={errors.seguro_valor}><Input inputMode="decimal" value={String(form.seguro_valor ?? "")} onChange={(e) => set("seguro_valor", e.target.value as unknown as number)} className="h-12" /></Campo>
          </div>

          <Campo label="Frecuencia">
            <div className={`grid gap-2 ${allowedFrequencies.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
              {allowedFrequencies.map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFrecuencia(f)}
                  className={btn(form.frecuencia_pago === f)}
                >
                  {LABEL_FRECUENCIA[f]}
                </button>
              ))}
            </div>
            {!quincenalHab && (
              <p className="text-[10px] text-muted-foreground mt-1">Quincenal deshabilitado por administrador.</p>
            )}
          </Campo>
          <Campo label="Plazo (cuotas)">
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
        </section>
        <div className="rounded-2xl bg-gradient-to-br from-[var(--jungle)] to-[var(--deep)] text-white p-5"><div className="flex items-center gap-2 mb-3 opacity-90"><Calculator className="size-4" /><span className="text-xs uppercase tracking-wider font-semibold">Vista previa</span></div>{preview ? <><div className="text-[11px] uppercase opacity-80">Total a cobrar</div><div className="font-display text-4xl font-bold">{fmtMoneda(preview.total_a_cobrar)}</div><div className="mt-3 grid grid-cols-2 gap-2 text-sm"><Prev label="Cuota" value={fmtMoneda(preview.valor_cuota)} /><Prev label="Frecuencia" value={LABEL_FRECUENCIA[preview.frecuencia_pago]} /><Prev label="Plazo" value={preview.frecuencia_pago === "semanal" ? "4 semanas" : preview.frecuencia_pago === "quincenal" ? "2 cuotas" : `${preview.numero_cuotas} días`} /><Prev label="Termina" value={preview.fecha_fin_estimada.split("-").reverse().join("/")} /></div></> : <p className="text-sm opacity-80">Completa el préstamo para ver el cálculo</p>}</div>
        <Button type="submit" disabled={crear.isPending || !preview || !clienteId} className="w-full h-14 text-base font-semibold bg-[var(--gold)] text-[var(--deep)] hover:bg-[var(--gold)]/90">{crear.isPending ? <Loader2 className="size-5 animate-spin" /> : <><FilePlus2 className="size-5 mr-2" /> Crear préstamo</>}</Button>
      </form>
    </div>
  );
}

function btn(active: boolean) { return `h-12 rounded-xl border text-sm font-semibold transition ${active ? "bg-[var(--jungle)] text-white border-[var(--jungle)]" : "bg-card border-border text-[var(--deep)] hover:bg-muted"}`; }
function Campo({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) { return <div className="space-y-1.5"><Label className="text-xs uppercase tracking-wider text-muted-foreground">{label}</Label>{children}{error && <p className="text-xs text-[var(--danger)]">{error}</p>}</div>; }
function Prev({ label, value }: { label: string; value: string }) { return <div><div className="text-[10px] uppercase opacity-75">{label}</div><div className="font-semibold">{value}</div></div>; }