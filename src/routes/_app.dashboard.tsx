import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { contarDiasHabiles, agregarDiasHabiles, hoyISO, obtenerAtrasoDetalle } from "@/lib/cobros";
import { fmtMoneda } from "@/lib/format";
import { TrendingUp, AlertTriangle, Users, CheckCircle2, Clock, Banknote, Plus, FilePlus2 } from "lucide-react";
import { AdminOnly } from "@/components/AdminOnly";

export const Route = createFileRoute("/_app/dashboard")({
  component: DashboardRoute,
  head: () => ({ meta: [{ title: "Inicio — CrediConfianza" }] }),
});

function MetricCard({
  label, value, hint, icon: Icon, tone = "default",
}: {
  label: string; value: string; hint?: string;
  icon: React.ComponentType<{ className?: string }>;
  tone?: "default" | "good" | "warn" | "bad" | "gold";
}) {
  const tones: Record<string, string> = {
    default: "bg-card text-foreground",
    good: "bg-[var(--jungle)] text-white",
    warn: "bg-[var(--amber)]/20 text-[color:oklch(0.4_0.12_70)]",
    bad: "bg-[var(--danger)]/10 text-[var(--danger)]",
    gold: "bg-[var(--gold)] text-white",
  };
  return (
    <div className={`rounded-2xl p-4 shadow-sm border border-border/40 ${tones[tone]}`}>
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium opacity-80">{label}</span>
        <Icon className="size-4 opacity-80" />
      </div>
      <div className="mt-1 font-display text-2xl font-bold">{value}</div>
      {hint && <div className="text-[11px] opacity-75 mt-0.5">{hint}</div>}
    </div>
  );
}

/** El dashboard concentra sumas y totales: solo administrador. */
function DashboardRoute() {
  return (
    <AdminOnly>
      <DashboardPage />
    </AdminOnly>
  );
}

function DashboardPage() {
  const { user, profile, isAdmin } = useAuth();
  const [verTodos, setVerTodos] = useState(false);

  useEffect(() => {
    if (isAdmin) {
      setVerTodos(true);
    }
  }, [isAdmin]);

  const { data, isLoading } = useQuery({
    queryKey: ["dashboard", user?.id, verTodos, isAdmin],
    queryFn: async () => {
      const today = hoyISO();

      const baseFilter = (q: any) => (isAdmin && verTodos) ? q : q.eq("asesor_id", user!.id);
      const [
        cobradoHoy,
        clientesAct,
        creditosAct,
        gastosHoy,
        creditosHist,
      ] = await Promise.all([
        ((isAdmin && verTodos) ? supabase.from("pagos").select("credito_id,monto_abono", { count: "exact" }) : supabase.from("pagos").select("credito_id,monto_abono", { count: "exact" }).eq("asesor_id", user!.id)).eq("fecha_pago", today).eq("anulado", false),
        baseFilter(supabase.from("clientes").select("id", { count: "exact", head: true }).eq("activo", true).is("deleted_at", null)),
        baseFilter(supabase.from("creditos").select("id,saldo_pendiente,valor_cuota,dias_atraso,estado,fecha_inicio,frecuencia_pago,cuotas_pagadas,numero_cuotas,total_a_cobrar,monto_prestado,total_pagado, clientes(deleted_at)").eq("estado", "activo").is("deleted_at", null)),
        ((isAdmin && verTodos) ? supabase.from("gastos").select("monto, categoria") : supabase.from("gastos").select("monto, categoria").eq("asesor_id", user!.id)).eq("fecha_gasto", today),
        // Histórico: TODOS los créditos (activos, cancelados, refinanciados, vencidos)
        baseFilter(supabase.from("creditos").select("id,monto_prestado,total_a_cobrar").is("deleted_at", null)),
      ]);

      // Indicadores históricos (todo el tiempo). Se descuenta el saldo "enrollado"
      // en refinanciaciones/ampliaciones para no contar el mismo dinero dos veces.
      const histList = (creditosHist.data ?? []) as any[];
      const histIds = histList.map((c: any) => c.id);
      let saldoEnrollado = 0;
      if (histIds.length > 0) {
        const { data: refisDedup } = await supabase
          .from("refinanciaciones")
          .select("saldo_anterior")
          .in("nuevo_credito_id", histIds);
        saldoEnrollado = (refisDedup ?? []).reduce((s: number, r: any) => s + Number(r.saldo_anterior ?? 0), 0);
      }
      const capitalTotalPrestado = Math.max(0, histList.reduce((s: number, c: any) => s + Number(c.monto_prestado ?? 0), 0) - saldoEnrollado);
      const esperadoRecuperarHist = Math.max(0, histList.reduce((s: number, c: any) => s + Number(c.total_a_cobrar ?? 0), 0) - saldoEnrollado);

      const totalCobrado = (cobradoHoy.data ?? []).reduce((s: number, r: any) => s + Number(r.monto_abono), 0);
      const numAbonos = cobradoHoy.count ?? 0;
      const gastosHoyFiltrados = (gastosHoy.data ?? []).filter((g: any) => g.categoria !== "deposito" && g.categoria !== "retiro");
      const totalGastos = gastosHoyFiltrados.reduce((s: number, r: any) => s + Number(r.monto), 0);

      const pagosPorCredito: Record<string, number> = {};
      (cobradoHoy.data ?? []).forEach((p: any) => {
        if (p.credito_id) {
          pagosPorCredito[p.credito_id] = (pagosPorCredito[p.credito_id] || 0) + Number(p.monto_abono);
        }
      });

      const DIAS_FREQ: Record<string, number> = { diario: 1, semanal: 7, quincenal: 15, mensual: 30 };
      const todayMs = new Date(today + "T00:00:00").getTime();

      const rawCredList = (creditosAct.data ?? []) as any[];
      const credList = rawCredList.filter((r) => !r.clientes || r.clientes.deleted_at === null);
      const porCobrarTotal = credList.reduce((s: number, r: any) => s + Number(r.saldo_pendiente), 0);
      const esperadoRecuperar = credList.reduce((s: number, r: any) => s + Number(r.total_a_cobrar ?? 0), 0);
      const capitalPrestadoActivo = credList.reduce((s: number, r: any) => s + Number(r.monto_prestado ?? 0), 0);

      // Calcular cuotas atrasadas reales por crédito (periodos, no días)
      const creditosConAtraso = credList.map((r: any) => {
        const { diasAtraso, moraMontoCredito, cuotasAtrasadas } = obtenerAtrasoDetalle(r, today);
        return {
          ...r,
          _cuotasAtrasadas: cuotasAtrasadas,
          _diasAtraso: diasAtraso,
          _moraMontoCredito: moraMontoCredito,
        };
      });

      const atrasados = creditosConAtraso.filter((r) => r._diasAtraso > 0 && r._moraMontoCredito > 0);
      const moraMonto = atrasados.reduce((s, r) => s + r._moraMontoCredito, 0);

      const todayIsSunday = new Date(today + "T00:00:00").getDay() === 0;
      // "Esperado hoy" = total de cuotas vencidas hasta hoy inclusive (para meta de cobro)
      const cuotaEsperadaHoy = todayIsSunday ? 0 : credList.reduce((s: number, r: any) => {
        const pagadoHoy = pagosPorCredito[r.id] ?? 0;
        const totalPagadoAntes = Math.max(0, Number(r.total_pagado ?? 0) - pagadoHoy);
        const cuotasPagadasAntes = Math.min(
          Number(r.numero_cuotas),
          Math.floor(totalPagadoAntes / Number(r.valor_cuota) + 0.0001)
        );

        const esDiario = r.frecuencia_pago === "diario";
        let cuotasEsperadas = 0;
        if (esDiario) {
          const habiles = contarDiasHabiles(r.fecha_inicio, today);
          const trans = habiles - 1;
          cuotasEsperadas = trans >= 0
            ? Math.min(trans + 1, Number(r.numero_cuotas))
            : 0;
        } else {
          const dF = DIAS_FREQ[r.frecuencia_pago] ?? 1;
          const inicioMs = new Date(r.fecha_inicio + "T00:00:00").getTime();
          const diff = todayMs - inicioMs;
          cuotasEsperadas = diff >= 0
            ? Math.min(Math.floor(Math.floor(diff / 86400000) / dF) + 1, Number(r.numero_cuotas))
            : 0;
        }
        const cuotasAtrasadas = Math.max(0, cuotasEsperadas - cuotasPagadasAntes);
        const saldoPendienteAntes = Number(r.saldo_pendiente) + pagadoHoy;
        return s + Math.min(saldoPendienteAntes, Number(r.valor_cuota) * cuotasAtrasadas);
      }, 0);

      return {
        totalCobrado,
        numAbonos,
        cuotaEsperadaHoy,
        porCobrarTotal,
        esperadoRecuperar,
        capitalPrestadoActivo,
        capitalTotalPrestado,
        esperadoRecuperarHist,
        clientesActivos: clientesAct.count ?? 0,
        creditosActivos: credList.length,
        atrasadosCount: atrasados.length,
        moraMonto,
        gastosHoy: totalGastos,
        falta: Math.max(cuotaEsperadaHoy - totalCobrado, 0),
      };
    },
    enabled: !!user,
  });

  return (
    <div className="space-y-5">
      {/* Saludo */}
      <div>
        <div className="text-xs text-muted-foreground uppercase tracking-wider">Hola,</div>
        <h1 className="font-display text-2xl text-[var(--deep)]">
          {profile?.nombre_completo?.split(" ")[0] ?? "Asesor"}
        </h1>
        <p className="text-sm text-muted-foreground">
          {isAdmin ? (verTodos ? "Vista general del negocio (Empresa)" : "Vista de tu cartera personal") : "Aquí está tu cartera de hoy"}
        </p>
      </div>

      {isAdmin && (
        <div className="flex rounded-xl bg-muted p-1 gap-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setVerTodos(false)}
            className={`flex-1 py-2 text-center rounded-lg font-medium transition ${
              !verTodos
                ? "bg-card text-[var(--deep)] shadow-sm font-semibold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Mis cobros y cartera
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
            Todo el negocio (Empresa)
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Link to="/clientes/nuevo" className="h-12 rounded-xl bg-[var(--jungle)] text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-sm">
          <Plus className="size-4" /> Nuevo Cliente
        </Link>
        <Link to="/prestamos/nuevo" className="h-12 rounded-xl bg-[var(--gold)] text-[var(--deep)] font-semibold text-sm flex items-center justify-center gap-2 shadow-sm">
          <FilePlus2 className="size-4" /> Nuevo Préstamo
        </Link>
      </div>

      {/* Tarjeta destacada del día */}
      <div className="rounded-3xl p-5 bg-gradient-to-br from-[var(--jungle)] to-[var(--deep)] text-white shadow-lg">
        <div className="text-xs uppercase tracking-wider opacity-80">Hoy has recogido</div>
        <div className="font-display text-4xl font-bold mt-1">
          {fmtMoneda(data?.totalCobrado ?? 0)}
        </div>
        <div className="text-sm opacity-90 mt-0.5">{data?.numAbonos ?? 0} abonos registrados</div>

        <div className="mt-4 pt-4 border-t border-white/20 flex items-center justify-between">
          <div>
            <div className="text-[11px] uppercase opacity-80">Te falta recoger</div>
            <div className="font-display text-2xl font-semibold text-[var(--amber)]">
              {fmtMoneda(data?.falta ?? 0)}
            </div>
          </div>
          <div className="text-right">
            <div className="text-[11px] uppercase opacity-80">Esperado hoy</div>
            <div className="text-lg font-semibold">{fmtMoneda(data?.cuotaEsperadaHoy ?? 0)}</div>
          </div>
        </div>
      </div>

      {/* Mora destacada */}
      {(data?.atrasadosCount ?? 0) > 0 && (
        <div className="rounded-2xl p-4 bg-[var(--danger)]/10 border border-[var(--danger)]/30 flex items-start gap-3">
          <AlertTriangle className="size-5 text-[var(--danger)] shrink-0 mt-0.5" />
          <div className="flex-1">
            <div className="font-semibold text-[var(--danger)]">
              {data?.atrasadosCount} cliente{data?.atrasadosCount === 1 ? "" : "s"} en mora
            </div>
            <div className="text-sm text-muted-foreground">
              Monto vencido: <span className="font-semibold text-foreground">{fmtMoneda(data?.moraMonto ?? 0)}</span>
            </div>
          </div>
        </div>
      )}

      {/* Métricas */}
      <div className="grid grid-cols-2 gap-3">
        <MetricCard label="Clientes activos" value={String(data?.clientesActivos ?? 0)} icon={Users} />
        <MetricCard label="Créditos activos" value={String(data?.creditosActivos ?? 0)} icon={CheckCircle2} />
        <MetricCard label="Capital prestado activo" value={fmtMoneda(data?.capitalPrestadoActivo ?? 0)} hint="Solo créditos vigentes" icon={Banknote} />
        <MetricCard label="Esperado a recuperar" value={fmtMoneda(data?.esperadoRecuperar ?? 0)} hint="Cartera activa" icon={TrendingUp} />
        <MetricCard label="Capital total prestado" value={fmtMoneda(data?.capitalTotalPrestado ?? 0)} hint="Histórico (todos los créditos)" icon={Banknote} tone="gold" />
        <MetricCard label="Esperado recuperar histórico" value={fmtMoneda(data?.esperadoRecuperarHist ?? 0)} hint="Histórico (todos los créditos)" icon={TrendingUp} tone="gold" />
        <MetricCard label="Cartera (saldo restante)" value={fmtMoneda(data?.porCobrarTotal ?? 0)} icon={Banknote} />
        <MetricCard label="Gastos del día" value={fmtMoneda(data?.gastosHoy ?? 0)} icon={TrendingUp} />
      </div>

      {isLoading && (
        <div className="text-center text-sm text-muted-foreground py-4">
          <Clock className="inline size-4 animate-pulse mr-1" /> Cargando cartera…
        </div>
      )}

      {!isLoading && (data?.clientesActivos ?? 0) === 0 && (
        <div className="rounded-2xl bg-card p-6 text-center border border-dashed border-border">
          <Users className="size-10 mx-auto text-muted-foreground/50 mb-2" />
          <div className="font-semibold text-[var(--deep)]">Aún no tienes clientes</div>
          <p className="text-sm text-muted-foreground mt-1">
            Empieza registrando tu primer cliente.
          </p>
          <Link to="/clientes/nuevo" className="mt-4 inline-flex h-11 items-center justify-center rounded-xl bg-[var(--jungle)] px-4 text-sm font-semibold text-white">
            <Plus className="size-4 mr-1" /> Nuevo Cliente
          </Link>
        </div>
      )}
    </div>
  );
}
