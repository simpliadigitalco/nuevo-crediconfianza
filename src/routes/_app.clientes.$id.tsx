import { createFileRoute, Link, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { fmtMoneda, fmtFecha } from "@/lib/format";
import {
  ArrowLeft, Phone, MapPin, MessageCircle, Edit3, Trash2,
  FilePlus2, DollarSign, RefreshCcw, Loader2, IdCard, StickyNote,
  ArrowRightLeft, History, Lock, Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { modificarCreditoAdmin, eliminarCreditoAdmin } from "@/lib/creditos.functions";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader,
  AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth-context";
import { reasignarCliente } from "@/lib/admin-cartera.functions";
import { getHistorialCliente } from "@/lib/refinanciacion.functions";
import { Progress } from "@/components/ui/progress";

import { hoyISO, obtenerAtrasoDetalle } from "@/lib/cobros";

export const Route = createFileRoute("/_app/clientes/$id")({
  component: FichaClientePage,
  head: () => ({ meta: [{ title: "Ficha cliente — CrediConfianza" }] }),
});

function FichaClientePage() {
  const { id } = Route.useParams();
  const { pathname } = useLocation();
  const { user, isAdmin } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const reasignarFn = useServerFn(reasignarCliente);
  const historialFn = useServerFn(getHistorialCliente);
  const [reasignOpen, setReasignOpen] = useState(false);
  const [destinoId, setDestinoId] = useState("");
  const [motivoReasig, setMotivoReasig] = useState("");

  const { data: perfil } = useQuery({
    queryKey: ["perfil-credit", id],
    queryFn: () => historialFn({ data: { cliente_id: id } }),
    staleTime: 30_000,
  });

  const { data: asesoresDestino } = useQuery({
    queryKey: ["asesores-activos-reasign"],
    enabled: isAdmin && reasignOpen,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("id, nombre_completo, email")
        .eq("activo", true);
      if (error) throw error;
      return data ?? [];
    },
  });

  const reasignMut = useMutation({
    mutationFn: () =>
      reasignarFn({ data: { cliente_id: id, asesor_nuevo_id: destinoId, motivo: motivoReasig || undefined } }),
    onSuccess: () => {
      toast.success("Cliente reasignado");
      setReasignOpen(false);
      setDestinoId("");
      setMotivoReasig("");
      qc.invalidateQueries({ queryKey: ["cliente", id] });
      qc.invalidateQueries({ queryKey: ["clientes"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const { data: cliente, isLoading } = useQuery({
    queryKey: ["cliente", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("clientes")
        .select("*, profiles(nombre_completo), creditos(*)")
        .eq("id", id)
        .is("deleted_at", null)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const eliminar = useMutation({
    mutationFn: async () => {
      // 1. Soft-delete the client
      const { error } = await supabase
        .from("clientes")
        .update({ deleted_at: new Date().toISOString(), updated_by: user?.id } as never)
        .eq("id", id);
      if (error) throw error;

      // 2. Soft-delete all of the client's credits
      const { error: errorCreds } = await supabase
        .from("creditos")
        .update({ deleted_at: new Date().toISOString(), updated_by: user?.id } as never)
        .eq("cliente_id", id)
        .is("deleted_at", null);
      if (errorCreds) throw errorCreds;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["clientes"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success("Cliente eliminado");
      nav({ to: "/clientes" });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const creditos = ((cliente?.creditos ?? []) as any[]).filter((c) => !c.deleted_at);
  const activo = creditos.find((c) => c.estado === "activo");

  const [openEdit, setOpenEdit] = useState(false);
  const [editCredito, setEditCredito] = useState({
    monto_prestado: 0,
    interes_porcentaje: 20,
    seguro_valor: 0,
    valor_cuota: 0,
    numero_cuotas: 20,
    fecha_inicio: "",
    saldo_pendiente: 0,
  });

  const openEditDialog = () => {
    if (!activo) return;
    setEditCredito({
      monto_prestado: Number(activo.monto_prestado),
      interes_porcentaje: Number(activo.interes_porcentaje),
      seguro_valor: Number(activo.seguro_valor ?? 0),
      valor_cuota: Number(activo.valor_cuota),
      numero_cuotas: Number(activo.numero_cuotas),
      fecha_inicio: activo.fecha_inicio ? activo.fecha_inicio.slice(0, 10) : "",
      saldo_pendiente: Number(activo.saldo_pendiente),
    });
  };

  const recalcularValoresEdit = (montoVal: number, pctVal: number, seguroVal: number, cuotasVal: number) => {
    const interesVal = Math.round(montoVal * (pctVal / 100) * 100) / 100;
    const total = Math.round((montoVal + interesVal + seguroVal) * 100) / 100;
    const cuota = Math.round((total / (cuotasVal || 1)) * 100) / 100;
    const pagado = Number(activo?.total_pagado ?? 0);
    const saldo = Math.max(0, Math.round((total - pagado) * 100) / 100);
    return { cuota, saldo };
  };

  const fnModificar = useServerFn(modificarCreditoAdmin);
  const fnEliminar = useServerFn(eliminarCreditoAdmin);

  const editCreditoMutation = useMutation({
    mutationFn: () => fnModificar({ data: { ...editCredito, credito_id: activo?.id } }),
    onSuccess: () => {
      toast.success("Préstamo modificado correctamente");
      qc.invalidateQueries({ queryKey: ["cliente", id] });
      qc.invalidateQueries({ queryKey: ["perfil-credit", id] });
      qc.invalidateQueries({ queryKey: ["historial", id] });
      qc.invalidateQueries({ queryKey: ["clientes"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.refetchQueries({ queryKey: ["cliente", id] });
      qc.refetchQueries({ queryKey: ["perfil-credit", id] });
      setOpenEdit(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const deleteCreditoMutation = useMutation({
    mutationFn: () => fnEliminar({ data: activo?.id }),
    onSuccess: () => {
      toast.success("Préstamo eliminado correctamente");
      qc.invalidateQueries({ queryKey: ["cliente", id] });
      qc.invalidateQueries({ queryKey: ["perfil-credit", id] });
      qc.invalidateQueries({ queryKey: ["historial", id] });
      qc.invalidateQueries({ queryKey: ["clientes"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (pathname !== `/clientes/${id}`) return <Outlet />;

  if (isLoading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="size-6 animate-spin text-[var(--jungle)]" />
      </div>
    );
  }

  if (!cliente) {
    return (
      <div className="text-center py-20 space-y-3">
        <p className="text-muted-foreground">Cliente no encontrado</p>
        <Link to="/clientes" className="text-[var(--jungle)] font-semibold underline">
          Volver a clientes
        </Link>
      </div>
    );
  }



  const historicos = creditos
    .filter((c) => c.estado !== "activo")
    .sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
  const today = hoyISO();
  const cobroDetalle = activo ? obtenerAtrasoDetalle(activo, today) : null;
  const atraso = cobroDetalle?.diasAtraso ?? 0;
  const moraMonto = cobroDetalle?.moraMontoCredito ?? 0;
  const telLimpio = (cliente.telefono ?? "").replace(/\D/g, "");

  return (
    <div className="space-y-5 pb-6">
      <div className="flex items-center justify-between">
        <Link to="/clientes" className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" /> Clientes
        </Link>
        <div className="flex gap-1">
          {isAdmin && (
            <Dialog open={reasignOpen} onOpenChange={setReasignOpen}>
              <DialogTrigger asChild>
                <button className="p-2 rounded-lg hover:bg-muted text-[var(--deep)]" aria-label="Reasignar">
                  <ArrowRightLeft className="size-5" />
                </button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Reasignar cliente</DialogTitle>
                  <DialogDescription>
                    Mueve este cliente (y todos sus créditos, pagos y multas) a otro asesor.
                    El historial financiero se conserva.
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs uppercase tracking-wider text-muted-foreground">Asesor destino</Label>
                    <select
                      className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm"
                      value={destinoId}
                      onChange={(e) => setDestinoId(e.target.value)}
                    >
                      <option value="">Selecciona un asesor…</option>
                      {(asesoresDestino ?? [])
                        .filter((a: any) => a.id !== cliente.asesor_id)
                        .map((a: any) => (
                          <option key={a.id} value={a.id}>{a.nombre_completo} — {a.email}</option>
                        ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs uppercase tracking-wider text-muted-foreground">Motivo (opcional)</Label>
                    <Textarea rows={2} value={motivoReasig} onChange={(e) => setMotivoReasig(e.target.value)} />
                  </div>
                </div>
                <DialogFooter>
                  <Button variant="ghost" onClick={() => setReasignOpen(false)}>Cancelar</Button>
                  <Button
                    disabled={!destinoId || reasignMut.isPending}
                    onClick={() => reasignMut.mutate()}
                    className="bg-[var(--jungle)] hover:bg-[var(--jungle)]/90"
                  >
                    {reasignMut.isPending ? <Loader2 className="size-4 animate-spin" /> : "Reasignar"}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          )}
          <Link
            to="/clientes/$id/editar"
            params={{ id }}
            className="p-2 rounded-lg hover:bg-muted text-[var(--deep)]"
            aria-label="Editar"
          >
            <Edit3 className="size-5" />
          </Link>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <button className="p-2 rounded-lg hover:bg-muted text-[var(--danger)]" aria-label="Eliminar">
                <Trash2 className="size-5" />
              </button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>¿Eliminar este cliente?</AlertDialogTitle>
                <AlertDialogDescription>
                  Se ocultará de tu cartera. Si tiene crédito activo, primero deberías liquidarlo.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancelar</AlertDialogCancel>
                <AlertDialogAction
                  onClick={() => eliminar.mutate()}
                  className="bg-[var(--danger)] hover:bg-[var(--danger)]/90"
                >
                  Sí, eliminar
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </div>

      {/* Encabezado */}
      <div className="rounded-2xl bg-gradient-to-br from-[var(--jungle)] to-[var(--jungle)]/80 text-white p-5 shadow-md">
        <div className="text-[10px] font-mono opacity-80">#{cliente.codigo_cliente}</div>
        <h1 className="font-display text-2xl leading-tight mt-1">{cliente.nombre_completo}</h1>
        {cliente.barrio && (
          <div className="text-sm opacity-90 mt-0.5 flex items-center gap-1">
            <MapPin className="size-3.5" /> {cliente.barrio}
          </div>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <span className={`text-[11px] font-semibold rounded-full px-2.5 py-1 ${
            !activo ? "bg-white/20" : (atraso > 0 && moraMonto > 0) ? "bg-[var(--danger)] text-white" : "bg-[var(--success)] text-white"
          }`}>
            {!activo ? "Sin crédito" : (atraso > 0 && moraMonto > 0) ? `Atrasado ${atraso}d` : "Al día"}
          </span>
          {cliente.permitir_quincenal && (
            <span className="text-[11px] font-semibold rounded-full px-2.5 py-1 bg-[var(--gold)] text-[var(--deep)]">
              Quincenal
            </span>
          )}
        </div>
      </div>

      {/* Acciones rápidas de contacto */}
      <div className="grid grid-cols-3 gap-2">
        <AccionContacto
          disabled={!telLimpio}
          href={telLimpio ? `tel:${telLimpio}` : undefined}
          icon={Phone}
          label="Llamar"
        />
        <AccionContacto
          disabled={!telLimpio}
          href={telLimpio ? `https://wa.me/${telLimpio}` : undefined}
          icon={MessageCircle}
          label="WhatsApp"
        />
        <AccionContacto
          disabled={!cliente.direccion}
          href={
            cliente.direccion
              ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(cliente.direccion)}`
              : undefined
          }
          icon={MapPin}
          label="Mapa"
        />
      </div>

      {/* Perfil crediticio */}
      {perfil && perfil.resumen.total_creditos > 0 && (
        <PerfilCrediticio resumen={perfil.resumen} clienteId={id} />
      )}

      {/* Crédito activo */}
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg text-[var(--deep)]">Crédito activo</h2>
          <Link
            to="/clientes/$id/historial"
            params={{ id }}
            className="text-xs font-semibold text-[var(--jungle)] flex items-center gap-1 hover:underline"
          >
            <History className="size-4" /> Ver historial
          </Link>
        </div>
        {activo ? (
          (() => {
            const pagadas = Number(activo.cuotas_pagadas ?? 0);
            return (
              <div className="rounded-2xl bg-card border border-border p-4 space-y-3">
                <div className="flex justify-between items-start">
                  <div>
                    <div className="text-[10px] font-mono text-muted-foreground">
                      #{activo.numero_credito} · <span className="capitalize">{activo.tipo_credito}</span>
                    </div>
                    <div className="text-[11px] uppercase text-muted-foreground mt-1.5">Saldo pendiente</div>
                    <div className="font-display text-3xl font-bold text-[var(--deep)]">
                      {fmtMoneda(activo.saldo_pendiente)}
                    </div>
                  </div>
                  <div className="text-right space-y-1.5 pt-1">
                    <div>
                      <div className="text-[10px] uppercase text-muted-foreground">Prestado</div>
                      <div className="font-semibold text-sm text-[var(--deep)]">{fmtMoneda(activo.monto_prestado)}</div>
                    </div>
                    <div>
                      <div className="text-[10px] uppercase text-muted-foreground">Cuota</div>
                      <div className="font-semibold text-sm">{fmtMoneda(activo.valor_cuota)}</div>
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center text-xs">
                  <Mini label="Pagadas" valor={`${pagadas}/${activo.numero_cuotas}`} />
                  <Mini label="Frecuencia" valor={activo.frecuencia_pago} />
                  <Mini label="Inicio" valor={fmtFecha(activo.fecha_inicio)} />
                </div>
                <div className="flex gap-2 pt-1">
                  <Link to="/clientes/$id/cobrar" params={{ id }} className="flex-1">
                    <Button className="w-full h-11 bg-[var(--jungle)] hover:bg-[var(--jungle)]/90">
                      <DollarSign className="size-4 mr-1" /> Cobrar
                    </Button>
                  </Link>
                  <Link to="/clientes/$id/refinanciar" params={{ id }} className="flex-1">
                    <Button variant="secondary" className="w-full h-11">
                      <RefreshCcw className="size-4 mr-1" /> Prestar más
                    </Button>
                  </Link>
                </div>
                {isAdmin && (
                  <div className="flex gap-2 border-t border-border/60 pt-3">
                    <Dialog open={openEdit} onOpenChange={setOpenEdit}>
                      <DialogTrigger asChild>
                        <Button
                          variant="outline"
                          onClick={openEditDialog}
                          className="flex-1 h-9 border-dashed text-xs"
                        >
                          <Edit3 className="size-3.5 mr-1" /> Editar préstamo
                        </Button>
                      </DialogTrigger>
                      <DialogContent className="max-w-sm rounded-2xl bg-card border border-border text-foreground">
                        <DialogHeader>
                          <DialogTitle>Editar préstamo</DialogTitle>
                          <DialogDescription>Modifica los valores del crédito activo.</DialogDescription>
                        </DialogHeader>
                        <div className="space-y-3 py-2 text-xs">
                          <div className="grid grid-cols-2 gap-2">
                            <div className="space-y-1">
                              <Label>Monto Prestado</Label>
                              <Input
                                type="number"
                                value={editCredito.monto_prestado}
                                onChange={(e) => {
                                  const val = Number(e.target.value);
                                  const { cuota, saldo } = recalcularValoresEdit(val, editCredito.interes_porcentaje, editCredito.seguro_valor, editCredito.numero_cuotas);
                                  setEditCredito(prev => ({ ...prev, monto_prestado: val, valor_cuota: cuota, saldo_pendiente: saldo }));
                                }}
                              />
                            </div>
                            <div className="space-y-1">
                              <Label>Interés (%)</Label>
                              <Input
                                type="number"
                                value={editCredito.interes_porcentaje}
                                onChange={(e) => {
                                  const val = Number(e.target.value);
                                  const { cuota, saldo } = recalcularValoresEdit(editCredito.monto_prestado, val, editCredito.seguro_valor, editCredito.numero_cuotas);
                                  setEditCredito(prev => ({ ...prev, interes_porcentaje: val, valor_cuota: cuota, saldo_pendiente: saldo }));
                                }}
                              />
                            </div>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div className="space-y-1">
                              <Label>Seguro</Label>
                              <Input
                                type="number"
                                value={editCredito.seguro_valor}
                                onChange={(e) => {
                                  const val = Number(e.target.value);
                                  const { cuota, saldo } = recalcularValoresEdit(editCredito.monto_prestado, editCredito.interes_porcentaje, val, editCredito.numero_cuotas);
                                  setEditCredito(prev => ({ ...prev, seguro_valor: val, valor_cuota: cuota, saldo_pendiente: saldo }));
                                }}
                              />
                            </div>
                            <div className="space-y-1">
                              <Label>Valor Cuota</Label>
                              <Input
                                type="number"
                                value={editCredito.valor_cuota}
                                onChange={(e) => setEditCredito(prev => ({ ...prev, valor_cuota: Number(e.target.value) }))}
                              />
                            </div>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div className="space-y-1">
                              <Label>N° Cuotas</Label>
                              <Input
                                type="number"
                                value={editCredito.numero_cuotas}
                                onChange={(e) => {
                                  const val = Number(e.target.value);
                                  const { cuota, saldo } = recalcularValoresEdit(editCredito.monto_prestado, editCredito.interes_porcentaje, editCredito.seguro_valor, val);
                                  setEditCredito(prev => ({ ...prev, numero_cuotas: val, valor_cuota: cuota, saldo_pendiente: saldo }));
                                }}
                              />
                            </div>
                            <div className="space-y-1">
                              <Label>Saldo Pendiente</Label>
                              <Input
                                type="number"
                                value={editCredito.saldo_pendiente}
                                onChange={(e) => setEditCredito(prev => ({ ...prev, saldo_pendiente: Number(e.target.value) }))}
                              />
                            </div>
                          </div>
                          <div className="space-y-1">
                            <Label>Fecha Inicio</Label>
                            <Input
                              type="date"
                              value={editCredito.fecha_inicio}
                              onChange={(e) => setEditCredito(prev => ({ ...prev, fecha_inicio: e.target.value }))}
                            />
                          </div>
                        </div>
                        <DialogFooter className="flex flex-row gap-2">
                          <Button variant="ghost" onClick={() => setOpenEdit(false)} className="flex-1">Cancelar</Button>
                          <Button
                            onClick={() => editCreditoMutation.mutate()}
                            disabled={editCreditoMutation.isPending}
                            className="flex-1 bg-[var(--jungle)] hover:bg-[var(--jungle)]/90 text-white"
                          >
                            {editCreditoMutation.isPending ? <Loader2 className="size-4 animate-spin" /> : "Guardar"}
                          </Button>
                        </DialogFooter>
                      </DialogContent>
                    </Dialog>

                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          variant="outline"
                          className="flex-1 h-9 border-dashed text-xs hover:bg-[var(--danger)]/10 hover:text-[var(--danger)]"
                        >
                          <Trash2 className="size-3.5 mr-1" /> Eliminar préstamo
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent className="rounded-2xl bg-card border border-border text-foreground">
                        <AlertDialogHeader>
                          <AlertDialogTitle>¿Eliminar este préstamo?</AlertDialogTitle>
                          <AlertDialogDescription>
                            Esta acción anulará el préstamo y todos sus abonos asociados en el historial. No se puede deshacer.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancelar</AlertDialogCancel>
                          <AlertDialogAction
                            onClick={() => deleteCreditoMutation.mutate()}
                            className="bg-[var(--danger)] hover:bg-[var(--danger)]/90 text-white"
                          >
                            Eliminar
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                )}
              </div>
            );
          })()
        ) : (
          <div className="rounded-2xl bg-card border border-dashed border-border p-5 text-center space-y-3">
            <p className="text-sm text-muted-foreground">Este cliente no tiene crédito activo.</p>
            <div className="flex flex-col gap-2">
              <Link to="/clientes/$id/credito/nuevo" params={{ id }}>
                <Button className="w-full bg-[var(--gold)] text-[var(--deep)] hover:bg-[var(--gold)]/90 font-semibold">
                  <FilePlus2 className="size-4 mr-1" /> Nuevo Préstamo
                </Button>
              </Link>
              {historicos.some((c) => c.habilitado_refinanciar) && (
                <Link to="/clientes/$id/refinanciar" params={{ id }}>
                  <Button variant="secondary" className="w-full">
                    <RefreshCcw className="size-4 mr-1" /> Refinanciar crédito anterior
                  </Button>
                </Link>
              )}
            </div>
          </div>
        )}
      </section>


      {/* Datos */}
      <section className="space-y-2">
        <h2 className="font-display text-lg text-[var(--deep)]">Datos</h2>
        <div className="rounded-2xl bg-card border border-border divide-y divide-border">
          <Dato icon={Phone} label="Teléfono" valor={cliente.telefono} />
          <Dato icon={IdCard} label="Documento" valor={cliente.documento_identidad} />
          <Dato icon={MapPin} label="Dirección" valor={cliente.direccion} />
          {cliente.profiles?.nombre_completo && (
            <Dato icon={Users} label="Asesor asignado" valor={cliente.profiles.nombre_completo} />
          )}
          <Dato icon={StickyNote} label="Observaciones" valor={cliente.observaciones} />
        </div>
      </section>

      {/* Histórico */}
      {historicos.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-display text-lg text-[var(--deep)]">Histórico ({historicos.length})</h2>
          <div className="space-y-2">
            {historicos.map((c) => (
              <div key={c.id} className="rounded-xl bg-card border border-border p-3 text-sm flex justify-between">
                <div>
                  <div className="font-semibold text-[var(--deep)]">#{c.numero_credito}</div>
                  <div className="text-xs text-muted-foreground">{fmtFecha(c.fecha_inicio)}</div>
                </div>
                <div className="text-right">
                  <div className="text-[11px] text-muted-foreground capitalize">{c.estado}</div>
                  <div className="font-semibold">{fmtMoneda(c.total_a_cobrar)}</div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function AccionContacto({ icon: Icon, label, href, disabled }: { icon: any; label: string; href?: string; disabled?: boolean }) {
  const cls = "flex flex-col items-center justify-center gap-1 h-16 rounded-xl text-xs font-semibold transition";
  if (disabled || !href) {
    return (
      <div className={`${cls} bg-muted text-muted-foreground/50`}>
        <Icon className="size-5" />
        {label}
      </div>
    );
  }
  return (
    <a href={href} target={href.startsWith("http") ? "_blank" : undefined} rel="noreferrer" className={`${cls} bg-card border border-border text-[var(--deep)] hover:bg-muted`}>
      <Icon className="size-5 text-[var(--jungle)]" />
      {label}
    </a>
  );
}

function Mini({ label, valor }: { label: string; valor: React.ReactNode }) {
  return (
    <div className="rounded-lg bg-muted/40 p-2">
      <div className="text-[10px] uppercase text-muted-foreground">{label}</div>
      <div className="font-semibold text-[var(--deep)] truncate">{valor}</div>
    </div>
  );
}

function Dato({ icon: Icon, label, valor }: { icon: any; label: string; valor?: string | null }) {
  return (
    <div className="flex gap-3 p-3 items-start">
      <Icon className="size-4 text-muted-foreground mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="text-[10px] uppercase text-muted-foreground tracking-wider">{label}</div>
        <div className="text-sm text-[var(--deep)] break-words">{valor || <span className="text-muted-foreground/60">—</span>}</div>
      </div>
    </div>
  );
}

function PerfilCrediticio({ resumen, clienteId }: { resumen: any; clienteId: string }) {
  const score = Number(resumen.score ?? 0);
  const nivel = resumen.nivel as "excelente" | "bueno" | "regular" | "malo";
  const color =
    nivel === "excelente" ? "var(--success)" :
    nivel === "bueno" ? "var(--jungle)" :
    nivel === "regular" ? "var(--gold)" : "var(--danger)";
  const label =
    nivel === "excelente" ? "Excelente" :
    nivel === "bueno" ? "Bueno" :
    nivel === "regular" ? "Regular" : "En riesgo";
  const ratioCobrado = resumen.total_prestado > 0
    ? Math.round((resumen.total_cobrado / resumen.total_prestado) * 100)
    : 0;

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-lg text-[var(--deep)]">Perfil crediticio</h2>
        <Link
          to="/clientes/$id/historial"
          params={{ id: clienteId }}
          className="text-xs font-semibold text-[var(--jungle)] flex items-center gap-1 hover:underline"
        >
          <History className="size-4" /> Ver historial
        </Link>
      </div>
      <div className="rounded-2xl bg-card border border-border p-4 space-y-3">
        <div className="flex items-center gap-4">
          <div
            className="size-20 rounded-full flex items-center justify-center text-white font-display text-2xl font-bold shrink-0"
            style={{ backgroundColor: color }}
          >
            {score}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] uppercase text-muted-foreground tracking-wider">Score</div>
            <div className="font-display text-xl text-[var(--deep)] leading-tight">{label}</div>
            <div className="text-xs text-muted-foreground mt-0.5">
              {resumen.cuotas_pagadas}/{resumen.cuotas_esperadas} cuotas cumplidas
              {resumen.dias_atraso_actual > 0 && ` · ${resumen.dias_atraso_actual}d atraso`}
            </div>
          </div>
        </div>

        <div>
          <div className="flex justify-between text-[11px] text-muted-foreground mb-1">
            <span>Recuperado del capital prestado</span>
            <span className="font-semibold text-[var(--deep)]">{ratioCobrado}%</span>
          </div>
          <Progress value={Math.min(100, ratioCobrado)} className="h-2" />
        </div>

        <div className="grid grid-cols-3 gap-2 pt-1">
          <MiniStat label="Créditos" valor={String(resumen.total_creditos)} />
          <MiniStat label="Cerrados" valor={String(resumen.creditos_cerrados)} />
          <MiniStat label="Refis" valor={String(resumen.total_refinanciaciones)} />
          <MiniStat label="Prestado" valor={fmtMoneda(resumen.total_prestado)} />
          <MiniStat label="Cobrado" valor={fmtMoneda(resumen.total_cobrado)} />
          <MiniStat label="Multas" valor={fmtMoneda(resumen.total_multas)} />
        </div>
      </div>
    </section>
  );
}

function MiniStat({ label, valor }: { label: string; valor: string }) {
  return (
    <div className="rounded-lg bg-muted/40 p-2">
      <div className="text-[10px] uppercase text-muted-foreground">{label}</div>
      <div className="font-semibold text-[var(--deep)] text-xs truncate">{valor}</div>
    </div>
  );
}
