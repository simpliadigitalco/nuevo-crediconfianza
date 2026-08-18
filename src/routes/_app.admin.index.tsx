import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { updateAdminAccount } from "@/lib/admin-users.functions";
import { fmtMoneda } from "@/lib/format";
import { hoyISO, obtenerAtrasoDetalle } from "@/lib/cobros";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import {
  ShieldCheck, Users, Banknote, AlertTriangle, TrendingUp,
  Settings, UsersRound, ArrowRight, Loader2, Save, UserPlus, CalendarDays, Download,
} from "lucide-react";
import { downloadExcel } from "@/lib/excel";

export const Route = createFileRoute("/_app/admin/")({
  component: AdminHomePage,
  head: () => ({ meta: [{ title: "Panel admin — CrediConfianza" }] }),
});

function AdminHomePage() {
  const { isAdmin, loading, profile, refreshProfile } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const updateAccount = useServerFn(updateAdminAccount);
  const [account, setAccount] = useState({ nombre_completo: "", email: "", telefono: "", password: "" });
  const [fechaDesde, setFechaDesde] = useState(() => {
    const today = hoyISO();
    return `${today.slice(0, 8)}01`;
  });
  const [fechaHasta, setFechaHasta] = useState(() => hoyISO());

  const handleExportExcel = () => {
    if (!data?.mes?.asesores) return;
    const rows = data.mes.asesores.map((a: any) => ({
      "Asesor": a.nombre,
      "Clientes Activos": a.clientes,
      "Total Prestado (S/)": a.prestado,
      "Esperado a Recuperar (S/)": a.esperado,
      "Total Recogido (S/)": a.cobrado,
      "Total Gastado (S/)": a.gastos,
      "Neto (S/)": a.neto,
    }));
    downloadExcel(`reporte_consolidado_${fechaDesde}_al_${fechaHasta}`, [
      { name: "Consolidado", rows }
    ]);
  };

  useEffect(() => {
    if (!loading && !isAdmin) nav({ to: "/dashboard" });
  }, [isAdmin, loading, nav]);

  useEffect(() => {
    if (profile) {
      setAccount({
        nombre_completo: profile.nombre_completo ?? "",
        email: profile.email ?? "",
        telefono: profile.telefono ?? "",
        password: "",
      });
    }
  }, [profile]);

  const accountMutation = useMutation({
    mutationFn: () => updateAccount({ data: account }),
    onSuccess: async () => {
      toast.success("Datos del administrador actualizados");
      setAccount((f) => ({ ...f, password: "" }));
      await refreshProfile();
      qc.invalidateQueries();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const { data, isLoading } = useQuery({
    queryKey: ["admin-overview", fechaDesde, fechaHasta],
    queryFn: async () => {
      const today = hoyISO();

      const [
        pagosHoy,
        clientesCountRes,
        creditosRes,
        asesoresCountRes,
        gastosHoy,
        pagosPeriodo,
        gastosPeriodo,
        creditosPeriodo,
        clientesPeriodo,
        profiles
      ] = await Promise.all([
        supabase.from("pagos").select("monto_abono")
          .eq("fecha_pago", today).eq("anulado", false),
        supabase.from("clientes").select("id", { count: "exact", head: true })
          .eq("activo", true).is("deleted_at", null),
        supabase.from("creditos").select("saldo_pendiente,valor_cuota,dias_atraso,monto_prestado,total_a_cobrar,fecha_inicio,frecuencia_pago,cuotas_pagadas,numero_cuotas")
          .eq("estado", "activo").is("deleted_at", null),
        supabase.from("profiles").select("id", { count: "exact", head: true })
          .eq("activo", true),
        supabase.from("gastos").select("monto, categoria").eq("fecha_gasto", today),
        supabase.from("pagos").select("asesor_id,monto_abono").gte("fecha_pago", fechaDesde).lte("fecha_pago", fechaHasta).eq("anulado", false),
        supabase.from("gastos").select("asesor_id,monto, categoria").gte("fecha_gasto", fechaDesde).lte("fecha_gasto", fechaHasta),
        supabase.from("creditos").select("asesor_id,monto_prestado,total_a_cobrar").gte("created_at", `${fechaDesde}T00:00:00-05:00`).lte("created_at", `${fechaHasta}T23:59:59.999-05:00`).is("deleted_at", null),
        supabase.from("clientes").select("id,asesor_id").eq("activo", true).is("deleted_at", null),
        supabase.from("profiles").select("id,nombre_completo").eq("activo", true),
      ]);

      const cobradoHoy = (pagosHoy.data ?? []).reduce((s: number, p: any) => s + Number(p.monto_abono), 0);
      const cred = creditosRes.data ?? [];
      const cartera = cred.reduce((s: number, c: any) => s + Number(c.saldo_pendiente), 0);
      const esperadoRecuperar = cred.reduce((s: number, c: any) => s + Number(c.total_a_cobrar ?? 0), 0);
      const capitalPrestadoActivo = cred.reduce((s: number, c: any) => s + Number(c.monto_prestado ?? 0), 0);
      const enMora = cred.filter((c: any) => {
        const det = obtenerAtrasoDetalle(c, today);
        return det.diasAtraso > 0 && det.moraMontoCredito > 0;
      });
      const moraMonto = enMora.reduce((s: number, c: any) => {
        const det = obtenerAtrasoDetalle(c, today);
        return s + det.moraMontoCredito;
      }, 0);
      const gastosHoyFiltrados = (gastosHoy.data ?? []).filter((g: any) => g.categoria !== "deposito" && g.categoria !== "retiro");
      const gastos = gastosHoyFiltrados.reduce((s: number, g: any) => s + Number(g.monto), 0);
      
      const asesoresPeriodo = (profiles.data ?? []).map((p: any) => {
        const clientCount = (clientesPeriodo.data ?? []).filter((x: any) => x.asesor_id === p.id).length;
        const prestado = (creditosPeriodo.data ?? []).filter((x: any) => x.asesor_id === p.id).reduce((s: number, x: any) => s + Number(x.monto_prestado ?? 0), 0);
        const esperado = (creditosPeriodo.data ?? []).filter((x: any) => x.asesor_id === p.id).reduce((s: number, x: any) => s + Number(x.total_a_cobrar ?? 0), 0);
        const cobrado = (pagosPeriodo.data ?? []).filter((x: any) => x.asesor_id === p.id).reduce((s: number, x: any) => s + Number(x.monto_abono ?? 0), 0);
        const gasto = (gastosPeriodo.data ?? [])
          .filter((x: any) => x.asesor_id === p.id && x.categoria !== "deposito" && x.categoria !== "retiro")
          .reduce((s: number, x: any) => s + Number(x.monto ?? 0), 0);
        return {
          id: p.id,
          nombre: p.nombre_completo,
          clientes: clientCount,
          prestado,
          esperado,
          gastos: gasto,
          cobrado,
          neto: cobrado - gasto,
        };
      }).sort((a: any, b: any) => b.cobrado - a.cobrado);

      return {
        cobradoHoy,
        gastos,
        cartera,
        esperadoRecuperar,
        capitalPrestadoActivo,
        clientes: clientesCountRes.count ?? 0,
        creditos: cred.length,
        asesores: asesoresCountRes.count ?? 0,
        moraCount: enMora.length,
        moraMonto,
        mes: {
          cobrado: asesoresPeriodo.reduce((s: number, x: any) => s + x.cobrado, 0),
          prestado: asesoresPeriodo.reduce((s: number, x: any) => s + x.prestado, 0),
          esperado: asesoresPeriodo.reduce((s: number, x: any) => s + x.esperado, 0),
          gastos: asesoresPeriodo.reduce((s: number, x: any) => s + x.gastos, 0),
          neto: asesoresPeriodo.reduce((s: number, x: any) => s + x.neto, 0),
          asesores: asesoresPeriodo,
        },
      };
    },
    enabled: isAdmin,
  });

  if (loading || !isAdmin) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="size-6 animate-spin text-[var(--jungle)]" />
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-6">
      <div className="flex items-center gap-2">
        <div className="size-10 rounded-xl bg-[var(--gold)]/15 grid place-items-center">
          <ShieldCheck className="size-5 text-[var(--gold)]" />
        </div>
        <div>
          <h1 className="font-display text-2xl text-[var(--deep)] leading-tight">Panel admin</h1>
          <p className="text-xs text-muted-foreground">Vista consolidada de toda la operación</p>
        </div>
      </div>

      {/* Cobrado hoy */}
      <div className="rounded-3xl p-5 bg-gradient-to-br from-[var(--deep)] to-[var(--jungle)] text-white shadow-lg">
        <div className="text-xs uppercase tracking-wider opacity-80">Cobrado hoy (toda la empresa)</div>
        <div className="font-display text-4xl font-bold mt-1">{fmtMoneda(data?.cobradoHoy ?? 0)}</div>
        <div className="grid grid-cols-2 gap-3 mt-4 pt-4 border-t border-white/15">
          <Mini label="Cartera restante" valor={fmtMoneda(data?.cartera ?? 0)} />
          <Mini label="Gastos del día" valor={fmtMoneda(data?.gastos ?? 0)} />
        </div>
      </div>

      {/* Mora */}
      {(data?.moraCount ?? 0) > 0 && (
        <div className="rounded-2xl p-4 bg-[var(--danger)]/10 border border-[var(--danger)]/30 flex items-start gap-3">
          <AlertTriangle className="size-5 text-[var(--danger)] shrink-0 mt-0.5" />
          <div className="flex-1">
            <div className="font-semibold text-[var(--danger)]">
              {data?.moraCount} crédito{data?.moraCount === 1 ? "" : "s"} en mora
            </div>
            <div className="text-sm text-muted-foreground">
              Monto vencido: <span className="font-semibold text-foreground">{fmtMoneda(data?.moraMonto ?? 0)}</span>
            </div>
          </div>
        </div>
      )}

      {/* Métricas */}
      <div className="grid grid-cols-2 gap-3">
        <Card label="Clientes activos" valor={String(data?.clientes ?? 0)} icon={Users} />
        <Card label="Créditos activos" valor={String(data?.creditos ?? 0)} icon={Banknote} />
        <Card label="Asesores activos" valor={String(data?.asesores ?? 0)} icon={UsersRound} />
        <Card label="Capital prestado activo" valor={fmtMoneda(data?.capitalPrestadoActivo ?? 0)} icon={Banknote} />
        <Card label="Esperado a recuperar" valor={fmtMoneda(data?.esperadoRecuperar ?? 0)} icon={TrendingUp} />
        <Card label="Cartera (saldo restante)" valor={fmtMoneda(data?.cartera ?? 0)} icon={TrendingUp} />
      </div>

      {isLoading && (
        <div className="text-center text-xs text-muted-foreground">Cargando…</div>
      )}

      <section className="space-y-2">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="font-display text-lg text-[var(--deep)]">Reporte por Periodo</h2>
          <div className="flex items-center gap-2">
            <div className="relative w-32">
              <Input
                type="date"
                value={fechaDesde}
                onChange={(e) => setFechaDesde(e.target.value)}
                className="h-10 text-xs px-2"
              />
            </div>
            <span className="text-xs text-muted-foreground">al</span>
            <div className="relative w-32">
              <Input
                type="date"
                value={fechaHasta}
                onChange={(e) => setFechaHasta(e.target.value)}
                className="h-10 text-xs px-2"
              />
            </div>
          </div>
        </div>
        <div className="rounded-2xl bg-card border border-border p-4 space-y-3">
          <div className="grid grid-cols-5 gap-2 text-center border-b border-border/60 pb-3">
            <Mini label="Prestado" valor={fmtMoneda(data?.mes?.prestado ?? 0)} />
            <Mini label="Esperado" valor={fmtMoneda(data?.mes?.esperado ?? 0)} />
            <Mini label="Recogido" valor={fmtMoneda(data?.mes?.cobrado ?? 0)} />
            <Mini label="Gastos" valor={fmtMoneda(data?.mes?.gastos ?? 0)} />
            <Mini label="Neto" valor={fmtMoneda(data?.mes?.neto ?? 0)} />
          </div>
          <div className="pt-2">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left border-collapse">
                <thead>
                  <tr className="border-b border-border/80 text-[10px] uppercase tracking-wider text-muted-foreground">
                    <th className="py-2 pr-4 font-semibold text-[var(--deep)]">Asesor</th>
                    <th className="py-2 px-2 text-center font-semibold text-[var(--deep)]">Clientes</th>
                    <th className="py-2 px-2 text-right font-semibold text-[var(--deep)]">Prestado</th>
                    <th className="py-2 px-2 text-right font-semibold text-[var(--deep)]">Esperado</th>
                    <th className="py-2 px-2 text-right font-semibold text-[var(--deep)]">Recogido</th>
                    <th className="py-2 px-2 text-right font-semibold text-[var(--deep)]">Gastado</th>
                    <th className="py-2 pl-4 text-right font-semibold text-[var(--deep)]">Neto</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {(data?.mes?.asesores ?? []).map((a: any) => (
                    <tr key={a.id} className="hover:bg-muted/30 transition-colors">
                      <td className="py-2.5 pr-4 font-medium text-[var(--deep)] truncate max-w-[120px]">{a.nombre}</td>
                      <td className="py-2.5 px-2 text-center tabular-nums">{a.clientes}</td>
                      <td className="py-2.5 px-2 text-right font-medium tabular-nums">{fmtMoneda(a.prestado)}</td>
                      <td className="py-2.5 px-2 text-right font-medium tabular-nums text-muted-foreground">{fmtMoneda(a.esperado)}</td>
                      <td className="py-2.5 px-2 text-right font-semibold text-[var(--jungle)] tabular-nums">{fmtMoneda(a.cobrado)}</td>
                      <td className="py-2.5 px-2 text-right text-[var(--danger)] tabular-nums">{fmtMoneda(a.gastos)}</td>
                      <td className={`py-2.5 pl-4 text-right font-bold tabular-nums ${a.neto >= 0 ? "text-[var(--jungle)]" : "text-[var(--danger)]"}`}>
                        {fmtMoneda(a.neto)}
                      </td>
                    </tr>
                  ))}
                  {(!data?.mes?.asesores || data.mes.asesores.length === 0) && (
                    <tr>
                      <td colSpan={7} className="py-4 text-center text-xs text-muted-foreground">
                        No hay datos en este periodo.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            
            <div className="flex justify-end pt-4 mt-2 border-t border-border/40">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleExportExcel}
                className="text-xs h-9 bg-card border-border hover:bg-muted font-semibold flex items-center gap-1.5"
              >
                <Download className="size-3.5" />
                <span>Exportar Reporte</span>
              </Button>
            </div>
          </div>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="font-display text-lg text-[var(--deep)]">Cuenta administradora</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            accountMutation.mutate();
          }}
          className="rounded-2xl bg-card border border-border p-4 space-y-3"
        >
          <Campo label="Nombre">
            <Input className="h-11" value={account.nombre_completo} onChange={(e) => setAccount((f) => ({ ...f, nombre_completo: e.target.value }))} />
          </Campo>
          <Campo label="Correo">
            <Input className="h-11" type="email" value={account.email} onChange={(e) => setAccount((f) => ({ ...f, email: e.target.value }))} />
          </Campo>
          <Campo label="Teléfono">
            <Input className="h-11" value={account.telefono} onChange={(e) => setAccount((f) => ({ ...f, telefono: e.target.value }))} />
          </Campo>
          <Campo label="Nueva clave">
            <Input className="h-11" type="password" minLength={6} placeholder="Dejar vacío para no cambiar" value={account.password} onChange={(e) => setAccount((f) => ({ ...f, password: e.target.value }))} />
          </Campo>
          <Button type="submit" disabled={accountMutation.isPending} className="w-full h-11 bg-[var(--jungle)] hover:bg-[var(--jungle)]/90">
            {accountMutation.isPending ? <Loader2 className="size-4 animate-spin" /> : <><Save className="size-4 mr-2" /> Guardar cambios</>}
          </Button>
        </form>
      </section>

      {/* Submenús admin */}
      <section className="space-y-2">
        <h2 className="font-display text-lg text-[var(--deep)]">Administración</h2>
        <div className="rounded-2xl bg-card border border-border overflow-hidden divide-y divide-border">
          <FilaLink to="/admin/asesores/nuevo" icon={UserPlus} label="+ Crear asesor" />
          <FilaLink to="/admin/asesores" icon={UsersRound} label="Asesores y carteras" />
          <FilaLink to="/admin/config" icon={Settings} label="Configuración global" />
        </div>
      </section>
    </div>
  );
}

function Campo({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="space-y-1.5"><Label className="text-xs uppercase tracking-wider text-muted-foreground">{label}</Label>{children}</div>;
}

function Card({ label, valor, icon: Icon }: { label: string; valor: string; icon: any }) {
  return (
    <div className="rounded-2xl bg-card p-4 border border-border/40">
      <div className="flex items-center justify-between">
        <span className="text-xs text-muted-foreground">{label}</span>
        <Icon className="size-4 text-muted-foreground" />
      </div>
      <div className="mt-1 font-display text-2xl font-bold text-[var(--deep)] truncate">{valor}</div>
    </div>
  );
}

function Mini({ label, valor }: { label: string; valor: string }) {
  return (
    <div>
      <div className="text-[10px] uppercase opacity-70">{label}</div>
      <div className="font-semibold">{valor}</div>
    </div>
  );
}

function FilaLink({ to, icon: Icon, label }: { to: string; icon: any; label: string }) {
  return (
    <Link to={to} className="flex items-center justify-between gap-3 p-4 hover:bg-muted/50 transition">
      <div className="flex items-center gap-3">
        <Icon className="size-5 text-[var(--deep)]" />
        <span className="font-medium text-[var(--deep)]">{label}</span>
      </div>
      <ArrowRight className="size-4 text-muted-foreground" />
    </Link>
  );
}
