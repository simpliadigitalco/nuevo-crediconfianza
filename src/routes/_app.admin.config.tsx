import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { ArrowLeft, Loader2, Save, Settings as SettingsIcon } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_app/admin/config")({
  component: AdminConfigPage,
  head: () => ({ meta: [{ title: "Configuración — CrediConfianza" }] }),
});

interface CfgForm {
  interes_default: string;
  interes_minimo: string;
  interes_maximo: string;
  plazo_diario_default: string;
  plazo_diario_min: string;
  plazo_diario_max: string;
  semanas_default: string;
  quincenal_habilitado: boolean;
  multa_suma_saldo: boolean;
}

function AdminConfigPage() {
  const { isAdmin, loading } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [form, setForm] = useState<CfgForm | null>(null);

  useEffect(() => {
    if (!loading && !isAdmin) nav({ to: "/dashboard" });
  }, [isAdmin, loading, nav]);

  const { data, isLoading } = useQuery({
    queryKey: ["cfg-global"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("configuracion_global")
        .select("*")
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    enabled: isAdmin,
  });

  useEffect(() => {
    if (data && !form) {
      setForm({
        interes_default: String(data.interes_default ?? 20),
        interes_minimo: String(data.interes_minimo ?? 15),
        interes_maximo: String(data.interes_maximo ?? 25),
        plazo_diario_default: String(data.plazo_diario_default ?? 20),
        plazo_diario_min: String(data.plazo_diario_min ?? 20),
        plazo_diario_max: String(data.plazo_diario_max ?? 24),
        semanas_default: String(data.semanas_default ?? 4),
        quincenal_habilitado: !!data.quincenal_habilitado,
        multa_suma_saldo: !!data.multa_suma_saldo,
      });
    }
  }, [data, form]);

  const set = <K extends keyof CfgForm>(k: K, v: CfgForm[K]) =>
    setForm((f) => (f ? { ...f, [k]: v } : f));

  const mut = useMutation({
    mutationFn: async () => {
      if (!form || !data) throw new Error("Sin datos");
      const payload = {
        interes_default: Number(form.interes_default),
        interes_minimo: Number(form.interes_minimo),
        interes_maximo: Number(form.interes_maximo),
        plazo_diario_default: Number(form.plazo_diario_default),
        plazo_diario_min: Number(form.plazo_diario_min),
        plazo_diario_max: Number(form.plazo_diario_max),
        semanas_default: Number(form.semanas_default),
        quincenal_habilitado: form.quincenal_habilitado,
        multa_suma_saldo: form.multa_suma_saldo,
      };
      // Validaciones básicas
      if (payload.interes_minimo > payload.interes_maximo) {
        throw new Error("Interés mínimo no puede ser mayor que el máximo");
      }
      if (payload.plazo_diario_min > payload.plazo_diario_max) {
        throw new Error("Plazo mínimo no puede ser mayor que el máximo");
      }

      const { error } = await supabase
        .from("configuracion_global")
        .update(payload as never)
        .eq("id", data.id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["cfg-global"] });
      toast.success("Configuración actualizada");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (loading || !isAdmin || isLoading || !form) {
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
          <h1 className="font-display text-2xl text-[var(--deep)] leading-tight">Configuración</h1>
          <p className="text-xs text-muted-foreground">Parámetros globales del negocio</p>
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          mut.mutate();
        }}
        className="space-y-5"
      >
        {/* Interés */}
        <section className="rounded-2xl bg-card border border-border p-4 space-y-3">
          <div className="flex items-center gap-2">
            <SettingsIcon className="size-4 text-[var(--gold)]" />
            <h2 className="font-display text-base text-[var(--deep)]">Interés (%)</h2>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Campo label="Mínimo">
              <Input
                inputMode="decimal"
                value={form.interes_minimo}
                onChange={(e) => set("interes_minimo", e.target.value)}
                className="h-11"
              />
            </Campo>
            <Campo label="Default">
              <Input
                inputMode="decimal"
                value={form.interes_default}
                onChange={(e) => set("interes_default", e.target.value)}
                className="h-11 font-semibold"
              />
            </Campo>
            <Campo label="Máximo">
              <Input
                inputMode="decimal"
                value={form.interes_maximo}
                onChange={(e) => set("interes_maximo", e.target.value)}
                className="h-11"
              />
            </Campo>
          </div>
        </section>

        {/* Plazo diario */}
        <section className="rounded-2xl bg-card border border-border p-4 space-y-3">
          <div className="flex items-center gap-2">
            <SettingsIcon className="size-4 text-[var(--gold)]" />
            <h2 className="font-display text-base text-[var(--deep)]">Plazo diario (cuotas)</h2>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Campo label="Mínimo">
              <Input
                inputMode="numeric"
                value={form.plazo_diario_min}
                onChange={(e) => set("plazo_diario_min", e.target.value)}
                className="h-11"
              />
            </Campo>
            <Campo label="Default">
              <Input
                inputMode="numeric"
                value={form.plazo_diario_default}
                onChange={(e) => set("plazo_diario_default", e.target.value)}
                className="h-11 font-semibold"
              />
            </Campo>
            <Campo label="Máximo">
              <Input
                inputMode="numeric"
                value={form.plazo_diario_max}
                onChange={(e) => set("plazo_diario_max", e.target.value)}
                className="h-11"
              />
            </Campo>
          </div>
        </section>

        {/* Otras frecuencias */}
        <section className="rounded-2xl bg-card border border-border p-4 space-y-3">
          <div className="flex items-center gap-2">
            <SettingsIcon className="size-4 text-[var(--gold)]" />
            <h2 className="font-display text-base text-[var(--deep)]">Otras frecuencias</h2>
          </div>
          <Campo label="Semanas por defecto (semanal)">
            <Input
              inputMode="numeric"
              value={form.semanas_default}
              onChange={(e) => set("semanas_default", e.target.value)}
              className="h-11"
            />
          </Campo>

          <Toggle
            label="Habilitar frecuencia quincenal"
            descripcion="Permitir que los asesores ofrezcan pagos cada 15 días"
            value={form.quincenal_habilitado}
            onChange={(v) => set("quincenal_habilitado", v)}
          />
        </section>

        {/* Reglas */}
        <section className="rounded-2xl bg-card border border-border p-4 space-y-3">
          <div className="flex items-center gap-2">
            <SettingsIcon className="size-4 text-[var(--gold)]" />
            <h2 className="font-display text-base text-[var(--deep)]">Reglas de mora</h2>
          </div>
          <Toggle
            label="Sumar multas al saldo del crédito"
            descripcion="Las multas no pagadas incrementan el saldo pendiente"
            value={form.multa_suma_saldo}
            onChange={(v) => set("multa_suma_saldo", v)}
          />
        </section>

        <Button
          type="submit"
          disabled={mut.isPending}
          className="w-full h-14 text-base font-semibold bg-[var(--gold)] text-[var(--deep)] hover:bg-[var(--gold)]/90"
        >
          {mut.isPending ? (
            <Loader2 className="size-5 animate-spin" />
          ) : (
            <>
              <Save className="size-5 mr-2" /> Guardar configuración
            </>
          )}
        </Button>
      </form>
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

function Toggle({
  label, descripcion, value, onChange,
}: {
  label: string; descripcion?: string; value: boolean; onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-3 py-1">
      <div className="min-w-0">
        <div className="text-sm font-medium text-[var(--deep)]">{label}</div>
        {descripcion && <div className="text-[11px] text-muted-foreground">{descripcion}</div>}
      </div>
      <Switch checked={value} onCheckedChange={onChange} />
    </div>
  );
}
