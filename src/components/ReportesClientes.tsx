import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import {
  getClientesNuevos,
  getClientesRenovados,
} from "@/lib/reportes-clientes.functions";
import { fmtMoneda, fmtFecha, fmtFechaHora } from "@/lib/format";
import { Input } from "@/components/ui/input";
import {
  UserPlus,
  RefreshCw,
  Loader2,
  ChevronRight,
  AlertTriangle,
  ArrowRight,
} from "lucide-react";

function hoyISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function haceDias(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Filtros compartidos: rango de fechas + asesor (el selector solo para admin). */
function Filtros({
  desde,
  hasta,
  asesorId,
  onDesde,
  onHasta,
  onAsesor,
}: {
  desde: string;
  hasta: string;
  asesorId: string;
  onDesde: (v: string) => void;
  onHasta: (v: string) => void;
  onAsesor: (v: string) => void;
}) {
  const { isAdmin } = useAuth();

  const { data: asesores = [] } = useQuery({
    queryKey: ["asesores-filtro"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("id, nombre_completo")
        .eq("activo", true)
        .order("nombre_completo");
      if (error) throw error;
      return data ?? [];
    },
    enabled: isAdmin,
    staleTime: 5 * 60_000,
  });

  const atajo = (d: string, h: string) => {
    onDesde(d);
    onHasta(h);
  };

  return (
    <div className="rounded-2xl bg-card border border-border p-3 space-y-3">
      <div className="flex gap-2">
        {(
          [
            ["Hoy", hoyISO(), hoyISO()],
            ["7 días", haceDias(6), hoyISO()],
            ["30 días", haceDias(29), hoyISO()],
          ] as [string, string, string][]
        ).map(([label, d, h]) => {
          const activo = desde === d && hasta === h;
          return (
            <button
              key={label}
              type="button"
              onClick={() => atajo(d, h)}
              className={`flex-1 h-9 rounded-lg text-xs font-semibold border transition ${
                activo
                  ? "bg-[var(--deep)] text-white border-[var(--deep)]"
                  : "bg-card text-muted-foreground border-border"
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Desde</span>
          <Input
            type="date"
            value={desde}
            max={hasta}
            onChange={(e) => onDesde(e.target.value)}
            className="h-10"
          />
        </label>
        <label className="space-y-1">
          <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Hasta</span>
          <Input
            type="date"
            value={hasta}
            min={desde}
            max={hoyISO()}
            onChange={(e) => onHasta(e.target.value)}
            className="h-10"
          />
        </label>
      </div>

      {isAdmin && (
        <label className="space-y-1 block">
          <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Asesor</span>
          <select
            value={asesorId}
            onChange={(e) => onAsesor(e.target.value)}
            className="w-full h-10 rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="">Todos los asesores</option>
            {(asesores as any[]).map((a) => (
              <option key={a.id} value={a.id}>
                {a.nombre_completo}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}

function Resumen({
  titulo,
  total,
  monto,
  icon: Icon,
  tone,
}: {
  titulo: string;
  total: number;
  monto: number;
  icon: React.ComponentType<{ className?: string }>;
  tone: "jungle" | "gold";
}) {
  const bg =
    tone === "jungle"
      ? "bg-gradient-to-br from-[var(--jungle)] to-[var(--deep)] text-white"
      : "bg-gradient-to-br from-[var(--gold)] to-[var(--gold)]/80 text-[var(--deep)]";
  return (
    <div className={`rounded-2xl p-4 shadow-sm ${bg}`}>
      <div className="flex items-center justify-between">
        <span className="text-[11px] uppercase tracking-wider font-semibold opacity-85">
          {titulo}
        </span>
        <Icon className="size-4 opacity-85" />
      </div>
      <div className="flex items-baseline gap-3 mt-1">
        <span className="font-display text-3xl font-bold leading-none">{total}</span>
        <span className="text-sm font-semibold opacity-90">{fmtMoneda(monto)}</span>
      </div>
    </div>
  );
}

function Vacio({ texto }: { texto: string }) {
  return (
    <div className="rounded-2xl bg-card p-8 text-center border border-dashed border-border">
      <p className="text-sm text-muted-foreground">{texto}</p>
    </div>
  );
}

// ============================================================
// CLIENTES NUEVOS
// ============================================================

export function PanelClientesNuevos() {
  const [desde, setDesde] = useState(hoyISO());
  const [hasta, setHasta] = useState(hoyISO());
  const [asesorId, setAsesorId] = useState("");

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["clientes-nuevos", desde, hasta, asesorId],
    queryFn: () =>
      getClientesNuevos({
        data: { desde, hasta, asesor_id: asesorId || null },
      }) as any,
  });

  return (
    <div className="space-y-3">
      <Filtros
        desde={desde}
        hasta={hasta}
        asesorId={asesorId}
        onDesde={setDesde}
        onHasta={setHasta}
        onAsesor={setAsesorId}
      />

      <Resumen
        titulo="Clientes nuevos en el período"
        total={data?.total ?? 0}
        monto={data?.monto_total ?? 0}
        icon={UserPlus}
        tone="jungle"
      />

      <p className="text-[11px] text-muted-foreground px-1">
        Personas registradas por primera vez. Un cliente ya existente al que se le crea
        otro crédito no aparece aquí.
      </p>

      {(data?.sin_documento ?? 0) > 0 && (
        <div className="rounded-xl bg-[var(--amber)]/15 border border-[var(--amber)]/40 p-3 flex items-start gap-2 text-xs">
          <AlertTriangle className="size-4 text-[color:oklch(0.5_0.13_70)] shrink-0 mt-0.5" />
          <span className="text-muted-foreground">
            <span className="font-semibold text-foreground">{data.sin_documento}</span> de estos
            registros no tienen documento cargado, así que no se pueden contrastar contra
            duplicados.
          </span>
        </div>
      )}

      {isLoading && (
        <div className="flex justify-center py-8">
          <Loader2 className="size-5 animate-spin text-[var(--jungle)]" />
        </div>
      )}

      {isError && (
        <div className="rounded-xl bg-[var(--danger)]/10 border border-[var(--danger)]/30 p-3 text-sm text-[var(--danger)]">
          {(error as Error)?.message ?? "No se pudo cargar el reporte"}
        </div>
      )}

      {!isLoading && !isError && (data?.items?.length ?? 0) === 0 && (
        <Vacio texto="Ningún cliente nuevo en este período." />
      )}

      <div className="space-y-2">
        {(data?.items ?? []).map((c: any) => (
          <Link
            key={c.cliente_id}
            to="/clientes/$id"
            params={{ id: c.cliente_id }}
            className="block rounded-2xl bg-card p-4 border border-border shadow-sm"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] text-muted-foreground font-mono">
                  #{c.codigo_cliente}
                </div>
                <div className="font-semibold text-[var(--deep)] truncate">
                  {c.nombre_completo}
                </div>
                <div className="text-xs text-muted-foreground mt-0.5">
                  DNI:{" "}
                  {c.documento_identidad ? (
                    <span className="font-medium text-foreground">
                      {c.documento_identidad}
                    </span>
                  ) : (
                    <span className="text-[var(--danger)] font-medium">sin documento</span>
                  )}
                </div>
                <div className="text-xs text-muted-foreground">
                  Asesor: <span className="font-medium text-foreground">{c.asesor_nombre}</span>
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-[10px] uppercase text-muted-foreground">Registrado</div>
                <div className="text-xs font-semibold">{fmtFechaHora(c.fecha_registro)}</div>
                {c.primer_credito_monto != null && (
                  <div className="text-sm font-display font-bold text-[var(--deep)] mt-1">
                    {fmtMoneda(c.primer_credito_monto)}
                  </div>
                )}
                {c.primer_credito_monto == null && (
                  <div className="text-[11px] text-muted-foreground mt-1">Sin crédito aún</div>
                )}
              </div>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}

// ============================================================
// CLIENTES RENOVADOS
// ============================================================

export function PanelClientesRenovados() {
  const [desde, setDesde] = useState(hoyISO());
  const [hasta, setHasta] = useState(hoyISO());
  const [asesorId, setAsesorId] = useState("");

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["clientes-renovados", desde, hasta, asesorId],
    queryFn: () =>
      getClientesRenovados({
        data: { desde, hasta, asesor_id: asesorId || null },
      }) as any,
  });

  return (
    <div className="space-y-3">
      <Filtros
        desde={desde}
        hasta={hasta}
        asesorId={asesorId}
        onDesde={setDesde}
        onHasta={setHasta}
        onAsesor={setAsesorId}
      />

      <Resumen
        titulo="Renovaciones en el período"
        total={data?.total ?? 0}
        monto={data?.monto_total ?? 0}
        icon={RefreshCw}
        tone="gold"
      />

      <p className="text-[11px] text-muted-foreground px-1">
        Clientes que terminaron de pagar por completo su crédito anterior y recibieron uno
        nuevo, aunque haya sido el mismo día. No incluye ampliaciones: ahí el saldo anterior
        se enrolla sin haberse terminado de pagar.
      </p>
      <p className="text-[11px] text-muted-foreground px-1">
        La fecha es la del <span className="font-medium text-foreground">desembolso</span>,
        no la de la primera cuota. Por eso este conteo coincide con el cierre de caja del
        mismo día.
      </p>

      {isLoading && (
        <div className="flex justify-center py-8">
          <Loader2 className="size-5 animate-spin text-[var(--jungle)]" />
        </div>
      )}

      {isError && (
        <div className="rounded-xl bg-[var(--danger)]/10 border border-[var(--danger)]/30 p-3 text-sm text-[var(--danger)]">
          {(error as Error)?.message ?? "No se pudo cargar el reporte"}
        </div>
      )}

      {!isLoading && !isError && (data?.items?.length ?? 0) === 0 && (
        <Vacio texto="Ninguna renovación en este período." />
      )}

      <div className="space-y-2">
        {(data?.items ?? []).map((r: any) => (
          <div
            key={r.credito_nuevo_id}
            className="rounded-2xl bg-card p-4 border border-border shadow-sm"
          >
            <Link
              to="/clientes/$id"
              params={{ id: r.cliente_id }}
              className="flex items-start justify-between gap-2"
            >
              <div className="min-w-0">
                {r.codigo_cliente && (
                  <div className="text-[11px] text-muted-foreground font-mono">
                    #{r.codigo_cliente}
                  </div>
                )}
                <div className="font-semibold text-[var(--deep)] truncate">
                  {r.nombre_completo}
                </div>
                <div className="text-xs text-muted-foreground mt-0.5">
                  DNI:{" "}
                  <span className="font-medium text-foreground">
                    {r.documento_identidad ?? "—"}
                  </span>
                </div>
                <div className="text-xs text-muted-foreground">
                  Asesor: <span className="font-medium text-foreground">{r.asesor_nombre}</span>
                </div>
              </div>
              <ChevronRight className="size-4 text-muted-foreground shrink-0 mt-1" />
            </Link>

            <div className="mt-3 rounded-xl bg-muted/50 border border-border/60 p-3">
              <div className="flex items-center gap-2">
                <div className="flex-1 min-w-0">
                  <div className="text-[10px] uppercase text-muted-foreground">
                    Crédito anterior
                  </div>
                  <div className="font-display text-lg font-bold text-muted-foreground">
                    {fmtMoneda(r.monto_anterior)}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    Terminó de pagar: {fmtFecha(r.fecha_fin_anterior)}
                  </div>
                </div>

                <ArrowRight className="size-4 text-[var(--gold)] shrink-0" />

                <div className="flex-1 min-w-0 text-right">
                  <div className="text-[10px] uppercase text-muted-foreground">
                    Crédito nuevo
                  </div>
                  <div className="font-display text-lg font-bold text-[var(--deep)]">
                    {fmtMoneda(r.monto_nuevo)}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    Renovó: {fmtFecha(r.fecha_renovacion)}
                  </div>
                  {r.fecha_primer_pago && r.fecha_primer_pago !== r.fecha_renovacion && (
                    <div className="text-[10px] text-muted-foreground/80">
                      1er pago: {fmtFecha(r.fecha_primer_pago)}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
