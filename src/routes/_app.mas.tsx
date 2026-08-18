import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth-context";
import {
  UserPlus, Users, Wallet, Receipt, LogOut, ShieldCheck, ChevronRight, CloudUpload, FilePlus2,
} from "lucide-react";

export const Route = createFileRoute("/_app/mas")({
  component: MasPage,
  head: () => ({ meta: [{ title: "Más — CrediConfianza" }] }),
});

function Row({ icon: Icon, label, onClick, tone = "default" }: any) {
  const cls = tone === "danger" ? "text-[var(--danger)]" : "text-[var(--deep)]";
  return (
    <button onClick={onClick} className="w-full flex items-center justify-between gap-3 p-4 hover:bg-muted/50 transition">
      <div className="flex items-center gap-3">
        <Icon className={`size-5 ${cls}`} />
        <span className={`font-medium ${cls}`}>{label}</span>
      </div>
      <ChevronRight className="size-4 text-muted-foreground" />
    </button>
  );
}

function MasPage() {
  const { signOut, isAdmin, profile } = useAuth();
  const nav = useNavigate();

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl text-[var(--deep)]">Más opciones</h1>
        <p className="text-sm text-muted-foreground">{profile?.email}</p>
      </div>

      <div className="rounded-2xl bg-card border border-border overflow-hidden divide-y divide-border">
        <Row icon={UserPlus} label="+ Nuevo Cliente" onClick={() => nav({ to: "/clientes/nuevo" })} />
        <Row icon={FilePlus2} label="+ Nuevo Préstamo" onClick={() => nav({ to: "/prestamos/nuevo" })} />
        <Row icon={Users} label="Mis clientes" onClick={() => nav({ to: "/clientes" })} />
        <Row icon={Wallet} label="Cierre de caja" onClick={() => nav({ to: "/cierre" })} />
        <Row icon={Receipt} label="Gastos del día" onClick={() => nav({ to: "/gastos" })} />
        <Row icon={CloudUpload} label="Sincronización offline" onClick={() => nav({ to: "/sincronizacion" })} />
      </div>

      {isAdmin && (
        <div className="rounded-2xl bg-gradient-to-br from-[var(--gold)]/15 to-[var(--amber)]/10 border border-[var(--gold)]/30 overflow-hidden">
          <div className="px-4 pt-3 pb-1 text-[11px] uppercase tracking-wider text-[var(--gold)] font-semibold">
            Solo administradores
          </div>
          <Row icon={ShieldCheck} label="Panel administrador" onClick={() => nav({ to: "/admin" })} />
        </div>
      )}

      <div className="rounded-2xl bg-card border border-border overflow-hidden">
        <Row icon={LogOut} label="Cerrar sesión" tone="danger" onClick={async () => {
          await signOut();
          nav({ to: "/login" });
        }} />
      </div>

      <p className="text-center text-xs text-muted-foreground pt-4">
        CrediConfianza · v0.1 · <span className="text-[var(--gold)] font-semibold tracking-wider">CRÉDITO CON PROPÓSITO</span>
      </p>
    </div>
  );
}
