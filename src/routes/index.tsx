import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { Loader2 } from "lucide-react";
import { useAuth, rutaInicio } from "@/lib/auth-context";

export const Route = createFileRoute("/")({
  component: IndexRedirect,
});

/**
 * "/" no puede redirigir a /dashboard a ciegas: los asesores no tienen acceso.
 * Esperamos a que el rol esté resuelto y recién ahí decidimos el destino.
 */
function IndexRedirect() {
  const { user, isAdmin, loading } = useAuth();
  const nav = useNavigate();

  useEffect(() => {
    if (loading) return;
    if (!user) nav({ to: "/login", replace: true });
    else nav({ to: rutaInicio(isAdmin), replace: true });
  }, [user, isAdmin, loading, nav]);

  return (
    <div className="min-h-dvh flex items-center justify-center bg-[var(--sand)]">
      <Loader2 className="size-6 animate-spin text-[var(--jungle)]" />
    </div>
  );
}
