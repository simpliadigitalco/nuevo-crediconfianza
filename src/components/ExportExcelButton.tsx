import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { downloadExcel, type ExcelSheet } from "@/lib/excel";
import {
  fetchCarteraExport,
  fetchCierreCajaExport,
  fetchClientesExport,
  fetchPagosExport,
} from "@/lib/exports.functions";

type Tipo = "clientes" | "cartera" | "pagos" | "cierre";

interface ExportFiltros {
  asesor_id?: string;
  cliente_id?: string;
  fecha_desde?: string;
  fecha_hasta?: string;
  estado?: string;
}

interface Props {
  tipo: Tipo;
  filtros?: ExportFiltros;
  filenameBase?: string;
  sheetName?: string;
  label?: string;
  size?: "sm" | "default" | "lg";
  variant?: "default" | "outline" | "secondary";
  className?: string;
}

const DEFAULTS: Record<
  Tipo,
  { file: string; sheet: string }
> = {
  clientes: { file: "clientes_crediconfianza", sheet: "Clientes" },
  cartera: { file: "cartera_crediconfianza", sheet: "Cartera" },
  pagos: { file: "pagos_crediconfianza", sheet: "Pagos" },
  cierre: { file: "cierre_caja", sheet: "Cierre" },
};

export function ExportExcelButton({
  tipo,
  filtros,
  filenameBase,
  sheetName,
  label = "Exportar Excel",
  size = "sm",
  variant = "outline",
  className,
}: Props) {
  const [loading, setLoading] = useState(false);
  const fnClientes = useServerFn(fetchClientesExport);
  const fnCartera = useServerFn(fetchCarteraExport);
  const fnPagos = useServerFn(fetchPagosExport);
  const fnCierre = useServerFn(fetchCierreCajaExport);

  const handle = async () => {
    if (!navigator.onLine) {
      toast.warning(
        "Sin internet: la exportación requiere conexión para datos actualizados.",
      );
      return;
    }
    setLoading(true);
    try {
      const payload = filtros ?? {};
      let rows: Array<Record<string, unknown>> = [];
      if (tipo === "clientes") rows = await fnClientes({ data: payload });
      else if (tipo === "cartera") rows = await fnCartera({ data: payload });
      else if (tipo === "pagos") rows = await fnPagos({ data: payload });
      else rows = await fnCierre({ data: payload });

      if (!rows.length) {
        toast.info("No hay datos para exportar con los filtros actuales.");
        return;
      }
      const def = DEFAULTS[tipo];
      const sheets: ExcelSheet[] = [
        { name: sheetName ?? def.sheet, rows },
      ];
      downloadExcel(filenameBase ?? def.file, sheets);
      toast.success(`Excel generado (${rows.length} filas).`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Error al exportar";
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      onClick={handle}
      disabled={loading}
      className={className}
    >
      {loading ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : (
        <Download className="h-4 w-4" />
      )}
      <span className="ml-2">{label}</span>
    </Button>
  );
}
