import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useAuth } from "@/lib/auth-context";
import { getAsesorPanel } from "@/lib/admin-panel.functions";
import { saveAdvisorFinancialConfig } from "@/lib/admin-users.functions";
import { fmtMoneda } from "@/lib/format";
import { ExportExcelButton } from "@/components/ExportExcelButton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "sonner";

import {
  ArrowLeft, Loader2, ShieldCheck, Banknote, Users, AlertTriangle,
  TrendingUp, Receipt, Wallet, CalendarDays, Phone, MapPin,
  ChevronRight, RefreshCw, CircleCheck, CircleAlert, Settings, Save,
} from "lucide-react";

export const Route = createFileRoute("/_app/admin/asesores/$asesorId")({
  component: AdminAsesorPanel,
  head: () => ({ meta: [{ title: "Panel asesor — CrediConfianza" }] }),
});

type Filtro = "todos" | "por_cobrar" | "al_dia" | "atrasado" | "sin_credito";
type Frecuencia = "diario" | "semanal" | "quincenal";
type FinancialForm = {
  interes_default: string;
  interes_minimo: string;
  interes_maximo: string;
  allowed_frequencies: Frecuencia[];
  allowed_terms: { diario: number[]; semanal: number[]; quincenal: number[] };
  quincenal_enabled: boolean;
};

function AdminAsesorPanel() {
  const { asesorId } = Route.useParams();
  const { isAdmin, loading } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const fn = useServerFn(getAsesorPanel);
  const saveFinancialFn = useServerFn(saveAdvisorFinancialConfig);
  const [financial, setFinancial] = useState<FinancialForm | null>(null);

  useEffect(() => {
    if (!loading && !isAdmin) nav({ to: "/dashboard" });
  }, [isAdmin, loading, nav]);

  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: ["admin-asesor-panel", asesorId],
    queryFn: () => fn({ data: { asesor_id: asesorId } }),
    enabled: !!isAdmin,
    refetchOnWindowFocus: true,
    staleTime: 15_000,
  });

  const [filtro, setFiltro] = useState<Filtro>("todos");

  useEffect(() => {
    if (!data?.financiera) return;
    setFinancial({
      interes_default: String(data.financiera.interes_default ?? 20),
      interes_minimo: String(data.financiera.interes_minimo ?? data.financiera.interes_default ?? 20),
      interes_maximo: String(data.financiera.interes_maximo ?? data.financiera.interes_default ?? 20),
      allowed_frequencies: (data.financiera.allowed_frequencies ?? ["diario", "semanal"]) as Frecuencia[],
      allowed_terms: data.financiera.allowed_terms ?? { diario: [20, 24], semanal: [4], quincenal: [2] },
      quincenal_enabled: !!data.financiera.quincenal_enabled,
    });
  }, [data?.financiera]);

  const saveFinancial = useMutation({
    mutationFn: async () => {
      if (!financial) throw new Error("Configuración incompleta");
      const val = Number(financial.interes_default);
      const payload = {
        asesor_id: asesorId,
        interes_default: val,
        interes_minimo: val,
        interes_maximo: val,
        allowed_frequencies: financial.allowed_frequencies,
        allowed_terms: financial.allowed_terms,
        quincenal_enabled: financial.quincenal_enabled,
      };
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        const { enqueue } = await import("@/lib/sync-queue");
        await enqueue({ kind: "advisor_financial", payload });
        return { offline: true };
      }
      await saveFinancialFn({ data: payload });
      return { offline: false };
    },
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["admin-asesor-panel", asesorId] });
      qc.invalidateQueries({ queryKey: ["admin-asesores"] });
      toast.success(r.offline ? "Configuración guardada offline. Se sincronizará al volver internet." : "Configuración financiera guardada");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const counts = useMemo(() => {
    const c = data?.clientes ?? [];
    return {
      todos: c.length,
      por_cobrar: c.filter((x) => x.estado === "por_cobrar" || x.estado === "atrasado").length,
      al_dia: c.filter((x) => x.estado === "al_dia").length,
      atrasado: c.filter((x) => x.estado === "atrasado").length,
      sin_credito: c.filter((x) => x.estado === "sin_credito").length,
    };
  }, [data]);

  const filtrados = useMemo(() => {
    const c = data?.clientes ?? [];
    if (filtro === "todos") return c;
    if (filtro === "por_cobrar")
      return c.filter((x) => x.estado === "por_cobrar" || x.estado === "atrasado");
    return c.filter((x) => x.estado === filtro);
  }, [data, filtro]);

  if (loading || !isAdmin || isLoading || !data) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="size-6 animate-spin text-[var(--jungle)]" />
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-6">
      {/* Header */}
      <div className="flex items-center gap-2">
        <Link to="/admin/asesores" className="p-2 -ml-2 rounded-lg hover:bg-muted">
          <ArrowLeft className="size-5" />
        </Link>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-[var(--gold)]" />
            <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
              Modo supervisión
            </span>
          </div>
          <h1 className="font-display text-2xl text-[var(--deep)] leading-tight truncate">
            {data.asesor.nombre}
          </h1>
          <p className="text-xs text-muted-foreground truncate">
            {data.asesor.email}
            {!data.asesor.activo && <span className="ml-2 text-[var(--danger)]">· Inactivo</span>}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <ExportExcelButton tipo="clientes" filtros={{ asesor_id: asesorId }} label="Clientes" />
          <ExportExcelButton tipo="cartera" filtros={{ asesor_id: asesorId }} label="Cartera" />
          <button
            onClick={() => refetch()}
            className="p-2 rounded-lg hover:bg-muted"
            aria-label="Recargar"
          >
            <RefreshCw className={`size-4 ${isFetching ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>


      {/* Sync */}
      <div className="rounded-xl border border-border bg-muted/30 px-3 py-2 flex items-center justify-between text-xs">
        <div className="flex items-center gap-2">
          {data.sync.pendientes > 0 ? (
            <>
              <CircleAlert className="size-4 text-[var(--amber)]" />
              <span>{data.sync.pendientes} pago(s) pendiente(s) de sincronizar</span>
            </>
          ) : (
            <>
              <CircleCheck className="size-4 text-[var(--jungle)]" />
              <span>Datos sincronizados</span>
            </>
          )}
        </div>
        <Link
          to="/admin/asesores/$asesorId/cierre"
          params={{ asesorId }}
          className="text-[var(--jungle)] font-semibold"
        >
          Cierre del día →
        </Link>
      </div>

      {/* Configuración financiera */}
      {financial && (
        <section className="rounded-2xl bg-card border border-border p-4 space-y-4">
          <div className="flex items-start gap-2">
            <Settings className="size-4 text-[var(--gold)] mt-0.5" />
            <div className="min-w-0">
              <h2 className="font-display text-lg text-[var(--deep)] leading-tight">
                Configuración financiera del asesor
              </h2>
              <p className="text-[11px] text-muted-foreground">
                Aplica a toda la cartera de {data.asesor.nombre}. Solo admin puede modificarla.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2">
            <Campo label="Interés de cartera (%)">
              <PercentInput
                value={financial.interes_default}
                onChange={(v) => setFinancial((f) => (f ? { ...f, interes_default: v } : f))}
              />
            </Campo>
          </div>

          <ConfigGroup title="Frecuencias permitidas">
            <CheckRow label="Diario" checked={financial.allowed_frequencies.includes("diario")} onChange={(v) => toggleFrequency(setFinancial, "diario", v)} />
            <CheckRow label="Semanal" checked={financial.allowed_frequencies.includes("semanal")} onChange={(v) => toggleFrequency(setFinancial, "semanal", v)} />
            <CheckRow label="Quincenal" checked={financial.allowed_frequencies.includes("quincenal")} onChange={(v) => toggleFrequency(setFinancial, "quincenal", v)} />
          </ConfigGroup>

          <div className="rounded-xl border border-border bg-muted/40 p-3 text-[11px] text-muted-foreground leading-relaxed">
            <span className="font-semibold text-[var(--deep)]">Plazos:</span> el plazo diario sigue el rango autorizado en la{" "}
            <Link to="/admin/config" className="underline text-[var(--jungle)]">configuración global</Link>{" "}
            (mínimo–máximo de cuotas). El semanal y el quincenal usan los valores fijos definidos allí. Aquí solo
            controlas qué <span className="font-semibold">frecuencias</span> puede ofrecer este asesor.
          </div>

          <Button
            type="button"
            onClick={() => saveFinancial.mutate()}
            disabled={saveFinancial.isPending}
            className="w-full h-12 bg-[var(--gold)] text-[var(--deep)] hover:bg-[var(--gold)]/90 font-semibold"
          >
            {saveFinancial.isPending ? <Loader2 className="size-4 animate-spin" /> : <><Save className="size-4 mr-2" /> Guardar configuración</>}
          </Button>
        </section>
      )}

      {/* Hoy */}
      <section className="space-y-2">
        <h2 className="font-display text-sm uppercase tracking-wider text-muted-foreground">
          Hoy
        </h2>
        <div className="grid grid-cols-2 gap-2">
          <Kpi label="Cobrado hoy" valor={fmtMoneda(data.hoy.cobrado)} icon={Wallet} />
          <Kpi label="Gastos hoy" valor={fmtMoneda(data.hoy.gastos)} icon={Receipt} tone={data.hoy.gastos > 0 ? "warn" : undefined} />
          <Kpi label="Prestado hoy" valor={fmtMoneda(data.hoy.prestado_hoy ?? 0)} icon={Banknote} />
          <Kpi label="Nuevos clientes" valor={String(data.hoy.nuevos_clientes)} icon={Users} />
          <Kpi label="Refinanciaciones" valor={String(data.hoy.refinanciaciones)} icon={RefreshCw} />
          <Kpi
            label="Caja neta del día"
            valor={fmtMoneda(data.hoy.cobrado - data.hoy.gastos - (data.hoy.prestado_hoy ?? 0))}
            icon={TrendingUp}
            tone={(data.hoy.cobrado - data.hoy.gastos - (data.hoy.prestado_hoy ?? 0)) < 0 ? "warn" : undefined}
          />
        </div>
      </section>

      {/* Totales */}
      <section className="space-y-2">
        <h2 className="font-display text-sm uppercase tracking-wider text-muted-foreground">
          Totales
        </h2>
        <div className="grid grid-cols-2 gap-2">
          <Kpi label="Cartera (saldo restante)" valor={fmtMoneda(data.totales.cartera)} icon={TrendingUp} />
          <Kpi label="Esperado a recuperar" valor={fmtMoneda(data.totales.esperado_recuperar ?? 0)} icon={TrendingUp} />
          <Kpi label="Total prestado" valor={fmtMoneda(data.totales.total_prestado)} icon={Banknote} />
          <Kpi label="Total recogido" valor={fmtMoneda(data.totales.total_recogido)} icon={Wallet} />
          <Kpi label="Clientes activos" valor={String(data.totales.clientes_activos)} icon={Users} />
          <Kpi label="Créditos activos" valor={String(data.totales.creditos_activos)} icon={Banknote} />
          <Kpi
            label="Mora"
            valor={`${data.totales.mora_creditos} · ${fmtMoneda(data.totales.mora_monto)}`}
            icon={AlertTriangle}
            tone={data.totales.mora_creditos > 0 ? "warn" : undefined}
          />
        </div>
      </section>

      {/* Lista clientes */}
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg text-[var(--deep)]">Clientes</h2>
          <span className="text-xs text-muted-foreground">{filtrados.length} resultados</span>
        </div>

        {/* Tabs */}
        <div className="-mx-1 px-1 overflow-x-auto sticky top-0 bg-background z-10 py-1">
          <div className="flex gap-1.5 min-w-max">
            <Tab active={filtro === "todos"} onClick={() => setFiltro("todos")} label="Todos" count={counts.todos} />
            <Tab active={filtro === "por_cobrar"} onClick={() => setFiltro("por_cobrar")} label="Por cobrar" count={counts.por_cobrar} highlight />
            <Tab active={filtro === "al_dia"} onClick={() => setFiltro("al_dia")} label="Al día" count={counts.al_dia} />
            <Tab active={filtro === "atrasado"} onClick={() => setFiltro("atrasado")} label="Atrasados" count={counts.atrasado} />
            <Tab active={filtro === "sin_credito"} onClick={() => setFiltro("sin_credito")} label="Sin crédito" count={counts.sin_credito} />
          </div>
        </div>

        {filtrados.length === 0 ? (
          <div className="rounded-2xl bg-card border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
            Sin clientes en esta categoría
          </div>
        ) : (
          <ul className="space-y-2">
            {filtrados.map((c) => (
              <li key={c.id}>
                <Link
                  to="/clientes/$id"
                  params={{ id: c.id }}
                  className="block rounded-2xl bg-card border border-border p-3 hover:bg-muted/40 transition"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-[var(--deep)] truncate">{c.nombre}</div>
                      <div className="text-[11px] text-muted-foreground truncate flex items-center gap-2">
                        <span>#{c.codigo}</span>
                        {c.telefono && (
                          <>
                            <Phone className="size-3" /> {c.telefono}
                          </>
                        )}
                        {c.barrio && (
                          <>
                            <MapPin className="size-3" /> {c.barrio}
                          </>
                        )}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <EstadoBadge estado={c.estado} />
                      {c.monto_a_cobrar_hoy > 0 && (
                        <div className="font-display text-base font-bold text-[var(--jungle)] tabular-nums mt-1">
                          {fmtMoneda(c.monto_a_cobrar_hoy)}
                        </div>
                      )}
                    </div>
                    <ChevronRight className="size-4 text-muted-foreground mt-1 shrink-0" />
                  </div>
                  {(c.estado === "por_cobrar" || c.estado === "atrasado") && (
                    <div className="mt-2 pt-2 border-t border-border/60 grid grid-cols-3 gap-2 text-[11px] text-muted-foreground">
                      <div>
                        Saldo
                        <div className="font-semibold text-foreground tabular-nums">{fmtMoneda(c.saldo_pendiente)}</div>
                      </div>
                      <div>
                        Cuota
                        <div className="font-semibold text-foreground tabular-nums">{fmtMoneda(c.valor_cuota)}</div>
                      </div>
                      <div>
                        Atraso
                        <div
                          className={`font-semibold tabular-nums ${
                            c.atraso_periodos > 0 ? "text-[var(--danger)]" : ""
                          }`}
                        >
                          {c.atraso_periodos} per.
                        </div>
                      </div>
                    </div>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Link
        to="/admin/asesores/$asesorId/cierre"
        params={{ asesorId }}
        className="flex items-center justify-center gap-2 w-full h-12 rounded-xl bg-[var(--gold)] text-[var(--deep)] font-semibold"
      >
        <CalendarDays className="size-5" /> Cierre de caja diario
      </Link>
    </div>
  );
}

function Mini({ label, valor }: { label: string; valor: string }) {
  return (
    <div>
      <div className="text-[10px] uppercase opacity-70">{label}</div>
      <div className="font-semibold tabular-nums">{valor}</div>
    </div>
  );
}

function Campo({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

function PercentInput({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="relative">
      <Input
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-11 pr-8 font-semibold"
      />
      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">%</span>
    </div>
  );
}

function ConfigGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-border/70 bg-muted/25 p-3 space-y-2">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">{title}</div>
      <div className="space-y-2">{children}</div>
    </div>
  );
}

function CheckRow({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex items-center gap-2 text-sm text-[var(--deep)]">
      <Checkbox checked={checked} onCheckedChange={(v) => onChange(Boolean(v))} />
      <span>{label}</span>
    </label>
  );
}

function toggleFrequency(
  setFinancial: React.Dispatch<React.SetStateAction<FinancialForm | null>>,
  freq: Frecuencia,
  checked: boolean,
) {
  setFinancial((f) => {
    if (!f) return f;
    const set = new Set(f.allowed_frequencies);
    if (checked) set.add(freq);
    else set.delete(freq);
    const next = Array.from(set) as Frecuencia[];

    const nextTerms = { ...f.allowed_terms };
    if (!checked) {
      nextTerms[freq] = [];
    } else {
      if (nextTerms[freq].length === 0) {
        nextTerms[freq] = freq === "diario" ? [20, 24] : freq === "semanal" ? [4] : [2];
      }
    }

    return {
      ...f,
      allowed_frequencies: next,
      allowed_terms: nextTerms,
      quincenal_enabled: next.includes("quincenal"),
    };
  });
}

function toggleTerm(
  setFinancial: React.Dispatch<React.SetStateAction<FinancialForm | null>>,
  freq: Frecuencia,
  term: number,
  checked: boolean,
) {
  setFinancial((f) => {
    if (!f) return f;
    const set = new Set<number>(f.allowed_terms[freq]);
    if (checked) set.add(term);
    else set.delete(term);
    return {
      ...f,
      allowed_terms: { ...f.allowed_terms, [freq]: Array.from(set).sort((a: number, b: number) => a - b) },
    };
  });
}

function Kpi({
  label,
  valor,
  icon: Icon,
  tone,
}: {
  label: string;
  valor: string;
  icon: any;
  tone?: "warn";
}) {
  return (
    <div className="rounded-xl bg-card p-3 border border-border/60">
      <div className="flex items-center justify-between">
        <span className="text-[10px] text-muted-foreground uppercase tracking-wider">{label}</span>
        <Icon className={`size-3.5 ${tone === "warn" ? "text-[var(--danger)]" : "text-muted-foreground"}`} />
      </div>
      <div
        className={`mt-1 font-display text-lg font-bold tabular-nums truncate ${
          tone === "warn" ? "text-[var(--danger)]" : "text-[var(--deep)]"
        }`}
      >
        {valor}
      </div>
    </div>
  );
}

function Tab({
  active,
  onClick,
  label,
  count,
  highlight,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  count: number;
  highlight?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={`px-3 h-9 rounded-full text-xs font-semibold border whitespace-nowrap transition ${
        active
          ? "bg-[var(--jungle)] text-white border-[var(--jungle)]"
          : highlight && count > 0
            ? "bg-[var(--amber)]/15 text-[var(--deep)] border-[var(--amber)]/40"
            : "bg-card text-[var(--deep)] border-border"
      }`}
    >
      {label} · {count}
    </button>
  );
}

function EstadoBadge({ estado }: { estado: Filtro }) {
  const map: Record<string, { txt: string; cls: string }> = {
    por_cobrar: { txt: "Por cobrar", cls: "bg-[var(--amber)]/15 text-[var(--amber)]" },
    al_dia: { txt: "Al día", cls: "bg-[var(--jungle)]/15 text-[var(--jungle)]" },
    atrasado: { txt: "Atrasado", cls: "bg-[var(--danger)]/15 text-[var(--danger)]" },
    sin_credito: { txt: "Sin crédito", cls: "bg-muted text-muted-foreground" },
    todos: { txt: "", cls: "" },
  };
  const m = map[estado];
  if (!m.txt) return null;
  return (
    <span className={`inline-block text-[10px] px-2 py-0.5 rounded-full font-semibold ${m.cls}`}>
      {m.txt}
    </span>
  );
}
