import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { BrandLogo } from "@/components/BrandLogo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";

export const Route = createFileRoute("/reset-password")({
  component: ResetPasswordPage,
  head: () => ({ meta: [{ title: "Nueva contraseña — CrediConfianza" }] }),
});

function ResetPasswordPage() {
  const nav = useNavigate();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (password !== confirm) {
      toast.error("Las contraseñas no coinciden");
      return;
    }
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      toast.success("Contraseña actualizada");
      nav({ to: "/dashboard" });
    } catch (err: any) {
      toast.error(err?.message ?? "No se pudo actualizar la contraseña");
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
            <h1 className="mt-5 font-display text-3xl text-[var(--deep)]">Nueva contraseña</h1>
            <p className="text-sm text-muted-foreground mt-1">Elige una contraseña segura para tu cuenta.</p>
          </div>
          <form onSubmit={handleSubmit} className="space-y-4 bg-card rounded-2xl p-5 shadow-sm border border-border">
            <div className="space-y-1.5">
              <Label htmlFor="password">Nueva contraseña</Label>
              <Input id="password" type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} className="h-12" placeholder="••••••••" autoComplete="new-password" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="confirm">Confirmar contraseña</Label>
              <Input id="confirm" type="password" required minLength={6} value={confirm} onChange={(e) => setConfirm(e.target.value)} className="h-12" placeholder="••••••••" autoComplete="new-password" />
            </div>
            <Button type="submit" disabled={busy} className="w-full h-12 bg-[var(--jungle)] hover:bg-[var(--deep)] text-white font-semibold text-base">
              {busy ? <Loader2 className="animate-spin size-5" /> : "Actualizar contraseña"}
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
