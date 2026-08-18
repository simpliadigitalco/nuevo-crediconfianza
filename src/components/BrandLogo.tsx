interface Props {
  size?: number;
  showText?: boolean;
  variant?: "light" | "dark";
}

export function BrandLogo({ size = 56, showText = true, variant = "dark" }: Props) {
  const textColor = variant === "light" ? "text-white" : "text-[var(--deep)]";
  const taglineColor = "text-[var(--gold)]";
  return (
    <div className="flex items-center gap-3">
      <img
        src="/logo-crediconfianza.png"
        alt="CrediConfianza"
        width={size}
        height={size}
        style={{ width: size, height: size }}
        className="rounded-2xl shadow-sm"
      />
      {showText && (
        <div className="leading-tight">
          <div className={`font-display font-bold text-xl ${textColor}`}>CrediConfianza</div>
          <div className={`text-[10px] tracking-[0.18em] font-semibold ${taglineColor}`}>
            CRÉDITO CON PROPÓSITO
          </div>
        </div>
      )}
    </div>
  );
}
