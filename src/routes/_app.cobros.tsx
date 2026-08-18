import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { fmtMoneda } from "@/lib/format";
import { LABEL_METODO, hoyISO, type MetodoPago } from "@/lib/cobros";
import { Banknote, Loader2, ChevronRight, CheckCircle2 } from "lucide-react";
import { ExportExcelButton } from "@/components/ExportExcelButton";


export const Route = createFileRoute("/_app/cobros")({
  component: CobrosDelDiaPage,
  head: () => ({ meta: [{ title: "Cobros del día — CrediConfianza" }] }),
});

function CobrosDelDiaPage() {
  const { user } = useAuth();
  const today = hoyISO();

  const { data, isLoading } = useQuery({
    queryKey: ["cobros-dia", user?.id, today],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("pagos")
        .select("id, monto_abono, metodo_pago, hora_pago, anulado, cliente_id, clientes!inner(nombre_completo, codigo_cliente)")
        .eq("asesor_id", user!.id)
        .eq("fecha_pago", today)
        .order("hora_pago", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!user,
  });

  const total = (data ?? [])
    .filter((p: any) => !p.anulado)
    .reduce((s: number, p: any) => s + Number(p.monto_abono), 0);

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl text-[var(--deep)]">Cobros del día</h1>
          <p className="text-xs text-muted-foreground">{(data ?? []).length} registros · hoy</p>
        </div>
        <ExportExcelButton tipo="pagos" filtros={{ fecha_desde: today, fecha_hasta: today }} />
      </div>


      <div className="rounded-2xl bg-gradient-to-br from-[var(--jungle)] to-[var(--deep)] text-white p-5 shadow-md">
        <div className="text-[11px] uppercase opacity-80">Total recogido</div>
        <div className="font-display text-4xl font-bold">{fmtMoneda(total)}</div>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-10">
          <Loader2 className="size-6 animate-spin text-[var(--jungle)]" />
        </div>
      ) : (data ?? []).length === 0 ? (
        <div className="rounded-2xl bg-card p-8 text-center border border-dashed border-border">
          <Banknote className="size-10 mx-auto text-muted-foreground/50 mb-2" />
          <div className="font-semibold text-[var(--deep)]">Aún no has cobrado nada hoy</div>
          <p className="text-sm text-muted-foreground mt-1">
            Entra a la ficha de un cliente y registra tu primer abono.
          </p>
        </div>
      ) : (
        <ul className="space-y-2">
          {(data ?? []).map((p: any) => (
            <li key={p.id}>
              <Link
                to="/clientes/$id"
                params={{ id: p.cliente_id }}
                className={`flex items-center gap-3 rounded-xl border border-border bg-card p-3 hover:bg-muted transition ${
                  p.anulado ? "opacity-50" : ""
                }`}
              >
                <div className="size-10 rounded-full bg-[var(--jungle)]/10 grid place-items-center shrink-0">
                  <CheckCircle2 className="size-5 text-[var(--jungle)]" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-[var(--deep)] truncate">
                    {p.clientes?.nombre_completo}
                  </div>
                  <div className="text-[11px] text-muted-foreground flex gap-2">
                    <span>{String(p.hora_pago).slice(0, 5)}</span>
                    <span>·</span>
                    <span>{LABEL_METODO[p.metodo_pago as MetodoPago]}</span>
                    {p.anulado && <span className="text-[var(--danger)] font-semibold">ANULADO</span>}
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-display text-lg font-bold text-[var(--jungle)]">
                    {fmtMoneda(p.monto_abono)}
                  </div>
                </div>
                <ChevronRight className="size-4 text-muted-foreground shrink-0" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
