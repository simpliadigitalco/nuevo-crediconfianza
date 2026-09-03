import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth, rutaInicio } from "@/lib/auth-context";
import { BrandLogo } from "@/components/BrandLogo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";

export const Route = createFileRoute("/login")({
  component: LoginPage,
  head: () => ({ meta: [{ title: "Ingresar — CrediConfianza" }] }),
});

function LoginPage() {
  const { user, loading, isAdmin } = useAuth();
  const nav = useNavigate();
  const [mode, setMode] = useState<"login" | "signup" | "forgot">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [nombre, setNombre] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!loading && user) nav({ to: rutaInicio(isAdmin), replace: true });
  }, [user, loading, isAdmin, nav]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === "login") {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        toast.success("Bienvenido");
      } else if (mode === "forgot") {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (error) throw error;
        toast.success("Te enviamos un correo con el enlace de recuperación.");
        setMode("login");
      } else {
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/`,
            data: { nombre_completo: nombre },
          },
        });
        if (error) throw error;
        toast.success("Cuenta creada. Ya puedes ingresar.");
        setMode("login");
      }
    } catch (err: any) {
      toast.error(err?.message ?? "Error de autenticación");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-dvh bg-[var(--sand)] flex flex-col">
      <div className="flex-1 flex items-center justify-center px-5 py-10">
        <div className="w-full max-w-sm">
          <div className="flex flex-col items-center text-center mb-8">
            <BrandLogo size={88} showText={false} />
            <h1 className="mt-5 font-display text-3xl text-[var(--deep)]">
              Bienvenido
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              Tu cartera, protegida y siempre a la mano.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4 bg-card rounded-2xl p-5 shadow-sm border border-border">
            {mode === "signup" && (
              <div className="space-y-1.5">
                <Label htmlFor="nombre">Nombre completo</Label>
                <Input id="nombre" required value={nombre} onChange={(e) => setNombre(e.target.value)} className="h-12" placeholder="Ej. Carlos Mendoza" />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="email">Correo</Label>
              <Input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="h-12" placeholder="tu@correo.com" autoComplete="email" />
            </div>
            {mode !== "forgot" && (
              <div className="space-y-1.5">
                <Label htmlFor="password">Contraseña</Label>
                <Input id="password" type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} className="h-12" placeholder="••••••••" autoComplete={mode === "login" ? "current-password" : "new-password"} />
              </div>
            )}

            <Button type="submit" disabled={busy} className="w-full h-12 bg-[var(--jungle)] hover:bg-[var(--deep)] text-white font-semibold text-base">
              {busy ? <Loader2 className="animate-spin size-5" /> : mode === "login" ? "Ingresar" : mode === "signup" ? "Crear cuenta" : "Enviar enlace"}
            </Button>

            {mode === "login" && (
              <button type="button" onClick={() => setMode("forgot")} className="w-full text-sm text-muted-foreground hover:text-[var(--jungle)]">
                ¿Olvidaste tu contraseña?
              </button>
            )}

            <button
              type="button"
              onClick={() => setMode(mode === "login" ? "signup" : "login")}
              className="w-full text-sm text-muted-foreground hover:text-[var(--jungle)]"
            >
              {mode === "login" ? "¿Nuevo asesor? Crear cuenta" : mode === "forgot" ? "Volver a ingresar" : "Ya tengo cuenta — Ingresar"}
            </button>
          </form>

          <p className="text-center text-xs text-muted-foreground mt-6">
            CrediConfianza · <span className="text-[var(--gold)] font-semibold tracking-wider">CRÉDITO CON PROPÓSITO</span>
          </p>
        </div>
      </div>
    </div>
  );
}
