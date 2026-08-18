import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useAuth } from "@/lib/auth-context";
import { getCierreCaja } from "@/lib/admin-panel.functions";
import { fmtMoneda } from "@/lib/format";
import { ExportExcelButton } from "@/components/ExportExcelButton";

import {
  ArrowLeft, Loader2, CalendarDays, Banknote,
  Smartphone, Landmark, ChevronLeft, ChevronRight,
} from "lucide-react";

export const Route = createFileRoute("/_app/admin/asesores/$asesorId/cierre")({
  component: CierreCajaPage,
  head: () => ({ meta: [{ title: "Cierre de caja — CrediConfianza" }] }),
});

function hoyISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function addDays(iso: string, n: number): string {
  const d = new Date(iso + "T00:00:00");
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
}

type Rango = "hoy" | "ayer" | "personalizado";

function CierreCajaPage() {
  const { asesorId } = Route.useParams();
  const { isAdmin, loading } = useAuth();
  const nav = useNavigate();
  const fn = useServerFn(getCierreCaja);

  useEffect(() => {
    if (!loading && !isAdmin) nav({ to: "/dashboard" });
  }, [isAdmin, loading, nav]);

  const [fecha, setFecha] = useState(hoyISO());
  const [rango, setRango] = useState<Rango>("hoy");

  const setRangoQuick = (r: Rango) => {
    setRango(r);
    if (r === "hoy") setFecha(hoyISO());
    if (r === "ayer") setFecha(addDays(hoyISO(), -1));
  };

  const { data, isLoading } = useQuery({
    queryKey: ["cierre-caja", asesorId, fecha],
    queryFn: () => fn({ data: { asesor_id: asesorId, fecha } }),
    enabled: !!isAdmin,
    refetchOnWindowFocus: true,
    staleTime: 15_000,
  });

  if (loading || !isAdmin) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="size-6 animate-spin text-[var(--jungle)]" />
      </div>
    );
  }

  const fechaUI = fecha.split("-").reverse().join("/");

  return (
    <div className="space-y-5 pb-6">
      <div className="flex items-center gap-2">
        <Link
          to="/admin/asesores/$asesorId"
          params={{ asesorId }}
          className="p-2 -ml-2 rounded-lg hover:bg-muted"
        >
          <ArrowLeft className="size-5" />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-2xl text-[var(--deep)] leading-tight truncate">
            Cierre de caja
          </h1>
          <p className="text-xs text-muted-foreground truncate">
            {data?.asesor.nombre ?? "—"} · {fechaUI}
          </p>
        </div>
        <ExportExcelButton
          tipo="cierre"
          filtros={{ asesor_id: asesorId, fecha_desde: fecha, fecha_hasta: fecha }}
          label="Excel"
        />
      </div>


      {/* Filtros */}
      <div className="rounded-2xl bg-card border border-border p-3 space-y-2">
        <div className="flex gap-1.5 overflow-x-auto">
          {(["hoy", "ayer", "personalizado"] as Rango[]).map((r) => (
            <button
              key={r}
              onClick={() => setRangoQuick(r)}
              className={`px-3 h-9 rounded-full text-xs font-semibold border whitespace-nowrap ${
                rango === r
                  ? "bg-[var(--jungle)] text-white border-[var(--jungle)]"
                  : "bg-card text-[var(--deep)] border-border"
              }`}
            >
              {r === "hoy" ? "Hoy" : r === "ayer" ? "Ayer" : "Elegir fecha"}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              setRango("personalizado");
              setFecha((f) => addDays(f, -1));
            }}
            className="size-9 rounded-lg border border-border hover:bg-muted grid place-items-center"
          >
            <ChevronLeft className="size-4" />
          </button>
          <div className="flex-1 relative">
            <CalendarDays className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <input
              type="date"
              value={fecha}
              max={hoyISO()}
              onChange={(e) => {
                setRango("personalizado");
                setFecha(e.target.value);
              }}
              className="w-full h-10 pl-9 pr-3 rounded-lg border border-input bg-background text-sm"
            />
          </div>
          <button
            onClick={() => {
              setRango("personalizado");
              setFecha((f) => (f < hoyISO() ? addDays(f, 1) : f));
            }}
            className="size-9 rounded-lg border border-border hover:bg-muted grid place-items-center"
          >
            <ChevronRight className="size-4" />
          </button>
        </div>
      </div>

      {isLoading || !data ? (
        <div className="flex justify-center py-10">
          <Loader2 className="size-6 animate-spin text-[var(--jungle)]" />
        </div>
      ) : (
        <>
          {/* Total recaudado */}
          <div className="rounded-3xl p-5 bg-gradient-to-br from-[var(--deep)] to-[var(--jungle)] text-white shadow-lg">
            <div className="text-[10px] uppercase tracking-wider opacity-80">Total recaudado</div>
            <div className="font-display text-4xl font-bold mt-1 tabular-nums">
              {fmtMoneda(data.total_recaudado)}
            </div>
            <div className="grid grid-cols-3 gap-3 mt-4 pt-4 border-t border-white/15 text-xs">
              <Mini label="N° pagos" valor={String(data.num_pagos)} />
              <Mini label="Clientes" valor={String(data.clientes_cobrados)} />
              <Mini label="Caja neta" valor={fmtMoneda(data.caja_neta)} />
            </div>
          </div>

          {/* Por método */}
          <section className="space-y-2">
            <h2 className="font-display text-sm uppercase tracking-wider text-muted-foreground">
              Recaudo por método
            </h2>
            <div className="grid grid-cols-2 gap-2">
              <MetodoCard label="Efectivo" valor={data.por_metodo.efectivo} icon={Banknote} />
              <MetodoCard label="Yape" valor={data.por_metodo.yape} icon={Smartphone} />
              <MetodoCard label="BCP" valor={data.por_metodo.bcp} icon={Landmark} />
              <MetodoCard label="Plin" valor={data.por_metodo.plin} icon={Smartphone} />
            </div>
          </section>

          {/* Cálculo caja neta */}
          <section className="rounded-2xl bg-card border border-border p-4 space-y-2">
            <h2 className="font-display text-sm uppercase tracking-wider text-muted-foreground">
              Cálculo de caja neta
            </h2>
            <Fila label="Total cobrado" valor={fmtMoneda(data.total_recaudado)} />
            {data.depositos > 0 && (
              <Fila
                label="(+) Depósitos"
                valor={`+ ${fmtMoneda(data.depositos)}`}
                tone="success"
              />
            )}
            <Fila label="Multas cobradas" valor={fmtMoneda(data.multas_cobradas)} sub />
            <Fila
              label="(-) Gastos del día"
              valor={`- ${fmtMoneda(data.gastos)}`}
              tone="danger"
            />
            {data.retiros > 0 && (
              <Fila
                label="(-) Retiros"
                valor={`- ${fmtMoneda(data.retiros)}`}
                tone="danger"
              />
            )}
            <Fila
              label="(-) Créditos nuevos"
              valor={`- ${fmtMoneda(data.desembolso_nuevos ?? 0)}`}
              tone="danger"
            />
            <Fila
              label="(-) Refinanciaciones"
              valor={`- ${fmtMoneda(data.desembolso_adicional ?? 0)}`}
              tone="danger"
            />
            <div className="border-t border-border pt-2 mt-1">
              <Fila
                label="Caja neta"
                valor={fmtMoneda(data.caja_neta)}
                strong
                tone={data.caja_neta < 0 ? "danger" : "success"}
              />
            </div>
          </section>

          {/* Movimientos */}
          <section className="space-y-2">
            <h2 className="font-display text-sm uppercase tracking-wider text-muted-foreground">
              Movimientos del día ({data.movimientos.length})
            </h2>
            {data.movimientos.length === 0 ? (
              <div className="rounded-2xl bg-card border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
                Sin movimientos registrados
              </div>
            ) : (
              <ul className="rounded-2xl bg-card border border-border divide-y divide-border overflow-hidden">
                {data.movimientos.map((m, i) => (
                  <li key={i} className="p-3 flex items-center gap-3">
                    <div className="text-[10px] font-mono text-muted-foreground w-12 shrink-0">
                      {m.hora || "—"}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium text-[var(--deep)] truncate">
                        {m.cliente ?? m.concepto}
                      </div>
                      <div className="text-[11px] text-muted-foreground truncate">
                        {m.cliente && m.concepto} {m.metodo && `· ${m.metodo}`}
                      </div>
                    </div>
                    <div
                      className={`font-display text-sm font-bold tabular-nums shrink-0 ${
                        m.signo === -1
                          ? "text-[var(--danger)]"
                          : m.signo === 1
                            ? "text-[var(--jungle)]"
                            : "text-muted-foreground"
                      }`}
                    >
                      {m.signo === -1 ? "-" : m.signo === 1 ? "+" : ""}
                      {fmtMoneda(m.monto)}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function Mini({ label, valor }: { label: string; valor: string }) {
  return (
    <div>
      <div className="text-[10px] uppercase opacity-70">{label}</div>
      <div className="font-semibold tabular-nums">{valor}</div>
    </div>
  );
}

function MetodoCard({ label, valor, icon: Icon }: { label: string; valor: number; icon: any }) {
  return (
    <div className="rounded-xl bg-card p-3 border border-border/60">
      <div className="flex items-center justify-between">
        <span className="text-[10px] text-muted-foreground uppercase tracking-wider">{label}</span>
        <Icon className="size-3.5 text-muted-foreground" />
      </div>
      <div className="mt-1 font-display text-lg font-bold tabular-nums text-[var(--deep)]">
        {fmtMoneda(valor)}
      </div>
    </div>
  );
}

function Fila({
  label,
  valor,
  strong,
  sub,
  tone,
}: {
  label: string;
  valor: string;
  strong?: boolean;
  sub?: boolean;
  tone?: "danger" | "success";
}) {
  return (
    <div
      className={`flex items-center justify-between ${sub ? "text-xs text-muted-foreground" : "text-sm"}`}
    >
      <span>{label}</span>
      <span
        className={`tabular-nums ${strong ? "font-display text-xl font-bold" : "font-semibold"} ${
          tone === "danger"
            ? "text-[var(--danger)]"
            : tone === "success"
              ? "text-[var(--jungle)]"
              : "text-[var(--deep)]"
        }`}
      >
        {valor}
      </span>
    </div>
  );
}
