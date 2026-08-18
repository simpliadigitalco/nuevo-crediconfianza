import { supabaseAdmin } from "@/integrations/supabase/client.server";

const DIAS: Record<string, number> = { diario: 1, semanal: 7, quincenal: 15 };

// Servidor en UTC (Vercel); el negocio opera en UTC-5 (Perú/Colombia).
function hoyISO(): string {
  const d = new Date(Date.now() - 5 * 60 * 60 * 1000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

function diffDias(a: string, b: string): number {
  const da = new Date(a + "T00:00:00").getTime();
  const db = new Date(b + "T00:00:00").getTime();
  return Math.floor((db - da) / 86400000);
}

function contarDiasHabiles(desde: string, hasta: string): number {
  const dDesde = new Date(desde + "T00:00:00");
  const dHasta = new Date(hasta + "T00:00:00");
  if (dHasta < dDesde) return 0;
  let count = 0;
  const temp = new Date(dDesde);
  while (temp <= dHasta) {
    if (temp.getDay() !== 0) { // 0 = Domingo
      count++;
    }
    temp.setDate(temp.getDate() + 1);
  }
  return count;
}

function agregarDiasHabiles(fecha: string, n: number): string {
  const d = new Date(fecha + "T00:00:00");
  let count = 0;
  while (count < n) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() !== 0) { // No es Domingo
      count++;
    }
  }
  return d.toISOString().slice(0, 10);
}

async function assertAdmin(userId: string) {
  const { data, error } = await supabaseAdmin
    .from("user_roles")
    .select("id")
    .eq("user_id", userId)
    .eq("role", "admin")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("No tienes permisos de administrador");
}

export interface AsesorClienteResumen {
  id: string;
  codigo: string;
  nombre: string;
  telefono: string | null;
  barrio: string | null;
  estado: "por_cobrar" | "al_dia" | "atrasado" | "sin_credito";
  saldo_pendiente: number;
  valor_cuota: number;
  cuota_hoy: number;
  pagado_hoy: number;
  monto_a_cobrar_hoy: number;
  atraso_periodos: number;
  dias_atraso: number;
}

export interface AsesorPanelResponse {
  asesor: {
    id: string;
    nombre: string;
    email: string;
    telefono: string | null;
    activo: boolean;
  };
  financiera: {
    interes_default: number;
    interes_minimo: number;
    interes_maximo: number;
    allowed_frequencies: string[];
    allowed_terms: { diario: number[]; semanal: number[]; quincenal: number[] };
    quincenal_enabled: boolean;
  };
  hoy: {
    fecha: string;
    cobrado: number;
    num_pagos: number;
    clientes_cobrados: number;
    por_cobrar_total: number;
    por_cobrar_clientes: number;
    pagados_hoy: number;
    nuevos_clientes: number;
    refinanciaciones: number;
    multas_cobradas: number;
    gastos: number;
    caja_neta: number;
    prestado_hoy?: number;
    creditos_nuevos_hoy?: number;
  };
  totales: {
    cartera: number;
    total_prestado: number;
    esperado_recuperar: number;
    total_recogido: number;
    clientes_activos: number;
    creditos_activos: number;
    mora_creditos: number;
    mora_monto: number;
  };
  sync: {
    pendientes: number;
  };
  clientes: AsesorClienteResumen[];
}

export async function getAsesorPanelServer(
  adminId: string,
  asesorId: string,
): Promise<AsesorPanelResponse> {
  await assertAdmin(adminId);

  const today = hoyISO();

  const [
    { data: profile, error: ePr },
    { data: clientes },
    { data: creditos },
    { data: pagosHoy },
    { data: multasHoy },
    { data: gastosHoy },
    { data: pagosTotales },
    { data: nuevosClientes },
    { data: refisHoy },
    { data: pagosNoSync },
    { data: asesorCfg },
    { data: globalCfg },
    { data: creditosHoy },
  ] = await Promise.all([
    supabaseAdmin
      .from("profiles")
      .select("id, nombre_completo, email, telefono, activo")
      .eq("id", asesorId)
      .maybeSingle(),
    supabaseAdmin
      .from("clientes")
      .select("id, codigo_cliente, nombre_completo, telefono, barrio, activo, created_at")
      .eq("asesor_id", asesorId)
      .is("deleted_at", null),
    supabaseAdmin
      .from("creditos")
      .select(
        "id, cliente_id, estado, saldo_pendiente, valor_cuota, total_a_cobrar, monto_prestado, " +
          "frecuencia_pago, fecha_inicio, numero_cuotas, cuotas_pagadas, cuotas_esperadas, dias_atraso",
      )
      .eq("asesor_id", asesorId)
      .is("deleted_at", null),
    supabaseAdmin
      .from("pagos")
      .select("credito_id, cliente_id, monto_abono")
      .eq("asesor_id", asesorId)
      .eq("fecha_pago", today)
      .eq("anulado", false),
    supabaseAdmin
      .from("multas")
      .select("valor_multa, pagada")
      .eq("asesor_id", asesorId)
      .eq("fecha_multa", today),
    supabaseAdmin
      .from("gastos")
      .select("monto")
      .eq("asesor_id", asesorId)
      .eq("fecha_gasto", today),
    supabaseAdmin
      .from("pagos")
      .select("monto_abono")
      .eq("asesor_id", asesorId)
      .eq("anulado", false),
    supabaseAdmin
      .from("clientes")
      .select("id")
      .eq("asesor_id", asesorId)
      .gte("created_at", `${today}T00:00:00-05:00`)
      .lte("created_at", `${today}T23:59:59.999-05:00`)
      .is("deleted_at", null),
    supabaseAdmin
      .from("refinanciaciones")
      .select("id")
      .eq("created_by", asesorId)
      .gte("created_at", `${today}T00:00:00-05:00`)
      .lte("created_at", `${today}T23:59:59.999-05:00`),
    supabaseAdmin
      .from("pagos")
      .select("id", { count: "exact", head: true })
      .eq("asesor_id", asesorId)
      .eq("sincronizado", false),
    (supabaseAdmin as any)
      .from("configuracion_asesor")
      .select("interes_default, interes_minimo, interes_maximo, allowed_frequencies, allowed_terms, quincenal_enabled")
      .eq("asesor_id", asesorId)
      .maybeSingle(),
    supabaseAdmin
      .from("configuracion_global")
      .select("interes_default, interes_minimo, interes_maximo, quincenal_habilitado")
      .limit(1)
      .maybeSingle(),
    supabaseAdmin
      .from("creditos")
      .select("monto_prestado, tipo_credito")
      .eq("asesor_id", asesorId)
      .is("deleted_at", null)
      .gte("created_at", `${today}T00:00:00-05:00`)
      .lte("created_at", `${today}T23:59:59.999-05:00`),
  ]);

  if (ePr) throw new Error(ePr.message);
  if (!profile) throw new Error("Asesor no encontrado");

  const cliList = (clientes ?? []) as any[];
  const credList = (creditos ?? []) as any[];
  const pagosHoyList = (pagosHoy ?? []) as any[];
  const multasList = (multasHoy ?? []) as any[];
  const gastosList = (gastosHoy ?? []) as any[];


  // Mapas auxiliares
  const pagadoHoyByCred = new Map<string, number>();
  const clientesConPagoHoy = new Set<string>();
  for (const p of pagosHoyList) {
    pagadoHoyByCred.set(
      p.credito_id,
      (pagadoHoyByCred.get(p.credito_id) ?? 0) + Number(p.monto_abono),
    );
    clientesConPagoHoy.add(p.cliente_id);
  }

  // Resumen clientes + estado
  const resumen: AsesorClienteResumen[] = cliList.map((c: any) => {
    const credito = credList.find(
      (x: any) => x.cliente_id === c.id && x.estado === "activo",
    );
    if (!credito) {
      return {
        id: c.id,
        codigo: c.codigo_cliente,
        nombre: c.nombre_completo,
        telefono: c.telefono ?? null,
        barrio: c.barrio ?? null,
        estado: "sin_credito",
        saldo_pendiente: 0,
        valor_cuota: 0,
        cuota_hoy: 0,
        pagado_hoy: 0,
        monto_a_cobrar_hoy: 0,
        atraso_periodos: 0,
        dias_atraso: 0,
      };
    }
    const esDiario = credito.frecuencia_pago === "diario";
    let cuotasEsperadas = 0;
    if (esDiario) {
      const habiles = contarDiasHabiles(credito.fecha_inicio, today);
      const transcurridos = habiles - 1;
      cuotasEsperadas = transcurridos >= 0
        ? Math.min(transcurridos + 1, credito.numero_cuotas)
        : 0;
    } else {
      const dF = DIAS[credito.frecuencia_pago] ?? 1;
      const transcurridos = diffDias(credito.fecha_inicio, today);
      cuotasEsperadas = transcurridos >= 0
        ? Math.min(Math.floor(transcurridos / dF) + 1, credito.numero_cuotas)
        : 0;
    }
    const atrasoPeriodos = Math.max(
      0,
      cuotasEsperadas - Number(credito.cuotas_pagadas ?? 0),
    );
    const cuota = Number(credito.valor_cuota);
    const saldo = Number(credito.saldo_pendiente);
    const pagadoHoy = pagadoHoyByCred.get(credito.id) ?? 0;
    const cuotaHoy = atrasoPeriodos > 0 ? Math.min(saldo, cuota * atrasoPeriodos) : 0;
    const aCobrar = Math.max(0, cuotaHoy - pagadoHoy);
    const estado: AsesorClienteResumen["estado"] =
      atrasoPeriodos >= 2
        ? "atrasado"
        : aCobrar > 0
          ? "por_cobrar"
          : "al_dia";
    return {
      id: c.id,
      codigo: c.codigo_cliente,
      nombre: c.nombre_completo,
      telefono: c.telefono ?? null,
      barrio: c.barrio ?? null,
      estado,
      saldo_pendiente: saldo,
      valor_cuota: cuota,
      cuota_hoy: cuotaHoy,
      pagado_hoy: pagadoHoy,
      monto_a_cobrar_hoy: aCobrar,
      atraso_periodos: atrasoPeriodos,
      dias_atraso: Number(credito.dias_atraso ?? 0),
    };
  });

  const cobrado = pagosHoyList.reduce((s, p: any) => s + Number(p.monto_abono), 0);
  const gastos = gastosList.reduce((s, g: any) => s + Number(g.monto), 0);
  const multasCobradas = multasList
    .filter((m: any) => m.pagada)
    .reduce((s, m: any) => s + Number(m.valor_multa), 0);

  const cartera = credList
    .filter((c: any) => c.estado === "activo")
    .reduce((s: number, c: any) => s + Number(c.saldo_pendiente), 0);

  // Saldo "enrollado" en refinanciaciones/ampliaciones de este asesor, para no
  // contar el mismo dinero dos veces en los totales históricos.
  const credIds = credList.map((c: any) => c.id);
  let saldoEnrollado = 0;
  if (credIds.length > 0) {
    const { data: refisDedup } = await supabaseAdmin
      .from("refinanciaciones")
      .select("saldo_anterior")
      .in("nuevo_credito_id", credIds);
    saldoEnrollado = (refisDedup ?? []).reduce(
      (s: number, r: any) => s + Number(r.saldo_anterior ?? 0),
      0,
    );
  }

  // Históricos (todos los créditos: activos, cancelados, refinanciados, vencidos)
  const esperadoRecuperar = Math.max(
    0,
    credList.reduce((s: number, c: any) => s + Number(c.total_a_cobrar ?? 0), 0) - saldoEnrollado,
  );
  const totalPrestado = Math.max(
    0,
    credList.reduce((s: number, c: any) => s + Number(c.monto_prestado ?? 0), 0) - saldoEnrollado,
  );
  const totalRecogido = (pagosTotales ?? []).reduce(
    (s: number, p: any) => s + Number(p.monto_abono),
    0,
  );
  const creditosActivos = credList.filter((c: any) => c.estado === "activo");
  const mora = resumen.filter((r) => r.estado === "atrasado");
  const moraMonto = mora.reduce((s, r) => s + r.cuota_hoy, 0);
  const porCobrar = resumen.filter(
    (r) => r.estado === "por_cobrar" || r.estado === "atrasado",
  );
  const terms = (asesorCfg as any)?.allowed_terms ?? { diario: [20, 24], semanal: [4], quincenal: [2] };
  const quincenal = Boolean((asesorCfg as any)?.quincenal_enabled ?? (globalCfg as any)?.quincenal_habilitado ?? false);
  const frequencies = Array.isArray((asesorCfg as any)?.allowed_frequencies)
    ? (asesorCfg as any).allowed_frequencies
    : ["diario", "semanal", ...(quincenal ? ["quincenal"] : [])];

  return {
    asesor: {
      id: profile.id,
      nombre: profile.nombre_completo,
      email: profile.email,
      telefono: profile.telefono ?? null,
      activo: profile.activo,
    },
    financiera: {
      interes_default: Number((asesorCfg as any)?.interes_default ?? (globalCfg as any)?.interes_default ?? 20),
      interes_minimo: Number((asesorCfg as any)?.interes_minimo ?? (asesorCfg as any)?.interes_default ?? (globalCfg as any)?.interes_minimo ?? 20),
      interes_maximo: Number((asesorCfg as any)?.interes_maximo ?? (asesorCfg as any)?.interes_default ?? (globalCfg as any)?.interes_maximo ?? 20),
      allowed_frequencies: frequencies,
      allowed_terms: {
        diario: Array.isArray(terms.diario) ? terms.diario.map(Number) : [20, 24],
        semanal: Array.isArray(terms.semanal) ? terms.semanal.map(Number) : [4],
        quincenal: Array.isArray(terms.quincenal) ? terms.quincenal.map(Number) : [2],
      },
      quincenal_enabled: quincenal,
    },
    hoy: {
      fecha: today,
      cobrado,
      num_pagos: pagosHoyList.length,
      clientes_cobrados: clientesConPagoHoy.size,
      por_cobrar_total: porCobrar.reduce((s, r) => s + r.monto_a_cobrar_hoy, 0),
      por_cobrar_clientes: porCobrar.length,
      pagados_hoy: clientesConPagoHoy.size,
      nuevos_clientes: (nuevosClientes ?? []).length,
      refinanciaciones: (refisHoy ?? []).length,
      multas_cobradas: multasCobradas,
      gastos,
      caja_neta: cobrado - gastos,
      prestado_hoy: (creditosHoy ?? []).reduce((s: number, c: any) => s + Number(c.monto_prestado ?? 0), 0),
      creditos_nuevos_hoy: (creditosHoy ?? []).length,
    },
    totales: {
      cartera,
      total_prestado: totalPrestado,
      esperado_recuperar: esperadoRecuperar,
      total_recogido: totalRecogido,
      clientes_activos: cliList.filter((c: any) => c.activo).length,
      creditos_activos: creditosActivos.length,
      mora_creditos: mora.length,
      mora_monto: moraMonto,
    },
    sync: {
      pendientes: (pagosNoSync as any)?.length ?? 0,
    },
    clientes: resumen.sort((a, b) => b.monto_a_cobrar_hoy - a.monto_a_cobrar_hoy),
  };
}

export interface MovimientoCierre {
  hora: string;
  tipo: "pago" | "multa" | "gasto" | "desembolso" | "deposito" | "retiro";
  cliente: string | null;
  concepto: string;
  metodo: string | null;
  monto: number;
  signo: 1 | -1 | 0;
}

export interface CierreCajaResponse {
  fecha: string;
  asesor: { id: string; nombre: string; email: string };
  por_metodo: {
    efectivo: number;
    yape: number;
    bcp: number;
    plin: number;
  };
  total_recaudado: number;
  num_pagos: number;
  clientes_cobrados: number;
  multas_cobradas: number;
  gastos: number;
  depositos: number;
  retiros: number;
  desembolso_nuevos: number;
  desembolso_adicional: number;
  creditos_nuevos_count: number;
  refinanciados_count: number;
  caja_neta: number;
  movimientos: MovimientoCierre[];
}

export async function getCierreCajaServer(
  adminId: string,
  input: { asesor_id: string; fecha: string },
): Promise<CierreCajaResponse> {
  await assertAdmin(adminId);

  const { asesor_id, fecha } = input;
  const inicioISO = `${fecha}T00:00:00-05:00`;
  const finISO = `${fecha}T23:59:59.999-05:00`;

  const [
    { data: profile },
    { data: pagos },
    { data: multas },
    { data: gastos },
    { data: creditos },
    { data: refis }
  ] = await Promise.all([
    supabaseAdmin
      .from("profiles")
      .select("id, nombre_completo, email")
      .eq("id", asesor_id)
      .maybeSingle(),
    supabaseAdmin
      .from("pagos")
      .select(
        "id, monto_abono, metodo_pago, fecha_pago, hora_pago, cliente_id, " +
          "credito_id, clientes:cliente_id (nombre_completo, codigo_cliente), " +
          "creditos:credito_id (numero_credito)",
      )
      .eq("asesor_id", asesor_id)
      .eq("fecha_pago", fecha)
      .eq("anulado", false)
      .order("hora_pago", { ascending: false }),
    supabaseAdmin
      .from("multas")
      .select(
        "id, valor_multa, motivo, pagada, fecha_multa, created_at, " +
          "clientes:cliente_id (nombre_completo)",
      )
      .eq("asesor_id", asesor_id)
      .eq("fecha_multa", fecha),
    supabaseAdmin
      .from("gastos")
      .select("id, monto, descripcion, categoria, fecha_gasto, created_at")
      .eq("asesor_id", asesor_id)
      .eq("fecha_gasto", fecha)
      .order("created_at", { ascending: false }),
    supabaseAdmin
      .from("creditos")
      .select(
        "id, monto_prestado, total_a_cobrar, tipo_credito, created_at, " +
          "clientes:cliente_id (nombre_completo), numero_credito"
      )
      .eq("asesor_id", asesor_id)
      .gte("created_at", inicioISO)
      .lte("created_at", finISO)
      .is("deleted_at", null),
    supabaseAdmin
      .from("refinanciaciones")
      .select(
        "id, monto_adicional, fecha_operacion, created_at, clientes:cliente_id (nombre_completo)"
      )
      .eq("created_by", asesor_id)
      .gte("fecha_operacion", inicioISO)
      .lte("fecha_operacion", finISO),
  ]);

  if (!profile) throw new Error("Asesor no encontrado");

  const pagosList = pagos ?? [];
  const multasList = multas ?? [];
  const gastosList = gastos ?? [];
  const creditosList = creditos ?? [];
  const refisList = refis ?? [];

  const porMetodo = { efectivo: 0, yape: 0, bcp: 0, plin: 0 };
  const clientesSet = new Set<string>();
  for (const p of pagosList) {
    const m = (p as any).metodo_pago as keyof typeof porMetodo;
    if (porMetodo[m] !== undefined) porMetodo[m] += Number((p as any).monto_abono);
    clientesSet.add((p as any).cliente_id);
  }
  const totalRecaudado = pagosList.reduce(
    (s: number, p: any) => s + Number(p.monto_abono),
    0,
  );
  const multasCobradas = multasList
    .filter((m: any) => m.pagada)
    .reduce((s: number, m: any) => s + Number(m.valor_multa), 0);
  const actualGastos = gastosList.filter((g: any) => g.categoria !== "deposito" && g.categoria !== "retiro");
  const depositosList = gastosList.filter((g: any) => g.categoria === "deposito");
  const retirosList = gastosList.filter((g: any) => g.categoria === "retiro");

  const gastosTotal = actualGastos.reduce((s: number, g: any) => s + Number(g.monto), 0);
  const depositosTotal = depositosList.reduce((s: number, d: any) => s + Number(d.monto), 0);
  const retirosTotal = retirosList.reduce((s: number, r: any) => s + Number(r.monto), 0);

  const creditosNuevos = creditosList.filter((c: any) => c.tipo_credito === "nuevo");
  const creditosRefinanciados = creditosList.filter((c: any) => c.tipo_credito !== "nuevo");

  const desembolsoNuevos = creditosNuevos.reduce((s: number, c: any) => s + Number(c.monto_prestado ?? 0), 0);
  const desembolsoAdicional = refisList.reduce((s: number, r: any) => s + Number(r.monto_adicional ?? 0), 0);

  const movs: MovimientoCierre[] = [];
  for (const p of pagosList as any[]) {
    movs.push({
      hora: String(p.hora_pago ?? "").slice(0, 5),
      tipo: "pago",
      cliente: p.clientes?.nombre_completo ?? null,
      concepto: p.creditos?.numero_credito ?? "Pago de cuota",
      metodo: p.metodo_pago,
      monto: Number(p.monto_abono),
      signo: 1,
    });
  }
  for (const m of multasList as any[]) {
    movs.push({
      hora: String(m.created_at ?? "").slice(11, 16),
      tipo: "multa",
      cliente: m.clientes?.nombre_completo ?? null,
      concepto: `Multa: ${m.motivo}`,
      metodo: null,
      monto: Number(m.valor_multa),
      signo: m.pagada ? 1 : 0 as any,
    });
  }
  for (const g of actualGastos as any[]) {
    movs.push({
      hora: String(g.created_at ?? "").slice(11, 16),
      tipo: "gasto",
      cliente: null,
      concepto: g.descripcion,
      metodo: g.categoria,
      monto: Number(g.monto),
      signo: -1,
    });
  }
  for (const d of depositosList as any[]) {
    movs.push({
      hora: String(d.created_at ?? "").slice(11, 16),
      tipo: "deposito",
      cliente: null,
      concepto: d.descripcion,
      metodo: "efectivo",
      monto: Number(d.monto),
      signo: 1,
    });
  }
  for (const r of retirosList as any[]) {
    movs.push({
      hora: String(r.created_at ?? "").slice(11, 16),
      tipo: "retiro",
      cliente: null,
      concepto: r.descripcion,
      metodo: "efectivo",
      monto: Number(r.monto),
      signo: -1,
    });
  }
  for (const c of creditosNuevos as any[]) {
    movs.push({
      hora: String(c.created_at ?? "").slice(11, 16),
      tipo: "desembolso",
      cliente: c.clientes?.nombre_completo ?? null,
      concepto: `Desembolso nuevo: ${c.numero_credito}`,
      metodo: "efectivo",
      monto: Number(c.monto_prestado),
      signo: -1,
    });
  }
  for (const r of refisList as any[]) {
    if (Number(r.monto_adicional ?? 0) > 0) {
      movs.push({
        hora: String(r.created_at ?? "").slice(11, 16),
        tipo: "desembolso",
        cliente: r.clientes?.nombre_completo ?? null,
        concepto: `Desembolso refinanciación`,
        metodo: "efectivo",
        monto: Number(r.monto_adicional),
        signo: -1,
      });
    }
  }
  movs.sort((a, b) => (a.hora < b.hora ? 1 : -1));

  return {
    fecha,
    asesor: {
      id: profile.id,
      nombre: profile.nombre_completo,
      email: profile.email,
    },
    por_metodo: porMetodo,
    total_recaudado: totalRecaudado,
    num_pagos: pagosList.length,
    clientes_cobrados: clientesSet.size,
    multas_cobradas: multasCobradas,
    gastos: gastosTotal,
    depositos: depositosTotal,
    retiros: retirosTotal,
    desembolso_nuevos: desembolsoNuevos,
    desembolso_adicional: desembolsoAdicional,
    creditos_nuevos_count: creditosNuevos.length,
    refinanciados_count: creditosRefinanciados.length,
    caja_neta: totalRecaudado + depositosTotal - gastosTotal - desembolsoNuevos - desembolsoAdicional - retirosTotal,
    movimientos: movs,
  };
}
