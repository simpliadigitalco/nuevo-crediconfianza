import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Database } from "@/integrations/supabase/types";

type EstadoCredito = Database["public"]["Enums"]["estado_credito"];


async function isAdmin(userId: string): Promise<boolean> {
  const { data } = await supabaseAdmin
    .from("user_roles")
    .select("id")
    .eq("user_id", userId)
    .eq("role", "admin")
    .maybeSingle();
  return !!data;
}

async function audit(
  userId: string,
  tipo: string,
  filtros: Record<string, unknown>,
) {
  await supabaseAdmin.from("actividad_auditoria").insert({
    accion: `export:${tipo}`,
    entidad: "export",
    usuario_id: userId,
    valor_nuevo: { filtros } as never,
  });
}


export interface ExportFilters {
  asesor_id?: string;
  cliente_id?: string;
  fecha_desde?: string;
  fecha_hasta?: string;
  estado?: string;
  [k: string]: unknown;
}


/** Resolve which asesor_ids the caller may export. */
async function scopeAsesores(
  userId: string,
  requested?: string,
): Promise<{ admin: boolean; asesorFilter: string | null }> {
  const admin = await isAdmin(userId);
  if (admin) {
    return { admin: true, asesorFilter: requested ?? null };
  }
  // Asesor: forced to self
  return { admin: false, asesorFilter: userId };
}

export async function exportClientesData(
  userId: string,
  filters: ExportFilters,
) {
  const { asesorFilter } = await scopeAsesores(userId, filters.asesor_id);
  let q = supabaseAdmin
    .from("clientes")
    .select(
      "id, codigo_cliente, nombre_completo, telefono, direccion, barrio, documento_identidad, asesor_id, activo, created_at",
    )
    .is("deleted_at", null)
    .order("codigo_cliente");
  if (asesorFilter) q = q.eq("asesor_id", asesorFilter);
  const { data: clientes, error } = await q;
  if (error) throw new Error(error.message);

  const ids = (clientes ?? []).map((c) => c.id);
  const asesorIds = Array.from(new Set((clientes ?? []).map((c) => c.asesor_id)));

  const [{ data: creditosActivos }, { data: profiles }] = await Promise.all([
    supabaseAdmin
      .from("creditos")
      .select(
        "id, cliente_id, asesor_id, monto_prestado, interes_porcentaje, total_a_cobrar, saldo_pendiente, valor_cuota, frecuencia_pago, plazo_dias, plazo_semanas, numero_cuotas, fecha_inicio, dias_atraso, estado",
      )
      .in("cliente_id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"])
      .eq("estado", "activo"),
    supabaseAdmin
      .from("profiles")
      .select("id, nombre_completo")
      .in("id", asesorIds.length ? asesorIds : ["00000000-0000-0000-0000-000000000000"]),
  ]);

  const cByCliente = new Map<string, any>();
  for (const cr of creditosActivos ?? []) cByCliente.set(cr.cliente_id, cr);
  const pById = new Map<string, string>();
  for (const p of profiles ?? []) pById.set(p.id, p.nombre_completo);

  // Last pago per cliente
  const { data: pagos } = await supabaseAdmin
    .from("pagos")
    .select("cliente_id, fecha_pago")
    .in("cliente_id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"])
    .eq("anulado", false)
    .order("fecha_pago", { ascending: false });
  const lastPago = new Map<string, string>();
  for (const p of pagos ?? []) if (!lastPago.has(p.cliente_id)) lastPago.set(p.cliente_id, p.fecha_pago);

  const rows = (clientes ?? []).map((c) => {
    const cr = cByCliente.get(c.id);
    return {
      "Código": c.codigo_cliente,
      "Nombre completo": c.nombre_completo,
      "Teléfono": c.telefono ?? "",
      "Dirección": c.direccion ?? "",
      "Barrio": c.barrio ?? "",
      "Documento": c.documento_identidad ?? "",
      "Asesor": pById.get(c.asesor_id) ?? "",
      "Estado cliente": c.activo ? "Activo" : "Inactivo",
      "Fecha creación": c.created_at?.slice(0, 10) ?? "",
      "Crédito activo": cr ? "Sí" : "No",
      "Frecuencia": cr?.frecuencia_pago ?? "",
      "Plazo": cr ? (cr.plazo_dias ?? cr.plazo_semanas ?? cr.numero_cuotas ?? "") : "",
      "Fecha inicio crédito": cr?.fecha_inicio ?? "",
      "Cuota": Number(cr?.valor_cuota ?? 0),
      "Interés %": Number(cr?.interes_porcentaje ?? 0),
      "Total crédito": Number(cr?.total_a_cobrar ?? 0),
      "Saldo pendiente": Number(cr?.saldo_pendiente ?? 0),
      "Días atraso": Number(cr?.dias_atraso ?? 0),
      "Último pago": lastPago.get(c.id) ?? "",
      "Estado cobranza": !cr
        ? "Sin crédito"
        : Number(cr.dias_atraso ?? 0) > 0
          ? "Atrasado"
          : "Al día",
    };
  });

  await audit(userId, "clientes", filters);
  return rows;
}

export async function exportCarteraData(
  userId: string,
  filters: ExportFilters,
) {
  const { asesorFilter } = await scopeAsesores(userId, filters.asesor_id);
  let q = supabaseAdmin
    .from("creditos")
    .select(
      "id, numero_credito, cliente_id, asesor_id, monto_prestado, interes_valor, seguro_valor, total_a_cobrar, total_pagado, saldo_pendiente, valor_cuota, cuotas_pagadas, cuotas_esperadas, dias_atraso, estado, tipo_credito, fecha_inicio, fecha_fin_estimada",
    )
    .is("deleted_at", null)
    .order("created_at", { ascending: false });
  if (asesorFilter) q = q.eq("asesor_id", asesorFilter);
  
  // La Cartera es un reporte HISTÓRICO: por defecto incluye TODOS los créditos
  // (activos, cancelados, refinanciados, vencidos). Los cerrados/cancelados NO
  // deben desaparecer del reporte. Solo se filtra si se pide un estado puntual.
  const estadoFilter = filters.estado;
  if (estadoFilter && estadoFilter !== "todos") {
    q = q.eq("estado", estadoFilter as EstadoCredito);
  }

  if (filters.fecha_desde) q = q.gte("fecha_inicio", filters.fecha_desde);
  if (filters.fecha_hasta) q = q.lte("fecha_inicio", filters.fecha_hasta);
  const { data: creditos, error } = await q;
  if (error) throw new Error(error.message);

  const clienteIds = Array.from(new Set((creditos ?? []).map((c) => c.cliente_id)));
  const asesorIds = Array.from(new Set((creditos ?? []).map((c) => c.asesor_id)));
  const [{ data: clientes }, { data: profiles }] = await Promise.all([
    supabaseAdmin
      .from("clientes")
      .select("id, codigo_cliente, nombre_completo")
      .in("id", clienteIds.length ? clienteIds : ["00000000-0000-0000-0000-000000000000"])
      .is("deleted_at", null),
    supabaseAdmin
      .from("profiles")
      .select("id, nombre_completo")
      .in("id", asesorIds.length ? asesorIds : ["00000000-0000-0000-0000-000000000000"]),
  ]);
  const cliMap = new Map((clientes ?? []).map((c) => [c.id, c]));
  const aseMap = new Map((profiles ?? []).map((p) => [p.id, p.nombre_completo]));

  const rows = (creditos ?? [])
    .filter((c) => cliMap.has(c.cliente_id))
    .map((c) => {
      const cli = cliMap.get(c.cliente_id);
      const pendientes = Math.max(0, Number(c.cuotas_esperadas ?? 0) - Number(c.cuotas_pagadas ?? 0));
      return {
        "Cliente": cli?.nombre_completo ?? "",
        "Código": cli?.codigo_cliente ?? "",
        "Asesor": aseMap.get(c.asesor_id) ?? "",
        "Crédito #": c.numero_credito,
        "Prestado": Number(c.monto_prestado),
        "Interés": Number(c.interes_valor),
        "Seguro": Number(c.seguro_valor),
        "Total cobrar": Number(c.total_a_cobrar),
        "Total pagado": Number(c.total_pagado ?? 0),
        "Saldo pendiente": Number(c.saldo_pendiente),
        "Cuota": Number(c.valor_cuota),
        "Cuotas pagadas": Number(c.cuotas_pagadas ?? 0),
        "Cuotas pendientes": pendientes,
        "Mora (días)": Number(c.dias_atraso ?? 0),
        "Estado": c.estado,
        "Refinanciado": c.tipo_credito !== "nuevo" ? "Sí" : "No",
        "Fecha inicio": c.fecha_inicio,
        "Fecha fin estimada": c.fecha_fin_estimada ?? "",
      };
    });

  await audit(userId, "cartera", filters);
  return rows;
}

export async function exportPagosData(userId: string, filters: ExportFilters) {
  const { asesorFilter } = await scopeAsesores(userId, filters.asesor_id);
  let q = supabaseAdmin
    .from("pagos")
    .select(
      "id, fecha_pago, hora_pago, cliente_id, credito_id, monto_abono, metodo_pago, saldo_restante, asesor_id, anulado",
    )
    .order("fecha_pago", { ascending: false })
    .order("hora_pago", { ascending: false });
  if (asesorFilter) q = q.eq("asesor_id", asesorFilter);
  if (filters.cliente_id) q = q.eq("cliente_id", filters.cliente_id);
  if (filters.fecha_desde) q = q.gte("fecha_pago", filters.fecha_desde);
  if (filters.fecha_hasta) q = q.lte("fecha_pago", filters.fecha_hasta);
  const { data: pagos, error } = await q;
  if (error) throw new Error(error.message);

  const clienteIds = Array.from(new Set((pagos ?? []).map((p) => p.cliente_id)));
  const creditoIds = Array.from(new Set((pagos ?? []).map((p) => p.credito_id)));
  const asesorIds = Array.from(new Set((pagos ?? []).map((p) => p.asesor_id)));

  const [{ data: clientes }, { data: creditos }, { data: profiles }] = await Promise.all([
    supabaseAdmin
      .from("clientes")
      .select("id, nombre_completo, codigo_cliente")
      .in("id", clienteIds.length ? clienteIds : ["00000000-0000-0000-0000-000000000000"]),
    supabaseAdmin
      .from("creditos")
      .select("id, numero_credito, valor_cuota")
      .in("id", creditoIds.length ? creditoIds : ["00000000-0000-0000-0000-000000000000"]),
    supabaseAdmin
      .from("profiles")
      .select("id, nombre_completo")
      .in("id", asesorIds.length ? asesorIds : ["00000000-0000-0000-0000-000000000000"]),
  ]);
  const cliMap = new Map((clientes ?? []).map((c) => [c.id, c]));
  const crMap = new Map((creditos ?? []).map((c) => [c.id, c]));
  const aseMap = new Map((profiles ?? []).map((p) => [p.id, p.nombre_completo]));

  const rows = (pagos ?? []).map((p) => {
    const cli = cliMap.get(p.cliente_id);
    const cr = crMap.get(p.credito_id);
    return {
      "Fecha": p.fecha_pago,
      "Hora": (p.hora_pago ?? "").toString().slice(0, 5),
      "Cliente": cli?.nombre_completo ?? "",
      "Código": cli?.codigo_cliente ?? "",
      "Crédito #": cr?.numero_credito ?? "",
      "Valor cuota": Number(cr?.valor_cuota ?? 0),
      "Valor pagado": Number(p.monto_abono),
      "Método pago": p.metodo_pago,
      "Saldo restante": Number(p.saldo_restante),
      "Asesor": aseMap.get(p.asesor_id) ?? "",
      "Estado": p.anulado ? "Anulado" : "OK",
    };
  });

  await audit(userId, "pagos", filters);
  return rows;
}

export async function exportCierreCajaData(
  userId: string,
  filters: ExportFilters,
) {
  const { admin, asesorFilter } = await scopeAsesores(userId, filters.asesor_id);
  const desde = filters.fecha_desde ?? new Date().toISOString().slice(0, 10);
  const hasta = filters.fecha_hasta ?? desde;

  // Pagos en rango
  let qp = supabaseAdmin
    .from("pagos")
    .select("asesor_id, fecha_pago, monto_abono, metodo_pago, anulado")
    .gte("fecha_pago", desde)
    .lte("fecha_pago", hasta)
    .eq("anulado", false);
  if (asesorFilter) qp = qp.eq("asesor_id", asesorFilter);
  const { data: pagos, error: e1 } = await qp;
  if (e1) throw new Error(e1.message);

  let qm = supabaseAdmin
    .from("multas")
    .select("asesor_id, fecha_multa, valor_multa, pagada")
    .gte("fecha_multa", desde)
    .lte("fecha_multa", hasta)
    .eq("pagada", true);
  if (asesorFilter) qm = qm.eq("asesor_id", asesorFilter);
  const { data: multas } = await qm;

  let qg = supabaseAdmin
    .from("gastos")
    .select("asesor_id, fecha_gasto, monto, categoria")
    .gte("fecha_gasto", desde)
    .lte("fecha_gasto", hasta);
  if (asesorFilter) qg = qg.eq("asesor_id", asesorFilter);
  const { data: gastos } = await qg;

  // Group by asesor+fecha
  type Bucket = {
    fecha: string; asesor_id: string;
    efectivo: number; yape: number; bcp: number; plin: number; otros: number;
    multas: number; gastos: number;
  };
  const key = (f: string, a: string) => `${f}|${a}`;
  const bk = new Map<string, Bucket>();
  const get = (f: string, a: string): Bucket => {
    const k = key(f, a);
    let b = bk.get(k);
    if (!b) {
      b = { fecha: f, asesor_id: a, efectivo: 0, yape: 0, bcp: 0, plin: 0, otros: 0, multas: 0, gastos: 0 };
      bk.set(k, b);
    }
    return b;
  };
  for (const p of pagos ?? []) {
    const b = get(p.fecha_pago, p.asesor_id);
    const m = Number(p.monto_abono);
    switch (p.metodo_pago) {
      case "efectivo": b.efectivo += m; break;
      case "yape": b.yape += m; break;
      case "bcp": b.bcp += m; break;
      case "plin": b.plin += m; break;
      default: b.otros += m;
    }
  }
  for (const m of multas ?? []) get(m.fecha_multa, m.asesor_id).multas += Number(m.valor_multa);
  for (const g of gastos ?? []) {
    if (g.categoria !== "deposito" && g.categoria !== "retiro") {
      get(g.fecha_gasto, g.asesor_id).gastos += Number(g.monto);
    }
  }

  const asesorIds = Array.from(new Set([...bk.values()].map((b) => b.asesor_id)));
  const { data: profiles } = await supabaseAdmin
    .from("profiles")
    .select("id, nombre_completo")
    .in("id", asesorIds.length ? asesorIds : ["00000000-0000-0000-0000-000000000000"]);
  const aseMap = new Map((profiles ?? []).map((p) => [p.id, p.nombre_completo]));

  const rows = [...bk.values()]
    .sort((a, b) => (a.fecha === b.fecha ? 0 : a.fecha < b.fecha ? 1 : -1))
    .map((b) => {
      const cobrado = b.efectivo + b.yape + b.bcp + b.plin + b.otros;
      return {
        "Fecha": b.fecha,
        "Asesor": aseMap.get(b.asesor_id) ?? "",
        "Cobrado efectivo": b.efectivo,
        "Cobrado Yape": b.yape,
        "Cobrado BCP": b.bcp,
        "Cobrado Plin": b.plin,
        "Otros": b.otros,
        "Multas": b.multas,
        "Gastos": b.gastos,
        "Caja neta": cobrado + b.multas - b.gastos,
      };
    });

  await audit(userId, "cierre_caja", { ...filters, admin });
  return rows;
}
