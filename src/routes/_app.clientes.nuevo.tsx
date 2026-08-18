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
import { ArrowLeft, Loader2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { enqueue } from "@/lib/sync-queue";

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
    onError: (e: Error) => toast.error(e.message ?? "No se pudo registrar"),
  });

  function onSubmit(e: React.FormEvent) {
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
                onChange={(e) => set("documento_identidad", e.target.value)}
                placeholder="DNI / CE"
                className="h-12"
              />
            </Campo>
          </div>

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
          disabled={mut.isPending}
          className="w-full h-14 text-base font-semibold bg-[var(--jungle)] hover:bg-[var(--jungle)]/90"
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
