import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

type Role = "admin" | "asesor" | null;

interface AuthCtx {
  user: User | null;
  session: Session | null;
  profile: { nombre_completo: string; email: string; telefono: string | null } | null;
  role: Role;
  isAdmin: boolean;
  /** true cuando el rol ya fue consultado. Hasta entonces no decidas permisos. */
  roleReady: boolean;
  loading: boolean;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const Ctx = createContext<AuthCtx | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<AuthCtx["profile"]>(null);
  const [role, setRole] = useState<Role>(null);
  const [authLoading, setAuthLoading] = useState(true);
  // El rol se resuelve en una consulta aparte. Mientras no esté listo NO se pueden
  // decidir permisos: un guard que corra con role=null trataría al admin como asesor
  // y lo expulsaría del dashboard justo después de iniciar sesión.
  const [roleReady, setRoleReady] = useState(false);

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_evt, s) => {
      setSession(s);
      setUser(s?.user ?? null);
      if (s?.user) {
        setRoleReady(false);
        // defer extra calls to avoid deadlock per Supabase guidance
        setTimeout(() => loadProfileAndRole(s.user.id), 0);
      } else {
        setProfile(null);
        setRole(null);
        setRoleReady(true);
      }
    });

    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session);
      setUser(data.session?.user ?? null);
      if (data.session?.user) await loadProfileAndRole(data.session.user.id);
      else setRoleReady(true);
      setAuthLoading(false);
    });

    return () => subscription.unsubscribe();
  }, []);

  async function loadProfileAndRole(uid: string) {
    const [{ data: prof }, { data: roles }] = await Promise.all([
      supabase.from("profiles").select("nombre_completo,email,telefono").eq("id", uid).maybeSingle(),
      supabase.from("user_roles").select("role").eq("user_id", uid),
    ]);
    setProfile(prof ?? null);
    const r = roles?.find((x) => x.role === "admin") ? "admin" : roles?.[0]?.role ?? "asesor";
    setRole(r as Role);
    setRoleReady(true);
  }

  // Hay sesión pero el rol todavía no llegó => seguimos "cargando".
  const loading = authLoading || (!!user && !roleReady);

  const value: AuthCtx = {
    user,
    session,
    profile,
    role,
    isAdmin: role === "admin",
    roleReady,
    loading,
    signOut: async () => { await supabase.auth.signOut(); },
    refreshProfile: async () => {
      if (user) await loadProfileAndRole(user.id);
    },
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useAuth must be used inside <AuthProvider>");
  return c;
}

/** Ruta de inicio según el rol: el asesor nunca aterriza en el dashboard. */
export function rutaInicio(isAdmin: boolean): "/dashboard" | "/clientes" {
  return isAdmin ? "/dashboard" : "/clientes";
}
