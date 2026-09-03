import { useNavigate } from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/lib/auth-context";

/**
 * Envuelve una pantalla reservada al administrador.
 *
 * Bloquea también el acceso por URL directa: mientras el rol no esté confirmado
 * como admin no se monta nada del contenido (ni sus queries), y al asesor se le
 * redirige a /clientes.
 *
 * Esta es la capa de UI. La capa real de datos es RLS en Supabase: las policies
 * de clientes/creditos/pagos/gastos filtran por `asesor_id = auth.uid()`, así que
 * un asesor no puede leer cifras ajenas ni aunque llegue a la ruta.
 */
export function AdminOnly({ children }: { children: ReactNode }) {
  const { isAdmin, loading, user } = useAuth();
  const nav = useNavigate();

  useEffect(() => {
    if (loading) return;
    if (!user) nav({ to: "/login", replace: true });
    else if (!isAdmin) nav({ to: "/clientes", replace: true });
  }, [isAdmin, loading, user, nav]);

  if (loading || !user || !isAdmin) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="size-6 animate-spin text-[var(--jungle)]" />
      </div>
    );
  }

  return <>{children}</>;
}
