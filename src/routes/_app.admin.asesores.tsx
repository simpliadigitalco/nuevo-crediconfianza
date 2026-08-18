import { createFileRoute, Link, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { createAdvisor } from "@/lib/admin-users.functions";
import { desactivarAsesor, transferCartera } from "@/lib/admin-cartera.functions";
import { fmtMoneda } from "@/lib/format";
import { hoyISO, obtenerAtrasoDetalle } from "@/lib/cobros";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import {
  ArrowLeft, Loader2, UsersRound, AlertTriangle, UserPlus,
  ArrowRightLeft, UserX, Eye, CalendarDays,
} from "lucide-react";


export const Route = createFileRoute("/_app/admin/asesores")({
  component: AdminAsesoresLayout,
  head: () => ({ meta: [{ title: "Asesores — CrediConfianza" }] }),
});

interface AsesorRow {
  id: string;
  nombre: string;
  email: string;
  activo: boolean;
  interesCartera: number;
  clientes: number;
  cartera: number;
  creditos: number;
  mora: number;
  cobradoHoy: number;
}

function AdminAsesoresLayout() {
  const { pathname } = useLocation();
  if (pathname !== "/admin/asesores") return <Outlet />;
  return <AdminAsesoresPage />;
}

export function AdminAsesoresPage() {
  const { isAdmin, loading, user } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const createAdvisorFn = useServerFn(createAdvisor);
  const transferFn = useServerFn(transferCartera);
  const desactivarFn = useServerFn(desactivarAsesor);
  const [nuevo, setNuevo] = useState({ nombre_completo: "", email: "", telefono: "", password: "", activo: true });

  useEffect(() => {
    if (!loading && !isAdmin) nav({ to: "/dashboard" });
  }, [isAdmin, loading, nav]);

  const { data, isLoading } = useQuery({
    queryKey: ["admin-asesores"],
    queryFn: async () => {
      const today = hoyISO();
      const [profiles, clientes, creditos, pagosHoy, cfgAsesores, cfgGlobal] = await Promise.all([
        supabase.from("profiles").select("id, nombre_completo, email, activo"),
        supabase.from("clientes").select("asesor_id").is("deleted_at", null).eq("activo", true),
        supabase.from("creditos").select("asesor_id, saldo_pendiente, dias_atraso, valor_cuota, fecha_inicio, frecuencia_pago, cuotas_pagadas, numero_cuotas")
          .eq("estado", "activo").is("deleted_at", null),
        supabase.from("pagos").select("asesor_id, monto_abono")
          .eq("fecha_pago", today).eq("anulado", false),
        (supabase as any).from("configuracion_asesor").select("asesor_id, interes_default"),
        supabase.from("configuracion_global").select("interes_default").limit(1).maybeSingle(),
      ]);

      const rows: AsesorRow[] = (profiles.data ?? []).map((p: any) => {
        const cli = (clientes.data ?? []).filter((c: any) => c.asesor_id === p.id);
        const cred = (creditos.data ?? []).filter((c: any) => c.asesor_id === p.id);
        const pagos = (pagosHoy.data ?? []).filter((x: any) => x.asesor_id === p.id);
        const cfg = (cfgAsesores.data ?? []).find((x: any) => x.asesor_id === p.id);
        return {
          id: p.id,
          nombre: p.nombre_completo,
          email: p.email,
          activo: !!p.activo,
          interesCartera: Number(cfg?.interes_default ?? cfgGlobal.data?.interes_default ?? 20),
          clientes: cli.length,
          cartera: cred.reduce((s: number, c: any) => s + Number(c.saldo_pendiente), 0),
          creditos: cred.length,
          mora: cred.filter((c: any) => {
            const det = obtenerAtrasoDetalle(c, today);
            return det.diasAtraso > 0 && det.moraMontoCredito > 0;
          }).length,
          cobradoHoy: pagos.reduce((s: number, p: any) => s + Number(p.monto_abono), 0),
        };
      });
      return rows.sort((a, b) => Number(b.activo) - Number(a.activo) || b.cobradoHoy - a.cobradoHoy);
    },
    enabled: isAdmin,
  });

  const totales = useMemo(() => {
    const list = (data ?? []).filter((r) => r.activo);
    return {
      cobrado: list.reduce((s, r) => s + r.cobradoHoy, 0),
      cartera: list.reduce((s, r) => s + r.cartera, 0),
      clientes: list.reduce((s, r) => s + r.clientes, 0),
      mora: list.reduce((s, r) => s + r.mora, 0),
    };
  }, [data]);

  const asesoresActivos = useMemo(
    () => (data ?? []).filter((r) => r.activo && r.id !== user?.id),
    [data, user?.id],
  );

  const crearAsesor = useMutation({
    mutationFn: () => createAdvisorFn({ data: nuevo }),
    onSuccess: () => {
      toast.success("Asesor creado correctamente");
      setNuevo({ nombre_completo: "", email: "", telefono: "", password: "", activo: true });
      qc.invalidateQueries({ queryKey: ["admin-asesores"] });
      qc.invalidateQueries({ queryKey: ["admin-overview"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const transferMut = useMutation({
    mutationFn: (p: { asesor_origen_id: string; asesor_destino_id: string; motivo?: string }) =>
      transferFn({ data: p }),
    onSuccess: (r: any) => {
      toast.success(`Cartera transferida (${r?.transferidos ?? 0} clientes)`);
      qc.invalidateQueries({ queryKey: ["admin-asesores"] });
      qc.invalidateQueries({ queryKey: ["admin-overview"] });
      qc.invalidateQueries({ queryKey: ["clientes"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const desactivarMut = useMutation({
    mutationFn: (p: { asesor_id: string; asesor_destino_id: string; motivo?: string }) =>
      desactivarFn({ data: p }),
    onSuccess: () => {
      toast.success("Asesor desactivado y cartera reasignada");
      qc.invalidateQueries({ queryKey: ["admin-asesores"] });
      qc.invalidateQueries({ queryKey: ["admin-overview"] });
      qc.invalidateQueries({ queryKey: ["clientes"] });
    },
    onError: (e: Error) => toast.error(e.message),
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
        <Link to="/admin" className="p-2 -ml-2 rounded-lg hover:bg-muted">
          <ArrowLeft className="size-5" />
        </Link>
        <div>
          <h1 className="font-display text-2xl text-[var(--deep)] leading-tight">Asesores</h1>
          <p className="text-xs text-muted-foreground">
            {(data ?? []).filter((r) => r.activo).length} activos · {(data ?? []).filter((r) => !r.activo).length} inactivos
          </p>
        </div>
      </div>

      {/* Totales */}
      <div className="rounded-2xl bg-gradient-to-br from-[var(--jungle)] to-[var(--deep)] text-white p-4 grid grid-cols-2 gap-3">
        <div>
          <div className="text-[10px] uppercase opacity-70">Cobrado hoy</div>
          <div className="font-display text-xl font-bold">{fmtMoneda(totales.cobrado)}</div>
        </div>
        <div>
          <div className="text-[10px] uppercase opacity-70">Cartera total</div>
          <div className="font-display text-xl font-bold">{fmtMoneda(totales.cartera)}</div>
        </div>
        <div>
          <div className="text-[10px] uppercase opacity-70">Clientes</div>
          <div className="font-semibold">{totales.clientes}</div>
        </div>
        <div>
          <div className="text-[10px] uppercase opacity-70">En mora</div>
          <div className={`font-semibold ${totales.mora > 0 ? "text-[var(--amber)]" : ""}`}>
            {totales.mora}
          </div>
        </div>
      </div>

      {/* Crear asesor */}
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg text-[var(--deep)]">Crear asesor</h2>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            crearAsesor.mutate();
          }}
          className="rounded-2xl bg-card border border-border p-4 space-y-3"
        >
          <Campo label="Nombre completo">
            <Input required className="h-11" value={nuevo.nombre_completo} onChange={(e) => setNuevo((f) => ({ ...f, nombre_completo: e.target.value }))} />
          </Campo>
          <Campo label="Correo">
            <Input required type="email" className="h-11" value={nuevo.email} onChange={(e) => setNuevo((f) => ({ ...f, email: e.target.value }))} />
          </Campo>
          <Campo label="Teléfono">
            <Input className="h-11" value={nuevo.telefono} onChange={(e) => setNuevo((f) => ({ ...f, telefono: e.target.value }))} />
          </Campo>
          <Campo label="Clave">
            <Input required minLength={6} type="password" className="h-11" value={nuevo.password} onChange={(e) => setNuevo((f) => ({ ...f, password: e.target.value }))} />
          </Campo>
          <Button type="submit" disabled={crearAsesor.isPending} className="w-full h-11 bg-[var(--jungle)] hover:bg-[var(--jungle)]/90">
            {crearAsesor.isPending ? <Loader2 className="size-4 animate-spin" /> : <><UserPlus className="size-4 mr-2" /> + Crear asesor</>}
          </Button>
        </form>
      </section>

      {/* Lista */}
      {isLoading ? (
        <div className="flex justify-center py-10">
          <Loader2 className="size-6 animate-spin text-[var(--jungle)]" />
        </div>
      ) : (data ?? []).length === 0 ? (
        <div className="rounded-2xl bg-card p-8 text-center border border-dashed border-border">
          <UsersRound className="size-10 mx-auto text-muted-foreground/50 mb-2" />
          <div className="font-semibold text-[var(--deep)]">No hay asesores registrados</div>
        </div>
      ) : (
        <ul className="space-y-2">
          {(data ?? []).map((r) => (
            <li
              key={r.id}
              className={`rounded-2xl bg-card border p-4 space-y-2 ${r.activo ? "border-border" : "border-dashed border-border/60 opacity-70"}`}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-semibold text-[var(--deep)] truncate flex items-center gap-2">
                    {r.nombre}
                    {!r.activo && (
                      <span className="text-[10px] uppercase rounded-full bg-muted px-2 py-0.5 text-muted-foreground">
                        Inactivo
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-muted-foreground truncate">{r.email}</div>
                  <div className="mt-1 inline-flex items-center rounded-full bg-[var(--gold)]/15 px-2 py-0.5 text-[11px] font-semibold text-[var(--deep)]">
                    Interés cartera: {r.interesCartera}%
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-[10px] uppercase text-muted-foreground">Hoy</div>
                  <div className="font-display text-lg font-bold text-[var(--jungle)] tabular-nums">
                    {fmtMoneda(r.cobradoHoy)}
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-4 gap-2 pt-2 border-t border-border/60 text-center text-xs">
                <Stat label="Clientes" valor={String(r.clientes)} />
                <Stat label="Créditos" valor={String(r.creditos)} />
                <Stat label="Cartera" valor={fmtMoneda(r.cartera)} />
                <Stat label="Mora" valor={String(r.mora)} tone={r.mora > 0 ? "warn" : undefined} />
              </div>
              {r.mora > 0 && (
                <div className="flex items-center gap-2 text-[11px] text-[var(--danger)]">
                  <AlertTriangle className="size-3" />
                  {r.mora} cliente{r.mora === 1 ? "" : "s"} con atraso
                </div>
              )}

              {r.activo && (
                <div className="flex gap-2 pt-2">
                  <Link
                    to="/admin/asesores/$asesorId"
                    params={{ asesorId: r.id }}
                    className="flex-1 h-10 rounded-md text-xs font-semibold inline-flex items-center justify-center gap-1 bg-[var(--jungle)] text-white hover:bg-[var(--jungle)]/90"
                  >
                    <Eye className="size-4" /> Ver panel
                  </Link>
                  <Link
                    to="/admin/asesores/$asesorId/cierre"
                    params={{ asesorId: r.id }}
                    className="flex-1 h-10 rounded-md text-xs font-semibold inline-flex items-center justify-center gap-1 bg-[var(--gold)] text-[var(--deep)] hover:bg-[var(--gold)]/90"
                  >
                    <CalendarDays className="size-4" /> Cierre caja
                  </Link>
                </div>
              )}

              {r.activo && r.id !== user?.id && (
                <div className="flex gap-2 pt-2">
                  <TransferirDialog
                    asesor={r}
                    destinos={asesoresActivos.filter((a) => a.id !== r.id)}
                    onConfirm={(destinoId, motivo) =>
                      transferMut.mutateAsync({
                        asesor_origen_id: r.id,
                        asesor_destino_id: destinoId,
                        motivo,
                      })
                    }
                  />
                  <DesactivarDialog
                    asesor={r}
                    destinos={asesoresActivos.filter((a) => a.id !== r.id)}
                    onConfirm={(destinoId, motivo) =>
                      desactivarMut.mutateAsync({
                        asesor_id: r.id,
                        asesor_destino_id: destinoId,
                        motivo,
                      })
                    }
                  />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function TransferirDialog({
  asesor, destinos, onConfirm,
}: {
  asesor: AsesorRow;
  destinos: AsesorRow[];
  onConfirm: (destinoId: string, motivo?: string) => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [destino, setDestino] = useState("");
  const [motivo, setMotivo] = useState("");
  const [pending, setPending] = useState(false);

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) { setDestino(""); setMotivo(""); } }}>
      <DialogTrigger asChild>
        <Button variant="secondary" className="flex-1 h-10 text-xs">
          <ArrowRightLeft className="size-4 mr-1" /> Transferir cartera
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Transferir cartera de {asesor.nombre}</DialogTitle>
          <DialogDescription>
            Se moverán <b>{asesor.clientes}</b> clientes y <b>{asesor.creditos}</b> créditos activos al asesor destino.
            El historial financiero se conserva.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Campo label="Asesor destino">
            <select
              className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm"
              value={destino}
              onChange={(e) => setDestino(e.target.value)}
            >
              <option value="">Selecciona un asesor…</option>
              {destinos.map((d) => (
                <option key={d.id} value={d.id}>{d.nombre} — {d.email}</option>
              ))}
            </select>
          </Campo>
          <Campo label="Motivo (opcional)">
            <Textarea rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
          </Campo>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>Cancelar</Button>
          <Button
            disabled={!destino || pending}
            onClick={async () => {
              setPending(true);
              try { await onConfirm(destino, motivo || undefined); setOpen(false); } finally { setPending(false); }
            }}
            className="bg-[var(--jungle)] hover:bg-[var(--jungle)]/90"
          >
            {pending ? <Loader2 className="size-4 animate-spin" /> : "Transferir"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DesactivarDialog({
  asesor, destinos, onConfirm,
}: {
  asesor: AsesorRow;
  destinos: AsesorRow[];
  onConfirm: (destinoId: string, motivo?: string) => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [destino, setDestino] = useState("");
  const [motivo, setMotivo] = useState("");
  const [pending, setPending] = useState(false);

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) { setDestino(""); setMotivo(""); } }}>
      <DialogTrigger asChild>
        <Button variant="outline" className="flex-1 h-10 text-xs text-[var(--danger)] border-[var(--danger)]/30 hover:bg-[var(--danger)]/10">
          <UserX className="size-4 mr-1" /> Desactivar
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Desactivar a {asesor.nombre}</DialogTitle>
          <DialogDescription>
            Para proteger los datos financieros, primero debes reasignar la cartera completa
            ({asesor.clientes} clientes, {asesor.creditos} créditos) a otro asesor.
            El usuario quedará inactivo, pero todo el historial se conserva.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Campo label="Reasignar cartera a">
            <select
              className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm"
              value={destino}
              onChange={(e) => setDestino(e.target.value)}
            >
              <option value="">Selecciona un asesor…</option>
              {destinos.map((d) => (
                <option key={d.id} value={d.id}>{d.nombre} — {d.email}</option>
              ))}
            </select>
          </Campo>
          <Campo label="Motivo (opcional)">
            <Textarea rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
          </Campo>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>Cancelar</Button>
          <Button
            disabled={!destino || pending}
            onClick={async () => {
              setPending(true);
              try { await onConfirm(destino, motivo || undefined); setOpen(false); } finally { setPending(false); }
            }}
            className="bg-[var(--danger)] hover:bg-[var(--danger)]/90"
          >
            {pending ? <Loader2 className="size-4 animate-spin" /> : "Desactivar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Stat({ label, valor, tone }: { label: string; valor: string; tone?: "warn" }) {
  return (
    <div className="min-w-0">
      <div className="text-[10px] uppercase text-muted-foreground truncate">{label}</div>
      <div className={`font-semibold truncate ${tone === "warn" ? "text-[var(--danger)]" : "text-[var(--deep)]"}`}>
        {valor}
      </div>
    </div>
  );
}

function Campo({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs uppercase tracking-wider text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}
