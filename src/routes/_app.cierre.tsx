import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { fmtMoneda } from "@/lib/format";
import { LABEL_METODO, hoyISO, type MetodoPago } from "@/lib/cobros";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import {
  Loader2, Share2, Copy, ArrowLeft, ArrowDownCircle,
  ArrowUpCircle, FilePlus2, RefreshCcw, Wallet, Trash2,
} from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_app/cierre")({
  component: CierrePage,
  head: () => ({ meta: [{ title: "Cierre de caja — CrediConfianza" }] }),
});

const METODOS: MetodoPago[] = ["efectivo", "yape", "bcp", "plin"];

function CierrePage() {
  const { user, profile, isAdmin } = useAuth();
  const [fecha, setFecha] = useState<string>(hoyISO());
  const [asesorFiltro, setAsesorFiltro] = useState<string>("todos");

  // Para depósitos/retiros: si admin tiene "todos" usa su propio ID
  const targetAsesorId = isAdmin
    ? (asesorFiltro === "todos" ? null : asesorFiltro)
    : user?.id;
  const targetAsesorIdForMov = isAdmin
    ? (asesorFiltro === "todos" ? user?.id : asesorFiltro)
    : user?.id;

  const qc = useQueryClient();
  const [depOpen, setDepOpen] = useState(false);
  const [depMonto, setDepMonto] = useState("");
  const [depDesc, setDepDesc] = useState("");

  const [retOpen, setRetOpen] = useState(false);
  const [retMonto, setRetMonto] = useState("");
  const [retDesc, setRetDesc] = useState("");

  const { data: asesores = [] } = useQuery({
    queryKey: ["cierre-asesores"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("id, nombre_completo")
        .eq("activo", true)
        .order("nombre_completo");
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!user && isAdmin,
  });

  const { data, isLoading } = useQuery({
    queryKey: ["cierre", user?.id, fecha, asesorFiltro, isAdmin],
    queryFn: async () => {
      const inicioISO = `${fecha}T00:00:00-05:00`;
      const finISO = `${fecha}T23:59:59.999-05:00`;

      const targetAsesorId = isAdmin
        ? (asesorFiltro === "todos" ? null : asesorFiltro)
        : user!.id;

      let pagosQuery = supabase
        .from("pagos")
        .select("monto_abono, metodo_pago, anulado")
        .eq("fecha_pago", fecha)
        .eq("anulado", false);

      let gastosQuery = supabase
        .from("gastos")
        .select("id, monto, descripcion, categoria, asesor_id")
        .eq("fecha_gasto", fecha);

      let creditosQuery = supabase
        .from("creditos")
        .select("id, monto_prestado, total_a_cobrar, tipo_credito")
        .gte("created_at", inicioISO)
        .lte("created_at", finISO)
        .is("deleted_at", null);

      let refisQuery = supabase
        .from("refinanciaciones")
        .select("id, monto_adicional, tipo")
        .gte("fecha_operacion", inicioISO)
        .lte("fecha_operacion", finISO);

      if (targetAsesorId) {
        pagosQuery = pagosQuery.eq("asesor_id", targetAsesorId);
        gastosQuery = gastosQuery.eq("asesor_id", targetAsesorId);
        creditosQuery = creditosQuery.eq("asesor_id", targetAsesorId);
        refisQuery = refisQuery.eq("created_by", targetAsesorId);
      }

      const [pagosRes, gastosRes, creditosRes, refisRes] = await Promise.all([
        pagosQuery,
        gastosQuery,
        creditosQuery,
        refisQuery,
      ]);

      if (pagosRes.error) throw pagosRes.error;
      if (gastosRes.error) throw gastosRes.error;
      if (creditosRes.error) throw creditosRes.error;

      const pagos = pagosRes.data ?? [];
      const todosGastos = gastosRes.data ?? [];
      const creditos = creditosRes.data ?? [];
      const refis = refisRes.data ?? [];

      const gastos = todosGastos.filter((g: any) => g.categoria !== "deposito" && g.categoria !== "retiro");
      const depositos = todosGastos.filter((g: any) => g.categoria === "deposito");
      const retiros = todosGastos.filter((g: any) => g.categoria === "retiro");

      const totalCobrado = pagos.reduce((s: number, p: any) => s + Number(p.monto_abono), 0);
      const totalGastos = gastos.reduce((s: number, g: any) => s + Number(g.monto), 0);
      const totalDepositos = depositos.reduce((s: number, d: any) => s + Number(d.monto), 0);
      const totalRetiros = retiros.reduce((s: number, r: any) => s + Number(r.monto), 0);

      const porMetodo: Record<MetodoPago, number> = {
        efectivo: 0, yape: 0, bcp: 0, plin: 0,
      };
      pagos.forEach((p: any) => {
        const m = p.metodo_pago as MetodoPago;
        porMetodo[m] = (porMetodo[m] ?? 0) + Number(p.monto_abono);
      });

      const creditosNuevos = creditos.filter((c: any) => c.tipo_credito === "nuevo");
      const refinanciados = creditos.filter((c: any) => c.tipo_credito !== "nuevo");
      const desembolsoNuevos = creditosNuevos.reduce((s: number, c: any) => s + Number(c.monto_prestado), 0);
      const desembolsoAdicional = refis.reduce((s: number, r: any) => s + Number(r.monto_adicional ?? 0), 0);

      // Caja neta = total cobrado + total depositos - gastos - desembolsos - total retiros
      const efectivoNeto = totalCobrado + totalDepositos - totalGastos - desembolsoNuevos - desembolsoAdicional - totalRetiros;

      return {
        totalCobrado,
        numPagos: pagos.length,
        porMetodo,
        totalGastos,
        totalDepositos,
        totalRetiros,
        numGastos: gastos.length,
        numDepositos: depositos.length,
        numRetiros: retiros.length,
        creditosNuevosCount: creditosNuevos.length,
        refinanciadosCount: refinanciados.length,
        desembolsoNuevos,
        desembolsoAdicional,
        efectivoNeto,
        depositos,
        retiros,
      };
    },
    enabled: !!user,
  });

  const fechaBonita = fecha.split("-").reverse().join("/");

  const armarResumen = () => {
    if (!data) return "";
    const L = (k: MetodoPago) => `${LABEL_METODO[k]}: ${fmtMoneda(data.porMetodo[k])}`;
    const targetAsesorId = isAdmin
      ? (asesorFiltro === "todos" ? null : asesorFiltro)
      : user!.id;
    const nombreAsesor = !targetAsesorId
      ? "Todos los asesores"
      : targetAsesorId === user?.id
      ? (profile?.nombre_completo ?? "")
      : (asesores.find((a: any) => a.id === targetAsesorId)?.nombre_completo ?? "");

    const lines = [
      `*Cierre de caja — ${fechaBonita}*`,
      `Asesor: ${nombreAsesor}`,
      ``,
      `Cobrado: ${fmtMoneda(data.totalCobrado)} (${data.numPagos} abonos)`,
      `  · ${L("efectivo")}`,
      `  · ${L("yape")}`,
      `  · ${L("bcp")}`,
      `  · ${L("plin")}`,
      ``,
    ];
    if (data.totalDepositos > 0) {
      lines.push(`Depósitos: +${fmtMoneda(data.totalDepositos)} (${data.numDepositos})`);
    }
    lines.push(`Gastos: ${fmtMoneda(data.totalGastos)} (${data.numGastos})`);
    if (data.totalRetiros > 0) {
      lines.push(`Retiros: −${fmtMoneda(data.totalRetiros)} (${data.numRetiros})`);
    }
    lines.push(
      `Créditos nuevos: ${data.creditosNuevosCount} · ${fmtMoneda(data.desembolsoNuevos)}`,
      `Refinanciados: ${data.refinanciadosCount} · +${fmtMoneda(data.desembolsoAdicional)}`,
      ``,
      `Caja neta: ${fmtMoneda(data.efectivoNeto)}`
    );
    return lines.join("\n");
  };

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(armarResumen());
      toast.success("Resumen copiado");
    } catch {
      toast.error("No se pudo copiar");
    }
  };

  const compartir = async () => {
    const text = armarResumen();
    if (navigator.share) {
      try {
        await navigator.share({ title: `Cierre ${fechaBonita}`, text });
      } catch {
        /* user canceled */
      }
    } else {
      await copiar();
    }
  };

  const registerMut = useMutation({
    mutationFn: async (args: { tipo: "deposito" | "retiro"; monto: number; descripcion: string }) => {
      if (!user) throw new Error("Sesión expirada");
      if (!targetAsesorIdForMov) throw new Error("Sesión expirada");
      const payload = {
        asesor_id: targetAsesorIdForMov,
        created_by: user.id,
        descripcion: args.descripcion.trim(),
        monto: args.monto,
        categoria: args.tipo,
        fecha_gasto: fecha,
      };
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        const { enqueue } = await import("@/lib/sync-queue");
        await enqueue({ kind: "gasto", payload });
        return { offline: true };
      }
      const { error } = await supabase.from("gastos").insert(payload as never);
      if (error) throw error;
      return { offline: false };
    },
    onSuccess: (r, variables) => {
      qc.invalidateQueries({ queryKey: ["cierre"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.invalidateQueries({ queryKey: ["gastos"] });
      qc.invalidateQueries({ queryKey: ["admin-overview"] });
      toast.success(
        r?.offline
          ? "Movimiento guardado offline. Se sincronizará al recuperar conexión."
          : `${variables.tipo === "deposito" ? "Depósito" : "Retiro"} registrado con éxito`
      );
      if (variables.tipo === "deposito") {
        setDepOpen(false);
        setDepMonto("");
        setDepDesc("");
      } else {
        setRetOpen(false);
        setRetMonto("");
        setRetDesc("");
      }
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const borrarMovimiento = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("gastos").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["cierre"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.invalidateQueries({ queryKey: ["gastos"] });
      qc.invalidateQueries({ queryKey: ["admin-overview"] });
      toast.success("Movimiento eliminado");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const handleRegisterDeposito = (e: React.FormEvent) => {
    e.preventDefault();
    const m = Number(depMonto);
    if (!m || m <= 0) {
      toast.error("Monto inválido");
      return;
    }
    if (!depDesc.trim()) {
      toast.error("Descripción requerida");
      return;
    }
    registerMut.mutate({ tipo: "deposito", monto: m, descripcion: depDesc });
  };

  const handleRegisterRetiro = (e: React.FormEvent) => {
    e.preventDefault();
    const m = Number(retMonto);
    if (!m || m <= 0) {
      toast.error("Monto inválido");
      return;
    }
    if (!retDesc.trim()) {
      toast.error("Descripción requerida");
      return;
    }
    registerMut.mutate({ tipo: "retiro", monto: m, descripcion: retDesc });
  };

  return (
    <div className="space-y-5 pb-6">
      <div className="flex items-center gap-2">
        <Link to="/mas" className="p-2 -ml-2 rounded-lg hover:bg-muted">
          <ArrowLeft className="size-5" />
        </Link>
        <div>
          <h1 className="font-display text-2xl text-[var(--deep)] leading-tight">Cierre de caja</h1>
          <p className="text-xs text-muted-foreground">Resumen del día por asesor</p>
        </div>
      </div>

      {/* Selector fecha */}
      <div className="rounded-2xl bg-card border border-border p-3 flex items-center gap-3">
        <span className="text-xs uppercase tracking-wider text-muted-foreground">Fecha</span>
        <Input
          type="date"
          value={fecha}
          max={hoyISO()}
          onChange={(e) => setFecha(e.target.value)}
          className="h-10 flex-1"
        />
      </div>

      {/* Selector de Asesor (solo Administrador) */}
      {isAdmin && (
        <div className="rounded-2xl bg-card border border-border p-3 flex items-center gap-3">
          <span className="text-xs uppercase tracking-wider text-muted-foreground shrink-0">Filtrar Asesor</span>
          <select
            value={asesorFiltro}
            onChange={(e) => setAsesorFiltro(e.target.value)}
            className="flex-1 h-10 rounded-xl border border-input bg-background px-3 text-xs font-semibold"
          >
            <option value="todos">Todos los asesores (Consolidado)</option>
            {asesores.map((a: any) => (
              <option key={a.id} value={a.id}>
                {a.nombre_completo}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Caja neta destacada */}
      <div className="rounded-3xl p-5 bg-gradient-to-br from-[var(--deep)] to-[var(--jungle)] text-white shadow-lg">
        <div className="flex items-center gap-2 text-xs uppercase tracking-wider opacity-80">
          <Wallet className="size-4" /> Caja neta del día
        </div>
        <div
          className={`font-display text-4xl font-bold mt-1 ${
            (data?.efectivoNeto ?? 0) < 0 ? "text-[var(--amber)]" : ""
          }`}
        >
          {fmtMoneda(data?.efectivoNeto ?? 0)}
        </div>
        <div className="text-xs opacity-80 mt-1">Cobrado + depósitos − gastos − desembolsos − retiros</div>

        <div className="grid grid-cols-2 gap-x-2 gap-y-3 mt-4 pt-4 border-t border-white/15">
          <Mini label="Cobrado" valor={fmtMoneda(data?.totalCobrado ?? 0)} />
          <Mini label="Depósitos" valor={fmtMoneda(data?.totalDepositos ?? 0)} />
          <Mini label="Gastos" valor={fmtMoneda(data?.totalGastos ?? 0)} />
          <Mini label="Retiros" valor={fmtMoneda(data?.totalRetiros ?? 0)} />
        </div>
      </div>

      {/* Botones de Depósito y Retiro — siempre visibles */}
      <div className="grid grid-cols-2 gap-2">
          <Dialog open={depOpen} onOpenChange={setDepOpen}>
            <DialogTrigger asChild>
              <Button className="h-12 bg-[var(--jungle)] hover:bg-[var(--jungle)]/90 text-white font-semibold rounded-xl shadow-sm transition-transform active:scale-[0.98]">
                <ArrowDownCircle className="size-4 mr-2" /> Depósito
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Registrar Depósito</DialogTitle>
              </DialogHeader>
              <form onSubmit={handleRegisterDeposito} className="space-y-4 pt-2">
                <div className="space-y-1.5">
                  <Label>Monto (S/)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    required
                    value={depMonto}
                    onChange={(e) => setDepMonto(e.target.value)}
                    placeholder="0.00"
                    className="h-11 font-semibold"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Descripción</Label>
                  <Input
                    required
                    value={depDesc}
                    onChange={(e) => setDepDesc(e.target.value)}
                    placeholder="Ej. Capital inicial, efectivo del dueño"
                    className="h-11"
                  />
                </div>
                <Button type="submit" disabled={registerMut.isPending} className="w-full h-11 bg-[var(--jungle)] text-white hover:bg-[var(--jungle)]/95 font-semibold">
                  {registerMut.isPending ? <Loader2 className="size-5 animate-spin mx-auto" /> : "Guardar Depósito"}
                </Button>
              </form>
            </DialogContent>
          </Dialog>

          <Dialog open={retOpen} onOpenChange={setRetOpen}>
            <DialogTrigger asChild>
              <Button variant="secondary" className="h-12 border border-border text-[var(--deep)] font-semibold rounded-xl shadow-sm hover:bg-muted/50 transition-transform active:scale-[0.98]">
                <ArrowUpCircle className="size-4 mr-2 text-[var(--danger)]" /> Retiro
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Registrar Retiro</DialogTitle>
              </DialogHeader>
              <form onSubmit={handleRegisterRetiro} className="space-y-4 pt-2">
                <div className="space-y-1.5">
                  <Label>Monto (S/)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    required
                    value={retMonto}
                    onChange={(e) => setRetMonto(e.target.value)}
                    placeholder="0.00"
                    className="h-11 font-semibold text-[var(--danger)]"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Descripción</Label>
                  <Input
                    required
                    value={retDesc}
                    onChange={(e) => setRetDesc(e.target.value)}
                    placeholder="Ej. Retiro de dueño"
                    className="h-11"
                  />
                </div>
                <Button type="submit" disabled={registerMut.isPending} className="w-full h-11 bg-[var(--danger)] text-white hover:bg-[var(--danger)]/90 font-semibold">
                  {registerMut.isPending ? <Loader2 className="size-5 animate-spin mx-auto" /> : "Guardar Retiro"}
                </Button>
              </form>
            </DialogContent>
          </Dialog>
        </div>

      {isLoading && (
        <div className="flex justify-center py-6">
          <Loader2 className="size-6 animate-spin text-[var(--jungle)]" />
        </div>
      )}

      {/* Por método de pago */}
      <section className="space-y-2">
        <h2 className="font-display text-lg text-[var(--deep)]">Cobrado por método</h2>
        <div className="rounded-2xl bg-card border border-border divide-y divide-border">
          {METODOS.map((m) => (
            <Linea
              key={m}
              icon={<ArrowDownCircle className="size-4 text-[var(--jungle)]" />}
              label={LABEL_METODO[m]}
              valor={fmtMoneda(data?.porMetodo[m] ?? 0)}
            />
          ))}
        </div>
      </section>

      {/* Movimientos */}
      <section className="space-y-2">
        <h2 className="font-display text-lg text-[var(--deep)]">Movimientos del día</h2>
        <div className="rounded-2xl bg-card border border-border divide-y divide-border">
          <Linea
            icon={<ArrowDownCircle className="size-4 text-[var(--jungle)]" />}
            label={`Depósitos (${data?.numDepositos ?? 0})`}
            valor={`+ ${fmtMoneda(data?.totalDepositos ?? 0)}`}
          />
          <Linea
            icon={<ArrowUpCircle className="size-4 text-[var(--danger)]" />}
            label={`Gastos (${data?.numGastos ?? 0})`}
            valor={`− ${fmtMoneda(data?.totalGastos ?? 0)}`}
          />
          <Linea
            icon={<ArrowUpCircle className="size-4 text-[var(--danger)]" />}
            label={`Retiros (${data?.numRetiros ?? 0})`}
            valor={`− ${fmtMoneda(data?.totalRetiros ?? 0)}`}
          />
          <Linea
            icon={<FilePlus2 className="size-4 text-[var(--gold)]" />}
            label={`Créditos nuevos (${data?.creditosNuevosCount ?? 0})`}
            valor={`− ${fmtMoneda(data?.desembolsoNuevos ?? 0)}`}
          />
          <Linea
            icon={<RefreshCcw className="size-4 text-[var(--gold)]" />}
            label={`Refinanciados (${data?.refinanciadosCount ?? 0})`}
            valor={`− ${fmtMoneda(data?.desembolsoAdicional ?? 0)}`}
          />
        </div>
      </section>

      {/* Detalle de Depósitos y Retiros */}
      {((data?.depositos ?? []).length > 0 || (data?.retiros ?? []).length > 0) && (
        <section className="space-y-2">
          <h2 className="font-display text-lg text-[var(--deep)]">Detalle de Depósitos y Retiros</h2>
          <ul className="space-y-2">
            {[...(data?.depositos ?? []).map(d => ({ ...d, tipo: 'deposito' })), ...(data?.retiros ?? []).map(r => ({ ...r, tipo: 'retiro' }))]
              .map((mov) => (
                <li
                  key={mov.id}
                  className="rounded-xl border border-border bg-card p-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-[var(--deep)] truncate">{mov.descripcion}</div>
                    <div className="text-[11px] text-muted-foreground capitalize">
                      {mov.tipo}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`font-display text-lg font-bold tabular-nums ${
                        mov.tipo === "deposito" ? "text-[var(--jungle)]" : "text-[var(--danger)]"
                      }`}
                    >
                      {mov.tipo === "deposito" ? "+" : "−"} {fmtMoneda(mov.monto)}
                    </span>
                    <button
                      type="button"
                      onClick={() => borrarMovimiento.mutate(mov.id)}
                      disabled={borrarMovimiento.isPending}
                      className="size-8 rounded-lg border border-[var(--danger)]/30 text-[var(--danger)] grid place-items-center hover:bg-[var(--danger)]/10"
                      aria-label="Borrar movimiento"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                </li>
              ))}
          </ul>
        </section>
      )}

      {/* Acciones */}
      <div className="grid grid-cols-2 gap-2">
        <Button
          variant="secondary"
          className="h-12"
          onClick={copiar}
          disabled={!data}
        >
          <Copy className="size-4 mr-2" /> Copiar
        </Button>
        <Button
          className="h-12 bg-[var(--jungle)] hover:bg-[var(--jungle)]/90"
          onClick={compartir}
          disabled={!data}
        >
          <Share2 className="size-4 mr-2" /> Compartir
        </Button>
      </div>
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

function Linea({ icon, label, valor }: { icon: React.ReactNode; label: string; valor: string }) {
  return (
    <div className="flex items-center justify-between gap-3 p-3">
      <div className="flex items-center gap-2 text-sm text-[var(--deep)]">
        {icon}
        <span>{label}</span>
      </div>
      <span className="font-semibold tabular-nums">{valor}</span>
    </div>
  );
}
