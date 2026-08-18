import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { Input } from "@/components/ui/input";
import { Search } from "lucide-react";
import { fmtMoneda } from "@/lib/format";

export const Route = createFileRoute("/_app/buscar")({
  component: BuscarPage,
  head: () => ({ meta: [{ title: "Buscar — CrediConfianza" }] }),
});

function BuscarPage() {
  const [q, setQ] = useState("");
  const { isAdmin } = useAuth();
  const { data = [] } = useQuery({
    queryKey: ["buscar", q],
    queryFn: async () => {
      if (q.trim().length < 2) return [];
      const term = `%${q}%`;
      const { data } = await supabase
        .from("clientes")
        .select("id,codigo_cliente,nombre_completo,telefono,documento_identidad,profiles(nombre_completo),creditos(saldo_pendiente,estado,deleted_at)")
        .is("deleted_at", null)
        .or(`nombre_completo.ilike.${term},telefono.ilike.${term},codigo_cliente.ilike.${term},documento_identidad.ilike.${term}`)
        .limit(20);
      return data ?? [];
    },
  });

  return (
    <div className="space-y-4">
      <h1 className="font-display text-2xl text-[var(--deep)]">Buscar</h1>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-5 text-muted-foreground" />
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Nombre, teléfono, código o documento…"
          className="h-12 pl-10 text-base"
          autoFocus
        />
      </div>

      <div className="space-y-2">
        {data.map((c: any) => {
          const credito = c.creditos?.find((x: any) => x.estado === "activo" && !x.deleted_at);
          return (
            <Link
              key={c.id}
              to="/clientes/$id"
              params={{ id: c.id }}
              className="rounded-xl bg-card p-3 border border-border flex items-center justify-between hover:bg-muted/40 transition"
            >
              <div>
                <div className="font-semibold text-[var(--deep)] flex items-center gap-1.5 flex-wrap">
                  <span>{c.nombre_completo}</span>
                  {isAdmin && c.profiles?.nombre_completo && (
                    <span className="text-[9px] bg-muted/80 text-muted-foreground px-1.5 py-0.2 rounded font-medium truncate max-w-[120px]">
                      Asesor: {c.profiles.nombre_completo}
                    </span>
                  )}
                </div>
                <div className="text-xs text-muted-foreground">
                  #{c.codigo_cliente} · {c.telefono ?? "sin teléfono"}
                </div>
              </div>
              {credito && (
                <div className="text-right">
                  <div className="text-[10px] uppercase text-muted-foreground">Saldo</div>
                  <div className="font-semibold">{fmtMoneda(credito.saldo_pendiente)}</div>
                </div>
              )}
            </Link>
          );
        })}
        {q.length >= 2 && data.length === 0 && (
          <p className="text-sm text-muted-foreground text-center py-6">Sin resultados.</p>
        )}
      </div>
    </div>
  );
}
