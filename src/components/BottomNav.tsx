import { Link, useLocation } from "@tanstack/react-router";
import { LayoutDashboard, Users, Banknote, Search, Menu } from "lucide-react";
import { useAuth } from "@/lib/auth-context";

const INICIO = { to: "/dashboard", label: "Inicio", icon: LayoutDashboard } as const;

const COMUNES = [
  { to: "/clientes", label: "Clientes", icon: Users },
  { to: "/cobros", label: "Cobros", icon: Banknote },
  { to: "/buscar", label: "Buscar", icon: Search },
  { to: "/mas", label: "Más", icon: Menu },
] as const;

export function BottomNav() {
  const { pathname } = useLocation();
  const { isAdmin } = useAuth();
  // "Inicio" (dashboard con sumas y totales) es exclusivo del administrador.
  const items = isAdmin ? [INICIO, ...COMUNES] : COMUNES;

  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 backdrop-blur safe-bottom">
      <ul
        className="mx-auto grid max-w-2xl"
        style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
      >
        {items.map(({ to, label, icon: Icon }) => {
          const active = pathname === to || pathname.startsWith(to + "/");
          return (
            <li key={to}>
              <Link
                to={to}
                className={`flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium transition-colors ${
                  active ? "text-[var(--jungle)]" : "text-muted-foreground"
                }`}
              >
                <Icon className={`size-5 ${active ? "stroke-[2.4]" : ""}`} />
                <span>{label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
