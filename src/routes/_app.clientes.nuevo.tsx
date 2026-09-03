import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { clienteSchema, generarCodigoCliente, limpiar, type ClienteForm } from "@/lib/clientes";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Loader2, UserPlus, AlertTriangle, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { enqueue } from "@/lib/sync-queue";
import { verificarDocumento } from "@/lib/reportes-clientes.functions";

interface DocDuplicado {
  cliente_id: string;
  nombre_completo: string;
  codigo_cliente: string | null;
  asesor_nombre: string;
  es_de_mi_cartera: boolean;
}

export const Route = createFileRoute("/_app/clientes/nuevo")({
  component: NuevoClientePage,
  head: () => ({ meta: [{ title: "Nuevo cliente — CrediConfianza" }] }),
});

function NuevoClientePage() {
  const { user, isAdmin } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();

  const [form, setForm] = useState<ClienteForm>({
    codigo_cliente: generarCodigoCliente(),
    nombre_completo: "",
    telefono: "",
    documento_identidad: "",
    direccion: "",
    barrio: "",
    observaciones: "",
    permitir_quincenal: false,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Verificación de documento duplicado. Corre en el servidor porque por RLS el
  // asesor no puede leer clientes de otros asesores: desde el navegador nunca
  // detectaría el duplicado más importante, el que ya está en otra cartera.
  const [dup, setDup] = useState<DocDuplicado | null>(null);
  const [verificando, setVerificando] = useState(false);
  const [docVerificado, setDocVerificado] = useState<string | null>(null);

  async function chequearDocumento(doc: string): Promise<DocDuplicado | null> {
    const d = (doc ?? "").trim();
    if (d.length < 4) {
      setDup(null);
      setDocVerificado(null);
      return null;
    }
    setVerificando(true);
    try {
      const r = (await verificarDocumento({ data: { documento: d } })) as any;
      const hallado = r?.existe ? (r as DocDuplicado) : null;
      setDup(hallado);
      setDocVerificado(d);
      return hallado;
    } catch {
      // Sin conexión o error puntual: no bloqueamos el registro. La restricción
      // UNIQUE de la base sigue siendo la última defensa contra duplicados.
      setDup(null);
      setDocVerificado(null);
      return null;
    } finally {
      setVerificando(false);
    }
  }

  const set = <K extends keyof ClienteForm>(k: K, v: ClienteForm[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const mut = useMutation({
    mutationFn: async (data: ClienteForm) => {
      if (!user) throw new Error("Sesión expirada");
      const payload = limpiar({
        ...data,
        codigo_cliente: data.codigo_cliente?.trim() || generarCodigoCliente(),
        asesor_id: user.id,
        creado_por_usuario_id: user.id,
        created_by: user.id,
        updated_by: user.id,
      });
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        await enqueue({ kind: "cliente", payload });
        return { id: crypto.randomUUID(), offline: true };
      }
      const { data: row, error } = await supabase
        .from("clientes")
        .insert(payload as never)
        .select("id")
        .single();
      if (error) throw error;
      return { ...row, offline: false };
    },
    onSuccess: (row) => {
      qc.invalidateQueries({ queryKey: ["clientes"] });
      toast.success(row?.offline ? "Cliente guardado offline" : "Cliente creado correctamente");
      if (row?.offline) nav({ to: "/clientes" });
      else nav({ to: "/clientes/$id", params: { id: row!.id } });
    },
    onError: (e: Error) => {
      // La BD tiene UNIQUE sobre documento_identidad y codigo_cliente. Sin esto
      // el asesor veía el error crudo de Postgres, incomprensible.
      const msg = e?.message ?? "";
      if (/duplicate key|unique constraint|23505/i.test(msg)) {
        if (/documento_identidad/i.test(msg)) {
          toast.error("Ese documento ya está registrado. El cliente no es nuevo.");
        } else if (/codigo_cliente/i.test(msg)) {
          toast.error("Ese código de cliente ya existe. Genera uno distinto.");
        } else {
          toast.error("Ya existe un cliente con esos datos.");
        }
        return;
      }
      toast.error(msg || "No se pudo registrar");
    },
  });

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const res = clienteSchema.safeParse(form);
    if (!res.success) {
      const errs: Record<string, string> = {};
      res.error.issues.forEach((i) => (errs[i.path[0] as string] = i.message));
      setErrors(errs);
      toast.error("Revisa los campos marcados");
      return;
    }
    setErrors({});

    // Verificación final antes de guardar, por si el campo nunca perdió el foco.
    const doc = (res.data.documento_identidad ?? "").trim();
    const existente = doc === docVerificado ? dup : await chequearDocumento(doc);
    if (existente) {
      toast.error(
        "Ese documento ya pertenece a " +
          existente.nombre_completo +
          " (asesor: " +
          existente.asesor_nombre +
          "). No es un cliente nuevo.",
      );
      return;
    }

    mut.mutate(res.data);
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2">
        <Link to="/clientes" className="p-2 -ml-2 rounded-lg hover:bg-muted">
          <ArrowLeft className="size-5" />
        </Link>
        <div>
          <h1 className="font-display text-2xl text-[var(--deep)] leading-tight">Registrar Cliente</h1>
          <p className="text-xs text-muted-foreground">Registra al cliente en tu cartera</p>
        </div>
      </div>

      <form onSubmit={onSubmit} className="space-y-4">
        <div className="rounded-2xl bg-card border border-border p-4 space-y-4">
          <Campo label="Código cliente *" error={errors.codigo_cliente}>
            <Input
              value={form.codigo_cliente ?? ""}
              onChange={(e) => set("codigo_cliente", e.target.value)}
              className="h-12 font-mono"
            />
          </Campo>

          <Campo label="Nombre completo *" error={errors.nombre_completo}>
            <Input
              value={form.nombre_completo}
              onChange={(e) => set("nombre_completo", e.target.value)}
              placeholder="Ej. Juan Pérez Quispe"
              className="h-12"
              autoFocus
            />
          </Campo>

          <div className="grid grid-cols-2 gap-3">
            <Campo label="Teléfono *" error={errors.telefono}>
              <Input
                inputMode="tel"
                value={form.telefono ?? ""}
                onChange={(e) => set("telefono", e.target.value)}
                placeholder="999 999 999"
                className="h-12"
              />
            </Campo>
            <Campo label="Documento identidad *" error={errors.documento_identidad}>
              <Input
                value={form.documento_identidad ?? ""}
                onChange={(e) => {
                  set("documento_identidad", e.target.value);
                  if (dup) setDup(null);
                  setDocVerificado(null);
                }}
                onBlur={(e) => void chequearDocumento(e.target.value)}
                placeholder="DNI / CE"
                className={
                  "h-12 " +
                  (dup ? "border-[var(--danger)] focus-visible:ring-[var(--danger)]" : "")
                }
              />
            </Campo>
          </div>

          {verificando && (
            <p className="text-xs text-muted-foreground flex items-center gap-1.5">
              <Loader2 className="size-3 animate-spin" /> Verificando documento…
            </p>
          )}

          {dup && (
            <div className="rounded-xl bg-[var(--danger)]/10 border border-[var(--danger)]/30 p-3 flex items-start gap-2.5">
              <AlertTriangle className="size-4 text-[var(--danger)] shrink-0 mt-0.5" />
              <div className="text-sm min-w-0">
                <div className="font-semibold text-[var(--danger)]">Este cliente ya existe</div>
                <p className="text-muted-foreground mt-0.5">
                  <span className="font-medium text-foreground">{dup.nombre_completo}</span>
                  {dup.codigo_cliente ? " · #" + dup.codigo_cliente : ""}
                  <br />
                  Asesor: <span className="font-medium text-foreground">{dup.asesor_nombre}</span>
                  {dup.es_de_mi_cartera ? " (tu cartera)" : ""}
                </p>
                <p className="text-xs text-muted-foreground mt-1.5">
                  No cuenta como cliente nuevo. Si necesita otro crédito, usa “Nuevo
                  préstamo” sobre el registro que ya existe.
                </p>
                {dup.es_de_mi_cartera && (
                  <Link
                    to="/clientes/$id"
                    params={{ id: dup.cliente_id }}
                    className="inline-flex mt-2 text-xs font-semibold text-[var(--jungle)] underline"
                  >
                    Ver ficha del cliente
                  </Link>
                )}
              </div>
            </div>
          )}

          {!dup && !verificando && docVerificado && (
            <p className="text-xs text-[var(--success)] flex items-center gap-1.5">
              <CheckCircle2 className="size-3.5" /> Documento libre — es un cliente nuevo.
            </p>
          )}

          <Campo label="Dirección *" error={errors.direccion}>
            <Input
              value={form.direccion ?? ""}
              onChange={(e) => set("direccion", e.target.value)}
              placeholder="Calle, número, referencia"
              className="h-12"
            />
          </Campo>

          <Campo label="Barrio / Zona" error={errors.barrio}>
            <Input
              value={form.barrio ?? ""}
              onChange={(e) => set("barrio", e.target.value)}
              placeholder="Ej. San Juan"
              className="h-12"
            />
          </Campo>

          <Campo label="Observaciones" error={errors.observaciones}>
            <Textarea
              value={form.observaciones ?? ""}
              onChange={(e) => set("observaciones", e.target.value)}
              placeholder="Notas, referencias, contacto alterno…"
              rows={3}
            />
          </Campo>

          <div className="flex items-center justify-between rounded-xl border border-border p-3">
            <div>
              <div className="font-medium text-[var(--deep)] text-sm">Permitir pago quincenal</div>
              <p className="text-xs text-muted-foreground">Habilita frecuencia quincenal para este cliente</p>
            </div>
            <Switch
              disabled={!isAdmin}
              checked={!!form.permitir_quincenal}
              onCheckedChange={(v) => set("permitir_quincenal", v)}
            />
          </div>
        </div>

        <Button
          type="submit"
          disabled={mut.isPending || verificando || !!dup}
          className="w-full h-14 text-base font-semibold bg-[var(--jungle)] hover:bg-[var(--jungle)]/90 disabled:opacity-60"
        >
          {mut.isPending ? (
            <Loader2 className="size-5 animate-spin" />
          ) : (
            <>
              <UserPlus className="size-5 mr-2" />
              Guardar Cliente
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
