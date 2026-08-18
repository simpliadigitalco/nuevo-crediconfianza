import { useAuth } from "@/lib/auth-context";
import { BrandLogo } from "./BrandLogo";
import { SyncStatus } from "./SyncStatus";

export function AppHeader() {
  const { profile, role } = useAuth();
  return (
    <header className="sticky top-0 z-30 bg-[var(--jungle)] text-white safe-top">
      <div className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 py-3">
        <BrandLogo size={40} variant="light" />
        <div className="flex flex-col items-end gap-1">
          <SyncStatus />
          <div className="text-[11px] opacity-90">
            {profile?.nombre_completo ?? ""}{" "}
            <span className="opacity-70">· {role === "admin" ? "Admin" : "Asesor"}</span>
          </div>
        </div>
      </div>
    </header>
  );
}
