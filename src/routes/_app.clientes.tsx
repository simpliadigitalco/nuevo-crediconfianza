import { createFileRoute, Link, Outlet, useLocation } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { contarDiasHabiles, agregarDiasHabiles, obtenerAtrasoDetalle } from "@/lib/cobros";
import { fmtMoneda } from "@/lib/format";
import { Phone, MapPin, Users, Plus, Search, ChevronRight, FilePlus2, AlertCircle, CheckCircle2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { ExportExcelButton } from "@/components/ExportExcelButton";
import { PanelClientesNuevos, PanelClientesRenovados } from "@/components/ReportesClientes";


export const Route = createFileRoute("/_app/clientes")({
  component: ClientesPage,
  head: () => ({ meta: [{ title: "Clientes — CrediConfianza" }] }),
});

// "nuevos" y "renovados" no filtran la lista de cartera: abren reportes con su
// propio rango de fechas y filtro por asesor.
type Filtro =
  | "todos"
  | "por_cobrar"
  | "activos"
  | "atrasados"
  | "sin_credito"
  | "nuevos"
  | "renovados";

const FILTROS_REPORTE: Filtro[] = ["nuevos", "renovados"];

const DIAS_FRECUENCIA: Record<string, number> = { diario: 1, semanal: 7, quincenal: 15 };

function hoyISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function ClientesPage() {
  const { pathname } = useLocation();
  if (pathname !== "/clientes") return <Outlet />;
  return <ClientesIndex />;
}

interface CobroInfo {
  por_cobrar: boolean;
  atraso_periodos: number;
  cuota_hoy: number;
  pagado_hoy: number;
  monto_a_cobrar_hoy: number;
  dias_atraso: number;
  cuotasVencidasPasadas: number;
}

function ClientesIndex() {
  const { user, isAdmin } = useAuth();
  const [q, setQ] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [verTodos, setVerTodos] = useState(false);

  const { data: clientes = [], isLoading } = useQuery({
    queryKey: ["clientes", user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("clientes")
        .select(
          "id,codigo_cliente,nombre_completo,telefono,direccion,barrio,activo,asesor_id,profiles(nombre_completo)," +
            "creditos(id,monto_prestado,saldo_pendiente,estado,dias_atraso,valor_cuota,fecha_inicio,frecuencia_pago,numero_cuotas,cuotas_pagadas,cuotas_esperadas,deleted_at)"
        )
        .is("deleted_at", null)
        .order("nombre_completo");
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!user,
    refetchOnWindowFocus: true,
  });

  // Pagos del día (para descontar a quien ya pagó la cuota completa hoy)
  const hoy = hoyISO();
  const { data: pagosHoy = [] } = useQuery({
    queryKey: ["pagos-hoy", user?.id, hoy],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("pagos")
        .select("credito_id, monto_abono")
        .eq("fecha_pago", hoy)
        .eq("anulado", false);
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!user,
    refetchOnWindowFocus: true,
    staleTime: 15_000,
  });

  const pagadoHoyByCredito = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of pagosHoy as any[]) {
      m.set(p.credito_id, (m.get(p.credito_id) ?? 0) + Number(p.monto_abono ?? 0));
    }
    return m;
  }, [pagosHoy]);

  const calcCobro = (credito: any | undefined): CobroInfo => {
    if (!credito || credito.estado !== "activo") {
      return { por_cobrar: false, atraso_periodos: 0, cuota_hoy: 0, pagado_hoy: 0, monto_a_cobrar_hoy: 0, dias_atraso: 0, cuotasVencidasPasadas: 0 };
    }
    const { diasAtraso, cuotasVencidasPasadas, cuotasAtrasadas } = obtenerAtrasoDetalle(credito, hoy);

    const atraso_periodos = cuotasAtrasadas;
    const cuota = Number(credito.valor_cuota ?? 0);
    const saldo = Number(credito.saldo_pendiente);
    const pagado_hoy = pagadoHoyByCredito.get(credito.id) ?? 0;
    
    const todayIsSunday = new Date(hoy + "T00:00:00").getDay() === 0;

    const totalDebido = atraso_periodos * cuota;
    const cuota_hoy = !todayIsSunday && totalDebido > 0 ? cuota : 0;
    const monto_a_cobrar_hoy = todayIsSunday ? 0 : Math.min(saldo, Math.max(0, totalDebido - pagado_hoy));
    const por_cobrar = !todayIsSunday && monto_a_cobrar_hoy > 0.001;

    return { por_cobrar, atraso_periodos, cuota_hoy, pagado_hoy, monto_a_cobrar_hoy, dias_atraso: diasAtraso, cuotasVencidasPasadas };
  };

  const enriquecidos = useMemo(
    () =>
      (clientes as any[]).map((c) => {
        const credito = c.creditos?.find((x: any) => x.estado === "activo" && !x.deleted_at);
        return { ...c, _activo: credito, _cobro: calcCobro(credito) };
      }),
    [clientes, pagadoHoyByCredito],
  );

  const totalPorCobrar = useMemo(() => {
    const items = enriquecidos
      .filter((c) => !isAdmin || verTodos || c.asesor_id === user?.id)
      .filter((c) => c._cobro.por_cobrar);
    const monto = items.reduce((s, c) => s + c._cobro.monto_a_cobrar_hoy, 0);
    return { count: items.length, monto };
  }, [enriquecidos, isAdmin, verTodos, user]);

  const filtrados = useMemo(() => {
    const term = q.trim().toLowerCase();
    return enriquecidos.filter((c) => {
      if (isAdmin && !verTodos && c.asesor_id !== user?.id) return false;
      const credito = c._activo;
      const atrasadoEfectivo = c._cobro.cuotasVencidasPasadas > 0;
      if (filtro === "por_cobrar" && !c._cobro.por_cobrar) return false;
      if (filtro === "activos") {
        if (!credito) return false;
        const estaAlDia = !c._cobro.por_cobrar || c._cobro.pagado_hoy > 0;
        if (!estaAlDia) return false;
      }
      if (filtro === "atrasados" && (!credito || !atrasadoEfectivo)) return false;
      if (filtro === "sin_credito" && credito) return false;
      if (!term) return true;
      return (
        c.nombre_completo?.toLowerCase().includes(term) ||
        c.codigo_cliente?.toLowerCase().includes(term) ||
        c.telefono?.toLowerCase().includes(term) ||
        c.barrio?.toLowerCase().includes(term)
      );
    });
  }, [enriquecidos, q, filtro, isAdmin, verTodos, user]);

  // En modo reporte la cartera no se lista: cada panel trae su propio rango de
  // fechas, su filtro por asesor y sus propios totales.
  const esReporte = FILTROS_REPORTE.includes(filtro);

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="font-display text-2xl text-[var(--deep)]">Clientes</h1>
          <p className="text-sm text-muted-foreground">
            {isAdmin 
              ? (verTodos ? `${clientes.length} clientes en total` : `${clientes.filter((c: any) => c.asesor_id === user?.id).length} en tu cartera`)
              : `${clientes.length} en tu cartera`
            }
          </p>
        </div>
        <div className="flex flex-wrap gap-2 justify-end">
          <ExportExcelButton tipo="clientes" />
          <ExportExcelButton tipo="cartera" label="Cartera" />
          <Link to="/prestamos/nuevo" className="inline-flex items-center gap-1 h-10 px-3 rounded-xl bg-[var(--gold)] text-[var(--deep)] text-sm font-semibold shadow-sm">
            <FilePlus2 className="size-4" /> Préstamo
          </Link>
          <Link to="/clientes/nuevo" className="inline-flex items-center gap-1 h-10 px-3 rounded-xl bg-[var(--jungle)] text-white text-sm font-semibold shadow-sm">
            <Plus className="size-4" /> Nuevo Cliente
          </Link>
        </div>

      </div>

      {!esReporte && (
      <>
      {/* Métrica Por cobrar hoy */}
      <button
        type="button"
        onClick={() => setFiltro("por_cobrar")}
        className={`w-full rounded-2xl p-4 text-left transition shadow-sm ${
          totalPorCobrar.count > 0
            ? "bg-gradient-to-br from-[var(--gold)] to-[var(--gold)]/80 text-[var(--deep)]"
            : "bg-card border border-border text-muted-foreground"
        }`}
      >
        <div className="text-[11px] uppercase tracking-wider font-semibold opacity-80">Por cobrar hoy</div>
        <div className="flex items-baseline gap-3 mt-0.5">
          <div className="font-display text-3xl font-bold leading-none">{fmtMoneda(totalPorCobrar.monto)}</div>
          <div className="text-sm font-semibold">{totalPorCobrar.count} clientes</div>
        </div>
      </button>

      {isAdmin && (
        <div className="flex rounded-xl bg-muted p-1 gap-1 text-xs">
          <button
            type="button"
            onClick={() => setVerTodos(false)}
            className={`flex-1 py-2 text-center rounded-lg font-medium transition ${
              !verTodos
                ? "bg-card text-[var(--deep)] shadow-sm font-semibold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Mis clientes administrados
          </button>
          <button
            type="button"
            onClick={() => setVerTodos(true)}
            className={`flex-1 py-2 text-center rounded-lg font-medium transition ${
              verTodos
                ? "bg-card text-[var(--deep)] shadow-sm font-semibold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Todos los clientes (Empresa)
          </button>
        </div>
      )}

      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar por nombre, código, teléfono…"
          className="h-11 pl-9"
        />
      </div>
      </>
      )}

      <div className="sticky top-0 z-10 -mx-4 px-4 py-2 bg-background/95 backdrop-blur border-b border-border/50">
        <div className="flex gap-2 overflow-x-auto no-scrollbar">
          {([
            ["todos", "Todos"],
            ["por_cobrar", `Por cobrar${totalPorCobrar.count > 0 ? ` · ${totalPorCobrar.count}` : ""}`],
            ["activos", "Al día"],
            ["atrasados", "Atrasados"],
            ["sin_credito", "Sin crédito"],
            ["nuevos", "Nuevos"],
            ["renovados", "Renovados"],
          ] as [Filtro, string][]).map(([k, l]) => (
            <button
              key={k}
              onClick={() => setFiltro(k)}
              className={`shrink-0 px-3.5 h-9 rounded-full text-xs font-semibold border transition ${
                filtro === k
                  ? k === "por_cobrar"
                    ? "bg-[var(--gold)] text-[var(--deep)] border-[var(--gold)]"
                    : "bg-[var(--deep)] text-white border-[var(--deep)]"
                  : "bg-card text-muted-foreground border-border"
              }`}
            >
              {l}
            </button>
          ))}
        </div>
      </div>

      {filtro === "nuevos" && <PanelClientesNuevos />}
      {filtro === "renovados" && <PanelClientesRenovados />}

      {!esReporte && (
      <>
      {isLoading && <div className="text-sm text-muted-foreground">Cargando…</div>}

      {!isLoading && filtrados.length === 0 && (
        <div className="rounded-2xl bg-card p-8 text-center border border-dashed border-border">
          <Users className="size-10 mx-auto text-muted-foreground/50 mb-2" />
          <div className="font-semibold text-[var(--deep)]">
            {clientes.length === 0
              ? "Sin clientes todavía"
              : filtro === "por_cobrar"
              ? "Nada por cobrar hoy 🎉"
              : "Sin resultados"}
          </div>
          <p className="text-sm text-muted-foreground mt-1 mb-4">
            {clientes.length === 0
              ? "Registra tu primer cliente para empezar."
              : filtro === "por_cobrar"
              ? "Todos tus clientes están al día."
              : "Cambia los filtros o el término de búsqueda."}
          </p>
          {clientes.length === 0 && (
            <Link
              to="/clientes/nuevo"
              className="inline-flex items-center gap-1 h-11 px-4 rounded-xl bg-[var(--jungle)] text-white text-sm font-semibold"
            >
              <Plus className="size-4" /> Registrar cliente
            </Link>
          )}
        </div>
      )}

      <div className="space-y-3">
        {filtrados.map((c: any) => {
          const creditoActivo = c._activo;
          const cobro: CobroInfo = c._cobro;
          const atrasadoEfectivo = cobro.cuotasVencidasPasadas > 0;
          const estadoLabel = !creditoActivo
            ? "Sin crédito"
            : atrasadoEfectivo
            ? `Atrasado ${cobro.cuotasVencidasPasadas} cuota${cobro.cuotasVencidasPasadas > 1 ? "s" : ""} (${cobro.dias_atraso}d)`
            : cobro.cuota_hoy > 0
            ? "Pendiente hoy"
            : "Al día";
          const estadoTone = !creditoActivo
            ? "bg-muted text-muted-foreground"
            : atrasadoEfectivo
            ? "bg-[var(--danger)]/15 text-[var(--danger)]"
            : cobro.cuota_hoy > 0
            ? "bg-[var(--gold)]/20 text-[var(--deep)]"
            : "bg-[var(--success)]/15 text-[var(--success)]";
          const showCobro = filtro === "por_cobrar" && cobro.por_cobrar;

          return (
            <div key={c.id} className="rounded-2xl bg-card p-4 border border-border shadow-sm">
              <Link
                to="/clientes/$id"
                params={{ id: c.id }}
                className="flex items-start justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-[11px] text-muted-foreground font-mono flex flex-wrap items-center gap-1.5">
                    <span>#{c.codigo_cliente}</span>
                    {isAdmin && c.profiles?.nombre_completo && (
                      <span className="text-[9px] bg-muted/80 text-muted-foreground px-1.5 py-0.2 rounded font-medium truncate max-w-[150px]">
                        Asesor: {c.profiles.nombre_completo}
                      </span>
                    )}
                  </div>
                  <div className="font-semibold text-[var(--deep)] truncate">{c.nombre_completo}</div>
                  {c.barrio && <div className="text-xs text-muted-foreground">{c.barrio}</div>}
                </div>
                <div className="flex items-center gap-1">
                  <span className={`text-[11px] font-semibold rounded-full px-2 py-1 ${estadoTone}`}>{estadoLabel}</span>
                  <ChevronRight className="size-4 text-muted-foreground" />
                </div>
              </Link>

              {creditoActivo && (
                showCobro ? (
                  <div className="mt-3 rounded-xl bg-[var(--gold)]/10 border border-[var(--gold)]/30 p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-[11px] uppercase text-muted-foreground flex items-center gap-1">
                          <AlertCircle className="size-3" /> A cobrar hoy
                        </div>
                        <div className="font-display text-2xl text-[var(--deep)] font-bold">
                          {fmtMoneda(cobro.monto_a_cobrar_hoy)}
                        </div>
                      </div>
                      <div className="text-right text-xs space-y-0.5">
                        <div className="text-muted-foreground">Prestado: <span className="font-semibold text-[var(--deep)]">{fmtMoneda(creditoActivo.monto_prestado)}</span></div>
                        <div className="text-muted-foreground">Cuota: <span className="font-semibold">{fmtMoneda(creditoActivo.valor_cuota)}</span></div>
                        <div className="text-muted-foreground">Saldo: <span className="font-semibold">{fmtMoneda(creditoActivo.saldo_pendiente)}</span></div>
                      </div>
                    </div>
                    {cobro.pagado_hoy > 0 && (
                      <div className="text-[11px] text-muted-foreground mt-2">
                        Abonado hoy: {fmtMoneda(cobro.pagado_hoy)}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="mt-3 flex items-center justify-between text-sm">
                    <div>
                      <div className="text-[11px] text-muted-foreground">Saldo pendiente</div>
                      <div className="font-display text-xl text-[var(--deep)] font-bold">
                        {fmtMoneda(creditoActivo.saldo_pendiente)}
                      </div>
                    </div>
                    <div className="text-right flex items-center gap-4">
                      <div>
                        <div className="text-[11px] text-muted-foreground">Prestado</div>
                        <div className="font-semibold text-xs text-[var(--deep)]">{fmtMoneda(creditoActivo.monto_prestado)}</div>
                      </div>
                      <div>
                        <div className="text-[11px] text-muted-foreground">Cuota</div>
                        <div className="font-semibold text-xs">{fmtMoneda(creditoActivo.valor_cuota)}</div>
                      </div>
                    </div>
                  </div>
                )
              )}

              {cobro.pagado_hoy > 0 && (
                <div className="mt-3 text-xs font-semibold text-[var(--success)] bg-[var(--success)]/10 rounded-xl p-2.5 flex items-center gap-1.5 border border-[var(--success)]/20">
                  <CheckCircle2 className="size-3.5" />
                  <span>Abonado hoy: {fmtMoneda(cobro.pagado_hoy)}</span>
                </div>
              )}

              <div className="mt-3 flex gap-2">
                {creditoActivo ? (
                  <Link
                    to="/clientes/$id/cobrar"
                    params={{ id: c.id }}
                    className="flex-1 flex items-center justify-center gap-1.5 h-10 rounded-xl bg-[var(--jungle)] text-white text-sm font-semibold"
                  >
                    Cobrar
                  </Link>
                ) : (
                  <Link
                    to="/clientes/$id/credito/nuevo"
                    params={{ id: c.id }}
                    className="flex-1 flex items-center justify-center gap-1.5 h-10 rounded-xl bg-[var(--gold)] text-[var(--deep)] text-sm font-semibold"
                  >
                    <FilePlus2 className="size-4" /> Préstamo
                  </Link>
                )}
                {c.telefono && (
                  <a
                    href={`tel:${c.telefono}`}
                    className="flex-none flex items-center justify-center h-10 w-10 rounded-xl bg-secondary text-secondary-foreground"
                    aria-label="Llamar"
                  >
                    <Phone className="size-4" />
                  </a>
                )}
                {c.direccion && (
                  <a
                    target="_blank"
                    rel="noreferrer"
                    href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(c.direccion)}`}
                    className="flex-none flex items-center justify-center h-10 w-10 rounded-xl bg-secondary text-secondary-foreground"
                    aria-label="Ubicación"
                  >
                    <MapPin className="size-4" />
                  </a>
                )}
              </div>
            </div>
          );
        })}
      </div>
      </>
      )}
    </div>
  );
}
