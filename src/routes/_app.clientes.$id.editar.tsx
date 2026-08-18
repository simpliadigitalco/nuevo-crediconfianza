import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { clienteSchema, limpiar, type ClienteForm } from "@/lib/clientes";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Loader2, Save } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_app/clientes/$id/editar")({
  component: EditarClientePage,
  head: () => ({ meta: [{ title: "Editar cliente — CrediConfianza" }] }),
});

function EditarClientePage() {
  const { id } = Route.useParams();
  const { user, isAdmin } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();

  const { data: cliente, isLoading } = useQuery({
    queryKey: ["cliente", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("clientes")
        .select("*")
        .eq("id", id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const [form, setForm] = useState<ClienteForm>({
    nombre_completo: "",
    telefono: "",
    documento_identidad: "",
    direccion: "",
    barrio: "",
    observaciones: "",
    permitir_quincenal: false,
    asesor_id: "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});

  const { data: asesores = [] } = useQuery({
    queryKey: ["admin-all-asesores"],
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

  useEffect(() => {
    if (cliente) {
      setForm({
        nombre_completo: cliente.nombre_completo ?? "",
        telefono: cliente.telefono ?? "",
        documento_identidad: cliente.documento_identidad ?? "",
        direccion: cliente.direccion ?? "",
        barrio: cliente.barrio ?? "",
        observaciones: cliente.observaciones ?? "",
        permitir_quincenal: !!cliente.permitir_quincenal,
        asesor_id: cliente.asesor_id ?? "",
      });
    }
  }, [cliente]);

  const set = <K extends keyof ClienteForm>(k: K, v: ClienteForm[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const mut = useMutation({
    mutationFn: async (data: ClienteForm) => {
      const payload = limpiar({ ...data, updated_by: user?.id });
      const { error } = await supabase
        .from("clientes")
        .update(payload as never)
        .eq("id", id);
      if (error) throw error;

      if (data.asesor_id) {
        const { error: credError } = await supabase
          .from("creditos")
          .update({ asesor_id: data.asesor_id } as never)
          .eq("cliente_id", id)
          .is("deleted_at", null);
        if (credError) throw credError;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["cliente", id] });
      qc.invalidateQueries({ queryKey: ["clientes"] });
      toast.success("Cambios guardados");
      nav({ to: "/clientes/$id", params: { id } });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const res = clienteSchema.safeParse(form);
    if (!res.success) {
      const errs: Record<string, string> = {};
      res.error.issues.forEach((i) => (errs[i.path[0] as string] = i.message));
      setErrors(errs);
      return;
    }
    setErrors({});
    mut.mutate(res.data);
  }

  if (isLoading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="size-6 animate-spin text-[var(--jungle)]" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2">
        <Link to="/clientes/$id" params={{ id }} className="p-2 -ml-2 rounded-lg hover:bg-muted">
          <ArrowLeft className="size-5" />
        </Link>
        <div>
          <h1 className="font-display text-2xl text-[var(--deep)] leading-tight">Editar cliente</h1>
          <p className="text-xs text-muted-foreground">#{cliente?.codigo_cliente}</p>
        </div>
      </div>

      <form onSubmit={onSubmit} className="space-y-4">
        <div className="rounded-2xl bg-card border border-border p-4 space-y-4">
          <Campo label="Nombre completo *" error={errors.nombre_completo}>
            <Input value={form.nombre_completo} onChange={(e) => set("nombre_completo", e.target.value)} className="h-12" />
          </Campo>
          <div className="grid grid-cols-2 gap-3">
            <Campo label="Teléfono" error={errors.telefono}>
              <Input inputMode="tel" value={form.telefono ?? ""} onChange={(e) => set("telefono", e.target.value)} className="h-12" />
            </Campo>
            <Campo label="Documento" error={errors.documento_identidad}>
              <Input value={form.documento_identidad ?? ""} onChange={(e) => set("documento_identidad", e.target.value)} className="h-12" />
            </Campo>
          </div>
          <Campo label="Dirección" error={errors.direccion}>
            <Input value={form.direccion ?? ""} onChange={(e) => set("direccion", e.target.value)} className="h-12" />
          </Campo>
          <Campo label="Barrio / Zona" error={errors.barrio}>
            <Input value={form.barrio ?? ""} onChange={(e) => set("barrio", e.target.value)} className="h-12" />
          </Campo>
          <Campo label="Observaciones" error={errors.observaciones}>
            <Textarea value={form.observaciones ?? ""} onChange={(e) => set("observaciones", e.target.value)} rows={3} />
          </Campo>
          <div className="flex items-center justify-between rounded-xl border border-border p-3">
            <div>
              <div className="font-medium text-[var(--deep)] text-sm">Permitir pago quincenal</div>
              <p className="text-xs text-muted-foreground">Habilita esta frecuencia para el cliente</p>
            </div>
            <Switch
              disabled={!isAdmin}
              checked={!!form.permitir_quincenal}
              onCheckedChange={(v) => set("permitir_quincenal", v)}
            />
          </div>

          {isAdmin && (
            <Campo label="Asesor asignado (Transferir cliente)">
              <select
                value={form.asesor_id}
                onChange={(e) => set("asesor_id", e.target.value)}
                className="w-full h-12 rounded-xl border border-input bg-background px-3 text-sm font-medium"
              >
                <option value="">Seleccionar asesor...</option>
                {asesores.map((a: any) => (
                  <option key={a.id} value={a.id}>
                    {a.nombre_completo}
                  </option>
                ))}
              </select>
            </Campo>
          )}
        </div>

        <Button type="submit" disabled={mut.isPending} className="w-full h-14 text-base font-semibold bg-[var(--jungle)] hover:bg-[var(--jungle)]/90">
          {mut.isPending ? <Loader2 className="size-5 animate-spin" /> : (<><Save className="size-5 mr-2" /> Guardar cambios</>)}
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
