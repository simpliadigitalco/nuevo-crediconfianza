import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { fmtMoneda } from "@/lib/format";
import { hoyISO } from "@/lib/cobros";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Loader2, Plus, Receipt, Trash2 } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_app/gastos")({
  component: GastosPage,
  head: () => ({ meta: [{ title: "Gastos — CrediConfianza" }] }),
});

const CATEGORIAS = [
  { value: "operativo", label: "Operativo" },
  { value: "transporte", label: "Transporte" },
  { value: "alimentacion", label: "Alimentación" },
  { value: "comunicacion", label: "Comunicación" },
  { value: "otros", label: "Otros" },
];

function GastosPage() {
  const { user, isAdmin } = useAuth();
  const qc = useQueryClient();
  const [fecha, setFecha] = useState<string>(hoyISO());
  const [descripcion, setDescripcion] = useState("");
  const [monto, setMonto] = useState("");
  const [categoria, setCategoria] = useState("operativo");

  const { data, isLoading } = useQuery({
    queryKey: ["gastos", user?.id, fecha],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("gastos")
        .select("*")
        .eq("fecha_gasto", fecha)
        .not("categoria", "in", '("deposito","retiro")')
        .order("created_at", { ascending: false });
      if (error) throw error;
      const rows = isAdmin ? (data ?? []) : (data ?? []).filter((g: any) => g.asesor_id === user!.id);
      if (!isAdmin) return rows;
      const asesorIds = Array.from(new Set(rows.map((g: any) => g.asesor_id).filter(Boolean)));
      const { data: perfiles } = asesorIds.length
        ? await supabase.from("profiles").select("id,nombre_completo").in("id", asesorIds)
        : { data: [] as any[] };
      return rows.map((g: any) => ({
        ...g,
        asesor_nombre: (perfiles ?? []).find((p: any) => p.id === g.asesor_id)?.nombre_completo ?? "Asesor",
      }));
    },
    enabled: !!user,
  });

  const total = (data ?? []).reduce((s: number, g: any) => s + Number(g.monto), 0);

  const mut = useMutation({
    mutationFn: async () => {
      if (!user) throw new Error("Sesión expirada");
      const m = Number(monto);
      if (!descripcion.trim()) throw new Error("Descripción requerida");
      if (!m || m <= 0) throw new Error("Monto inválido");
      const payload = {
        asesor_id: user.id,
        created_by: user.id,
        descripcion: descripcion.trim(),
        monto: m,
        categoria,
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
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["gastos"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.invalidateQueries({ queryKey: ["cierre"] });
      setDescripcion("");
      setMonto("");
      toast.success(r?.offline ? "Guardado offline. Se subirá al recuperar conexión." : "Gasto registrado");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const borrar = useMutation({
    mutationFn: async (id: string) => {
      if (!isAdmin) throw new Error("Solo el administrador puede borrar gastos");
      const { error } = await supabase.from("gastos").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["gastos"] });
      qc.invalidateQueries({ queryKey: ["cierre"] });
      qc.invalidateQueries({ queryKey: ["admin-overview"] });
      toast.success("Gasto eliminado");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="space-y-5 pb-6">
      <div className="flex items-center gap-2">
        <Link to="/mas" className="p-2 -ml-2 rounded-lg hover:bg-muted">
          <ArrowLeft className="size-5" />
        </Link>
        <div>
          <h1 className="font-display text-2xl text-[var(--deep)] leading-tight">Gastos</h1>
          <p className="text-xs text-muted-foreground">Operación diaria del asesor</p>
        </div>
      </div>

      {/* Selector fecha + total */}
      <div className="rounded-2xl bg-gradient-to-br from-[var(--deep)] to-[var(--jungle)] text-white p-5 shadow-md">
        <div className="text-[11px] uppercase opacity-80">Total del día</div>
        <div className="font-display text-3xl font-bold">{fmtMoneda(total)}</div>
        <Input
          type="date"
          value={fecha}
          max={hoyISO()}
          onChange={(e) => setFecha(e.target.value)}
          className="h-10 mt-3 bg-white/10 border-white/20 text-white"
        />
      </div>

      {/* Formulario nuevo */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          mut.mutate();
        }}
        className="rounded-2xl bg-card border border-border p-4 space-y-3"
      >
        <div className="space-y-1.5">
          <Label className="text-xs uppercase tracking-wider text-muted-foreground">Descripción</Label>
          <Input
            value={descripcion}
            onChange={(e) => setDescripcion(e.target.value)}
            placeholder="Almuerzo, mototaxi, etc."
            className="h-11"
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1.5">
            <Label className="text-xs uppercase tracking-wider text-muted-foreground">Monto (S/)</Label>
            <Input
              inputMode="decimal"
              value={monto}
              onChange={(e) => setMonto(e.target.value)}
              placeholder="0.00"
              className="h-11 font-semibold"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs uppercase tracking-wider text-muted-foreground">Categoría</Label>
            <select
              value={categoria}
              onChange={(e) => setCategoria(e.target.value)}
              className="w-full h-11 rounded-md border border-input bg-background px-3 text-sm"
            >
              {CATEGORIAS.map((c) => (
                <option key={c.value} value={c.value}>{c.label}</option>
              ))}
            </select>
          </div>
        </div>
        <Button
          type="submit"
          disabled={mut.isPending}
          className="w-full h-12 bg-[var(--jungle)] hover:bg-[var(--jungle)]/90"
        >
          {mut.isPending ? (
            <Loader2 className="size-5 animate-spin" />
          ) : (
            <>
              <Plus className="size-5 mr-2" /> Registrar gasto
            </>
          )}
        </Button>
      </form>

      {/* Lista */}
      {isLoading ? (
        <div className="flex justify-center py-6">
          <Loader2 className="size-6 animate-spin text-[var(--jungle)]" />
        </div>
      ) : (data ?? []).length === 0 ? (
        <div className="rounded-2xl bg-card p-8 text-center border border-dashed border-border">
          <Receipt className="size-10 mx-auto text-muted-foreground/50 mb-2" />
          <div className="font-semibold text-[var(--deep)]">Sin gastos registrados</div>
          <p className="text-sm text-muted-foreground mt-1">
            Anota los gastos del día para tener un cierre exacto.
          </p>
        </div>
      ) : (
        <ul className="space-y-2">
          {(data ?? []).map((g: any) => (
            <li
              key={g.id}
              className="rounded-xl border border-border bg-card p-3 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="font-semibold text-[var(--deep)] truncate">{g.descripcion}</div>
                <div className="text-[11px] text-muted-foreground capitalize">
                  {g.categoria}{isAdmin && g.asesor_nombre ? ` · ${g.asesor_nombre}` : ""}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <div className="font-display text-lg font-bold text-[var(--danger)] tabular-nums">
                  − {fmtMoneda(g.monto)}
                </div>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => borrar.mutate(g.id)}
                    disabled={borrar.isPending}
                    className="size-9 rounded-lg border border-[var(--danger)]/30 text-[var(--danger)] grid place-items-center hover:bg-[var(--danger)]/10"
                    aria-label="Borrar gasto"
                  >
                    <Trash2 className="size-4" />
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
