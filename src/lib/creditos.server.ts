import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { resolveInteresPolicy, validarInteres, validarPlazo } from "./interes.server";

export type Frecuencia = "diario" | "semanal" | "quincenal";

const DIAS: Record<Frecuencia, number> = { diario: 1, semanal: 7, quincenal: 15 };
const r2 = (n: number) => Math.round(n * 100) / 100;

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

// El servidor corre en UTC (Vercel). El negocio opera en zona horaria UTC-5
// (Perú/Colombia, sin horario de verano). Calculamos fecha y hora locales
// restando el offset para que la hora del pago y "hoy" no salgan desfasadas.
const TZ_OFFSET_MS = 5 * 60 * 60 * 1000;

function ahoraLocal(): Date {
  return new Date(Date.now() - TZ_OFFSET_MS);
}

function hoyISO(): string {
  const d = ahoraLocal();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

function horaActual(): string {
  const d = ahoraLocal();
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}:00`;
}

function generarNumeroCredito(): string {
  const d = new Date();
  const yy = String(d.getFullYear()).slice(-2);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `CR-${yy}${mm}${dd}-${Math.floor(1000 + Math.random() * 9000)}`;
}

async function isAdmin(userId: string) {
  const { data } = await supabaseAdmin
    .from("user_roles")
    .select("role")
    .eq("user_id", userId);
  return (data ?? []).some((r) => r.role === "admin");
}

async function assertClienteAccess(userId: string, clienteId: string) {
  const admin = await isAdmin(userId);
  const { data: cliente, error } = await supabaseAdmin
    .from("clientes")
    .select("id, asesor_id, permitir_quincenal")
    .eq("id", clienteId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!cliente) throw new Error("Cliente no encontrado");
  if (!admin && cliente.asesor_id !== userId) {
    throw new Error("No tienes permiso sobre este cliente");
  }
  return cliente;
}

export interface CrearCreditoInput {
  cliente_id: string;
  monto_prestado: number;
  interes_porcentaje: number;
  seguro_valor: number;
  frecuencia_pago: Frecuencia;
  numero_cuotas: number;
  fecha_inicio: string;
}

export async function crearCreditoServer(userId: string, input: CrearCreditoInput) {
  const cliente = await assertClienteAccess(userId, input.cliente_id);

  // Restringir quincenal solo a administradores
  if (input.frecuencia_pago === "quincenal") {
    const { data: roleData } = await supabaseAdmin
      .from("user_roles")
      .select("role")
      .eq("user_id", userId)
      .eq("role", "admin")
      .maybeSingle();
    if (!roleData) {
      throw new Error("La frecuencia quincenal solo puede ser habilitada por el Administrador");
    }
  }

  // Validar que no exista crédito activo
  const { count, error: eCount } = await supabaseAdmin
    .from("creditos")
    .select("id", { count: "exact", head: true })
    .eq("cliente_id", input.cliente_id)
    .eq("estado", "activo")
    .is("deleted_at", null);
  if (eCount) throw new Error(eCount.message);
  if ((count ?? 0) > 0) throw new Error("El cliente ya tiene un crédito activo");

  // ¿Es una RENOVACIÓN? El cliente ya terminó de pagar por completo un crédito
  // anterior y ahora se le presta de nuevo. Guardamos el vínculo con ese crédito
  // en credito_padre_id para dejar la trazabilidad explícita.
  //
  // tipo_credito se queda en "nuevo" a propósito: es plata nueva desembolsada, y
  // ese campo alimenta el cierre de caja, el panel admin y las exportaciones
  // ("nuevos" vs "refinanciados"). Marcarlo distinto falsearía esos reportes.
  const { data: previoCancelado } = await supabaseAdmin
    .from("creditos")
    .select("id")
    .eq("cliente_id", input.cliente_id)
    .eq("estado", "cancelado")
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const monto = Number(input.monto_prestado);
  const seguro = Number(input.seguro_valor ?? 0);
  const cuotas = Number(input.numero_cuotas);
  if (!(monto > 0)) throw new Error("Monto inválido");
  if (!(cuotas >= 1 && cuotas <= 365)) throw new Error("N° de cuotas inválido");

  // === Interés controlado por admin (jerarquía cliente > asesor > global) ===
  // SEGURIDAD: ignoramos cualquier valor enviado desde el cliente. El servidor
  // resuelve y congela el porcentaje según la política administrativa vigente.
  const policy = await resolveInteresPolicy(input.cliente_id);
  if (!policy.allowed_frequencies.includes(input.frecuencia_pago)) {
    throw new Error("Frecuencia no habilitada por el administrador");
  }
  if (input.frecuencia_pago === "quincenal" && !policy.quincenal_enabled) {
    throw new Error("Frecuencia quincenal no habilitada por el administrador");
  }
  validarPlazo(input.frecuencia_pago, cuotas, policy.plazos);
  const interesPct = policy.interes_default;

  const interes_valor = r2(monto * (interesPct / 100));
  const total = r2(monto + interes_valor + seguro);
  const cuota = r2(total / cuotas);
  const plazo = cuotas * DIAS[input.frecuencia_pago];
  let fechaFinStr = "";
  if (input.frecuencia_pago === "diario") {
    fechaFinStr = agregarDiasHabiles(input.fecha_inicio, cuotas - 1);
  } else {
    const fin = new Date(input.fecha_inicio + "T00:00:00");
    fin.setDate(fin.getDate() + (cuotas - 1) * DIAS[input.frecuencia_pago]);
    fechaFinStr = fin.toISOString().slice(0, 10);
  }

  const { data: row, error } = await supabaseAdmin
    .from("creditos")
    .insert({
      numero_credito: generarNumeroCredito(),
      cliente_id: input.cliente_id,
      asesor_id: cliente.asesor_id,
      creado_por_usuario_id: userId,
      created_by: userId,
      updated_by: userId,
      monto_prestado: r2(monto),
      interes_porcentaje: interesPct,
      interes_valor,
      seguro_valor: r2(seguro),
      total_a_cobrar: total,
      saldo_pendiente: total,
      valor_cuota: cuota,
      frecuencia_pago: input.frecuencia_pago,
      numero_cuotas: cuotas,
      plazo_dias: input.frecuencia_pago === "diario" ? plazo : null,
      plazo_semanas: input.frecuencia_pago === "semanal" ? cuotas : null,
      fecha_inicio: input.fecha_inicio,
      fecha_fin_estimada: fechaFinStr,
      estado: "activo",
      tipo_credito: "nuevo",
      credito_padre_id: previoCancelado?.id ?? null,
      cuotas_esperadas: 0,
      cuotas_pagadas: 0,
      total_pagado: 0,
      dias_atraso: 0,
    })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return { ok: true, credito_id: row.id };
}

export interface RegistrarPagoInput {
  credito_id: string;
  monto_abono: number;
  metodo_pago: "efectivo" | "yape" | "bcp" | "plin";
  fecha_pago: string;
}

export async function registrarPagoServer(userId: string, input: RegistrarPagoInput) {
  const admin = await isAdmin(userId);

  const { data: credito, error: eC } = await supabaseAdmin
    .from("creditos")
    .select("*")
    .eq("id", input.credito_id)
    .is("deleted_at", null)
    .maybeSingle();
  if (eC) throw new Error(eC.message);
  if (!credito) throw new Error("Crédito no encontrado");
  if (!admin && credito.asesor_id !== userId) {
    throw new Error("No tienes permiso sobre este crédito");
  }
  if (credito.estado !== "activo") throw new Error("El crédito no está activo");

  const monto = Number(input.monto_abono);
  if (!(monto > 0)) throw new Error("Monto inválido");

  const saldoActual = Number(credito.saldo_pendiente);
  if (monto > saldoActual + 0.001) {
    throw new Error(`El abono supera el saldo (${saldoActual.toFixed(2)})`);
  }

  const saldoRestante = r2(saldoActual - monto);
  const cuota = Number(credito.valor_cuota);
  const totalPagadoNuevo = r2(Number(credito.total_pagado ?? 0) + monto);
  const cuotasPagadasNuevo = Math.min(
    credito.numero_cuotas,
    Math.floor(totalPagadoNuevo / cuota + 0.0001),
  );

  // Recalcular mora server-side
  const esDiario = credito.frecuencia_pago === "diario";
  const hoy = hoyISO();
  let cuotasEsperadas = 0;
  if (esDiario) {
    const habiles = contarDiasHabiles(credito.fecha_inicio, hoy);
    const trans = habiles - 1;
    cuotasEsperadas = trans >= 0
      ? Math.min(trans + 1, credito.numero_cuotas)
      : 0;
  } else {
    const dF = DIAS[credito.frecuencia_pago as Frecuencia];
    const trans = diffDias(credito.fecha_inicio, hoy);
    cuotasEsperadas = trans >= 0
      ? Math.min(Math.floor(trans / dF) + 1, credito.numero_cuotas)
      : 0;
  }

  const cuotasAtrasadas = Math.max(0, cuotasEsperadas - cuotasPagadasNuevo);
  
  let hoyEsDiaPago = false;
  const todayIsSunday = new Date(hoy + "T00:00:00").getDay() === 0;
  if (esDiario) {
    hoyEsDiaPago = !todayIsSunday && cuotasEsperadas > 0 && cuotasEsperadas <= credito.numero_cuotas;
  } else {
    const dF = DIAS[credito.frecuencia_pago as Frecuencia];
    const inicioMs = new Date(credito.fecha_inicio + "T00:00:00").getTime();
    const hoyMs = new Date(hoy + "T00:00:00").getTime();
    const diff = hoyMs - inicioMs;
    const transcurridos = Math.max(0, Math.floor(diff / 86400000));
    hoyEsDiaPago = transcurridos >= 0 && transcurridos % dF === 0 && transcurridos < credito.numero_cuotas * dF;
  }
  const cuotasVencidasPasadas = Math.max(0, cuotasAtrasadas - (hoyEsDiaPago ? 1 : 0));

  let diasAtraso = 0;
  if (cuotasVencidasPasadas > 0) {
    if (esDiario) {
      const fechaISO = agregarDiasHabiles(credito.fecha_inicio, cuotasPagadasNuevo);
      const habilesAtraso = contarDiasHabiles(fechaISO, hoy);
      diasAtraso = Math.max(0, habilesAtraso - 1);
    } else {
      const dF = DIAS[credito.frecuencia_pago as Frecuencia];
      const f = new Date(credito.fecha_inicio + "T00:00:00");
      f.setDate(f.getDate() + cuotasPagadasNuevo * dF);
      diasAtraso = Math.max(0, diffDias(f.toISOString().slice(0, 10), hoy));
    }
  }

  const cancelado = saldoRestante <= 0.001;

  const { error: eP } = await supabaseAdmin.from("pagos").insert({
    credito_id: credito.id,
    cliente_id: credito.cliente_id,
    asesor_id: credito.asesor_id,
    created_by: userId,
    monto_abono: monto,
    saldo_restante: saldoRestante,
    metodo_pago: input.metodo_pago,
    fecha_pago: input.fecha_pago,
    hora_pago: horaActual(),
    sincronizado: true,
    fecha_sincronizacion: new Date().toISOString(),
  });
  if (eP) throw new Error(eP.message);

  const { error: eU } = await supabaseAdmin
    .from("creditos")
    .update({
      saldo_pendiente: saldoRestante,
      total_pagado: totalPagadoNuevo,
      cuotas_pagadas: cuotasPagadasNuevo,
      cuotas_esperadas: cuotasEsperadas,
      dias_atraso: diasAtraso,
      estado: cancelado ? "cancelado" : "activo",
      habilitado_refinanciar: cancelado ? true : credito.habilitado_refinanciar,
      fecha_habilitacion_refinanciar: cancelado
        ? new Date().toISOString()
        : credito.fecha_habilitacion_refinanciar,
      updated_by: userId,
      updated_at: new Date().toISOString(),
    })
    .eq("id", credito.id);
  if (eU) throw new Error(eU.message);

  await supabaseAdmin
    .from("clientes")
    .update({
      ultimo_abono_fecha: input.fecha_pago,
      updated_by: userId,
      updated_at: new Date().toISOString(),
    })
    .eq("id", credito.cliente_id);

  return { ok: true, cancelado, saldo_restante: saldoRestante };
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

export interface ModificarCreditoInput {
  credito_id: string;
  fecha_inicio: string;
  monto_prestado: number;
  interes_porcentaje: number;
  valor_cuota: number;
  numero_cuotas: number;
  seguro_valor: number;
  saldo_pendiente: number;
}

export async function modificarCreditoAdminServer(adminUserId: string, input: ModificarCreditoInput) {
  await assertAdmin(adminUserId);

  const monto = Number(input.monto_prestado);
  const interesPct = Number(input.interes_porcentaje);
  const seguro = Number(input.seguro_valor ?? 0);
  const cuotas = Number(input.numero_cuotas);
  const saldo = Number(input.saldo_pendiente);
  const cuota = Number(input.valor_cuota);

  const interes_valor = r2(monto * (interesPct / 100));
  const total = r2(monto + interes_valor + seguro);

  // Obtener frecuencia actual y total_pagado
  const { data: credito, error: eC } = await supabaseAdmin
    .from("creditos")
    .select("frecuencia_pago, cuotas_pagadas, total_pagado")
    .eq("id", input.credito_id)
    .single();
  if (eC || !credito) throw new Error("Crédito no encontrado");

  const frec = credito.frecuencia_pago as Frecuencia;
  const dF = DIAS[frec];
  const plazo = cuotas * dF;

  // Recalcular cuotas_pagadas basadas en el nuevo valor de la cuota
  const nuevas_cuotas = cuotas;
  const nuevo_valor_cuota = cuota;
  const total_pagado = Number(credito.total_pagado ?? 0);
  const cuotasPagadasNuevo = Math.min(
    nuevas_cuotas,
    Math.floor(total_pagado / nuevo_valor_cuota + 0.0001)
  );

  let fechaFinStr = "";
  if (frec === "diario") {
    fechaFinStr = agregarDiasHabiles(input.fecha_inicio, cuotas - 1);
  } else {
    const fin = new Date(input.fecha_inicio + "T00:00:00");
    fin.setDate(fin.getDate() + (cuotas - 1) * dF);
    fechaFinStr = fin.toISOString().slice(0, 10);
  }

  // Recalcular cuotas esperadas y mora con días hábiles si es diario
  const esDiario = frec === "diario";
  const hoy = hoyISO();
  let cuotasEsperadas = 0;
  if (esDiario) {
    const habiles = contarDiasHabiles(input.fecha_inicio, hoy);
    const trans = habiles - 1;
    cuotasEsperadas = trans >= 0
      ? Math.min(trans + 1, cuotas)
      : 0;
  } else {
    const trans = diffDias(input.fecha_inicio, hoy);
    cuotasEsperadas = trans >= 0
      ? Math.min(Math.floor(trans / dF) + 1, cuotas)
      : 0;
  }

  const cuotasAtrasadas = Math.max(0, cuotasEsperadas - cuotasPagadasNuevo);
  
  let hoyEsDiaPago = false;
  const todayIsSunday = new Date(hoy + "T00:00:00").getDay() === 0;
  if (esDiario) {
    hoyEsDiaPago = !todayIsSunday && cuotasEsperadas > 0 && cuotasEsperadas <= cuotas;
  } else {
    const inicioMs = new Date(input.fecha_inicio + "T00:00:00").getTime();
    const hoyMs = new Date(hoy + "T00:00:00").getTime();
    const diff = hoyMs - inicioMs;
    const transcurridos = Math.max(0, Math.floor(diff / 86400000));
    hoyEsDiaPago = transcurridos >= 0 && transcurridos % dF === 0 && transcurridos < cuotas * dF;
  }
  const cuotasVencidasPasadas = Math.max(0, cuotasAtrasadas - (hoyEsDiaPago ? 1 : 0));

  let diasAtraso = 0;
  if (cuotasVencidasPasadas > 0) {
    if (esDiario) {
      const fechaISO = agregarDiasHabiles(input.fecha_inicio, cuotasPagadasNuevo);
      const habilesAtraso = contarDiasHabiles(fechaISO, hoy);
      diasAtraso = Math.max(0, habilesAtraso - 1);
    } else {
      const f = new Date(input.fecha_inicio + "T00:00:00");
      f.setDate(f.getDate() + cuotasPagadasNuevo * dF);
      diasAtraso = Math.max(0, diffDias(f.toISOString().slice(0, 10), hoy));
    }
  }

  const { error } = await supabaseAdmin
    .from("creditos")
    .update({
      fecha_inicio: input.fecha_inicio,
      monto_prestado: monto,
      interes_porcentaje: interesPct,
      interes_valor,
      seguro_valor: seguro,
      total_a_cobrar: total,
      saldo_pendiente: saldo,
      valor_cuota: cuota,
      numero_cuotas: cuotas,
      plazo_dias: frec === "diario" ? plazo : null,
      plazo_semanas: frec === "semanal" ? cuotas : null,
      fecha_fin_estimada: fechaFinStr,
      cuotas_pagadas: cuotasPagadasNuevo,
      cuotas_esperadas: cuotasEsperadas,
      dias_atraso: diasAtraso,
      updated_by: adminUserId,
      updated_at: new Date().toISOString(),
    })
    .eq("id", input.credito_id);

  if (error) throw new Error(error.message);
  return { success: true };
}

export async function eliminarCreditoAdminServer(adminUserId: string, creditoId: string) {
  await assertAdmin(adminUserId);

  // 1. Obtener la información del crédito que se va a eliminar
  const { data: credito, error: eGet } = await supabaseAdmin
    .from("creditos")
    .select("cliente_id, credito_padre_id, tipo_credito, monto_prestado")
    .eq("id", creditoId)
    .maybeSingle();
  if (eGet) throw new Error(eGet.message);
  if (!credito) throw new Error("Crédito no encontrado");

  // 2. Si el crédito era una refinanciación o ampliación, restaurar el crédito padre
  if (credito.credito_padre_id) {
    // Buscar el registro de la refinanciación
    const { data: refi, error: eRefi } = await supabaseAdmin
      .from("refinanciaciones")
      .select("id, credito_anterior_id, saldo_anterior")
      .eq("nuevo_credito_id", creditoId)
      .maybeSingle();

    if (refi) {
      // Eliminar primero el registro de refinanciación para no dejar referencias colgando
      await supabaseAdmin
        .from("refinanciaciones")
        .delete()
        .eq("id", refi.id);

      // Recalcular el crédito padre desde sus pagos reales: esto restaura
      // saldo_pendiente, total_pagado, cuotas_pagadas, cuotas_esperadas, mora
      // y estado (activo/cancelado + habilitado_refinanciar) de forma consistente.
      await recalcularCredito(refi.credito_anterior_id, adminUserId);
    }
  }

  // 3. Decrementar el contador de refinanciaciones del cliente si corresponde
  if (credito.tipo_credito === "refinanciacion" || credito.tipo_credito === "ampliacion") {
    const { data: cliente } = await supabaseAdmin
      .from("clientes")
      .select("total_refinanciaciones")
      .eq("id", credito.cliente_id)
      .maybeSingle();

    if (cliente) {
      const nuevoTotal = Math.max(0, (cliente.total_refinanciaciones ?? 0) - 1);
      await supabaseAdmin
        .from("clientes")
        .update({
          total_refinanciaciones: nuevoTotal,
          updated_at: new Date().toISOString(),
          updated_by: adminUserId,
        })
        .eq("id", credito.cliente_id);
    }
  }

  // 4. Marcar el crédito como eliminado (soft delete)
  const { error } = await supabaseAdmin
    .from("creditos")
    .update({
      deleted_at: new Date().toISOString(),
      updated_by: adminUserId,
    })
    .eq("id", creditoId);

  if (error) throw new Error(error.message);

  // 5. Anular los pagos asociados a este crédito
  await supabaseAdmin
    .from("pagos")
    .update({
      anulado: true,
      motivo_ajuste: "Crédito eliminado por Administrador",
      ajustado_por_admin: true,
      updated_at: new Date().toISOString(),
    })
    .eq("credito_id", creditoId);

  // 6. Eliminar multas asociadas
  await supabaseAdmin
    .from("multas")
    .delete()
    .eq("credito_id", creditoId);

  return { success: true };
}

async function actualizarUltimoAbonoCliente(clienteId: string, adminUserId: string) {
  const { data: ultPago } = await supabaseAdmin
    .from("pagos")
    .select("fecha_pago")
    .eq("cliente_id", clienteId)
    .eq("anulado", false)
    .order("fecha_pago", { ascending: false })
    .order("hora_pago", { ascending: false })
    .limit(1)
    .maybeSingle();

  await supabaseAdmin
    .from("clientes")
    .update({
      ultimo_abono_fecha: ultPago?.fecha_pago ?? null,
      updated_by: adminUserId,
      updated_at: new Date().toISOString(),
    })
    .eq("id", clienteId);
}

async function recalcularCredito(creditoId: string, adminUserId: string) {
  // 1. Obtener detalles del crédito
  const { data: credito, error: eC } = await supabaseAdmin
    .from("creditos")
    .select("*")
    .eq("id", creditoId)
    .single();
  if (eC || !credito) throw new Error("Crédito no encontrado para recalcular");

  // 2. Obtener todos los pagos activos ordenados
  const { data: pagos, error: eP } = await supabaseAdmin
    .from("pagos")
    .select("id, monto_abono, saldo_restante")
    .eq("credito_id", creditoId)
    .eq("anulado", false)
    .order("fecha_pago", { ascending: true })
    .order("hora_pago", { ascending: true })
    .order("created_at", { ascending: true });
  if (eP) throw new Error(eP.message);

  const totalPagos = pagos ?? [];

  // 3. Recalcular saldo_restante cronológicamente para cada pago
  let runningTotal = Number(credito.total_a_cobrar);
  for (const pago of totalPagos) {
    runningTotal = r2(runningTotal - Number(pago.monto_abono));
    if (Number(pago.saldo_restante) !== runningTotal) {
      await supabaseAdmin
        .from("pagos")
        .update({
          saldo_restante: runningTotal,
          updated_at: new Date().toISOString(),
        })
        .eq("id", pago.id);
    }
  }

  // 4. Calcular los nuevos totales del crédito
  const totalPagadoNuevo = totalPagos.reduce((s, p) => s + Number(p.monto_abono), 0);
  const saldoPendiente = r2(Number(credito.total_a_cobrar) - totalPagadoNuevo);
  const cuotasPagadasNuevo = Math.min(
    Number(credito.numero_cuotas),
    Math.floor(totalPagadoNuevo / Number(credito.valor_cuota) + 0.0001)
  );

  // Recalcular cuotas esperadas y mora
  const esDiario = credito.frecuencia_pago === "diario";
  const hoy = hoyISO();
  let cuotasEsperadas = 0;
  if (esDiario) {
    const habiles = contarDiasHabiles(credito.fecha_inicio, hoy);
    const trans = habiles - 1;
    cuotasEsperadas = trans >= 0
      ? Math.min(trans + 1, Number(credito.numero_cuotas))
      : 0;
  } else {
    const dF = DIAS[credito.frecuencia_pago as Frecuencia] ?? 1;
    const trans = diffDias(credito.fecha_inicio, hoy);
    cuotasEsperadas = trans >= 0
      ? Math.min(Math.floor(trans / dF) + 1, Number(credito.numero_cuotas))
      : 0;
  }

  const cuotasAtrasadas = Math.max(0, cuotasEsperadas - cuotasPagadasNuevo);
  
  let hoyEsDiaPago = false;
  const todayIsSunday = new Date(hoy + "T00:00:00").getDay() === 0;
  if (esDiario) {
    hoyEsDiaPago = !todayIsSunday && cuotasEsperadas > 0 && cuotasEsperadas <= Number(credito.numero_cuotas);
  } else {
    const dF = DIAS[credito.frecuencia_pago as Frecuencia] ?? 1;
    const inicioMs = new Date(credito.fecha_inicio + "T00:00:00").getTime();
    const hoyMs = new Date(hoy + "T00:00:00").getTime();
    const diff = hoyMs - inicioMs;
    const transcurridos = Math.max(0, Math.floor(diff / 86400000));
    hoyEsDiaPago = transcurridos >= 0 && transcurridos % dF === 0 && transcurridos < Number(credito.numero_cuotas) * dF;
  }
  const cuotasVencidasPasadas = Math.max(0, cuotasAtrasadas - (hoyEsDiaPago ? 1 : 0));

  let diasAtraso = 0;
  if (cuotasVencidasPasadas > 0) {
    if (esDiario) {
      const fechaISO = agregarDiasHabiles(credito.fecha_inicio, cuotasPagadasNuevo);
      const habilesAtraso = contarDiasHabiles(fechaISO, hoy);
      diasAtraso = Math.max(0, habilesAtraso - 1);
    } else {
      const dF = DIAS[credito.frecuencia_pago as Frecuencia] ?? 1;
      const f = new Date(credito.fecha_inicio + "T00:00:00");
      f.setDate(f.getDate() + cuotasPagadasNuevo * dF);
      diasAtraso = Math.max(0, diffDias(f.toISOString().slice(0, 10), hoy));
    }
  }

  const cancelado = saldoPendiente <= 0.001;
  const estadoNuevo = cancelado ? "cancelado" : "activo";

  const updateData: any = {
    saldo_pendiente: saldoPendiente,
    total_pagado: totalPagadoNuevo,
    cuotas_pagadas: cuotasPagadasNuevo,
    cuotas_esperadas: cuotasEsperadas,
    dias_atraso: diasAtraso,
    estado: estadoNuevo,
    updated_by: adminUserId,
    updated_at: new Date().toISOString(),
  };

  if (cancelado) {
    updateData.habilitado_refinanciar = true;
    if (!credito.fecha_habilitacion_refinanciar) {
      updateData.fecha_habilitacion_refinanciar = new Date().toISOString();
    }
  } else {
    updateData.habilitado_refinanciar = false;
    updateData.fecha_habilitacion_refinanciar = null;
  }

  const { error: eU } = await supabaseAdmin
    .from("creditos")
    .update(updateData)
    .eq("id", creditoId);
  if (eU) throw new Error(eU.message);

  // 5. Actualizar el último abono en la ficha del cliente
  await actualizarUltimoAbonoCliente(credito.cliente_id, adminUserId);
}

export interface ModificarPagoInput {
  pago_id: string;
  monto: number;
  metodo_pago: "efectivo" | "yape" | "bcp" | "plin";
  fecha_pago: string;
  motivo: string;
}

export async function modificarPagoAdminServer(adminUserId: string, input: ModificarPagoInput) {
  await assertAdmin(adminUserId);

  const { data: pago, error: eP } = await supabaseAdmin
    .from("pagos")
    .select("*, clientes(nombre_completo)")
    .eq("id", input.pago_id)
    .maybeSingle();

  if (eP || !pago) throw new Error("Pago no encontrado");

  // Auditoria
  const valorAnterior = {
    monto_abono: Number(pago.monto_abono),
    metodo_pago: pago.metodo_pago,
    fecha_pago: pago.fecha_pago,
    cliente_id: pago.cliente_id,
    cliente_nombre: (pago.clientes as any)?.nombre_completo ?? "",
    credito_id: pago.credito_id,
  };

  const valorNuevo = {
    monto_abono: input.monto,
    metodo_pago: input.metodo_pago,
    fecha_pago: input.fecha_pago,
    motivo: input.motivo,
  };

  await supabaseAdmin.from("actividad_auditoria").insert({
    usuario_id: adminUserId,
    entidad: "pagos",
    entidad_id: input.pago_id,
    accion: "editar",
    valor_anterior: valorAnterior,
    valor_nuevo: valorNuevo,
  });

  // Actualizar pago
  const { error: eUpdate } = await supabaseAdmin
    .from("pagos")
    .update({
      monto_abono: input.monto,
      metodo_pago: input.metodo_pago,
      fecha_pago: input.fecha_pago,
      ajustado_por_admin: true,
      motivo_ajuste: input.motivo,
      updated_at: new Date().toISOString(),
    })
    .eq("id", input.pago_id);

  if (eUpdate) throw new Error(eUpdate.message);

  // Recalcular crédito
  await recalcularCredito(pago.credito_id, adminUserId);

  return { success: true };
}

export interface ReasignarPagoInput {
  pago_id: string;
  nuevo_cliente_id: string;
  motivo: string;
}

export async function reasignarPagoAdminServer(adminUserId: string, input: ReasignarPagoInput) {
  await assertAdmin(adminUserId);

  // 1. Obtener pago original
  const { data: pago, error: eP } = await supabaseAdmin
    .from("pagos")
    .select("*, clientes(nombre_completo)")
    .eq("id", input.pago_id)
    .maybeSingle();

  if (eP || !pago) throw new Error("Pago no encontrado");

  const originalCreditoId = pago.credito_id;
  const originalClienteId = pago.cliente_id;

  // 2. Obtener crédito activo del nuevo cliente
  const { data: nuevoCredito, error: eNC } = await supabaseAdmin
    .from("creditos")
    .select("id, asesor_id")
    .eq("cliente_id", input.nuevo_cliente_id)
    .eq("estado", "activo")
    .is("deleted_at", null)
    .maybeSingle();

  if (eNC) throw new Error(eNC.message);
  if (!nuevoCredito) throw new Error("El cliente destino no tiene un crédito activo");

  // 3. Obtener info de nuevo cliente
  const { data: nuevoCliente, error: eCl } = await supabaseAdmin
    .from("clientes")
    .select("nombre_completo")
    .eq("id", input.nuevo_cliente_id)
    .single();

  if (eCl || !nuevoCliente) throw new Error("Cliente destino no encontrado");

  // Auditoria
  const valorAnterior = {
    monto_abono: Number(pago.monto_abono),
    cliente_id: originalClienteId,
    cliente_nombre: (pago.clientes as any)?.nombre_completo ?? "",
    credito_id: originalCreditoId,
  };

  const valorNuevo = {
    monto_abono: Number(pago.monto_abono),
    cliente_id: input.nuevo_cliente_id,
    cliente_nombre: nuevoCliente.nombre_completo,
    credito_id: nuevoCredito.id,
    motivo: input.motivo,
  };

  await supabaseAdmin.from("actividad_auditoria").insert({
    usuario_id: adminUserId,
    entidad: "pagos",
    entidad_id: input.pago_id,
    accion: "reasignar",
    valor_anterior: valorAnterior,
    valor_nuevo: valorNuevo,
  });

  // 4. Actualizar pago
  const { error: eUpdate } = await supabaseAdmin
    .from("pagos")
    .update({
      cliente_id: input.nuevo_cliente_id,
      credito_id: nuevoCredito.id,
      asesor_id: nuevoCredito.asesor_id,
      ajustado_por_admin: true,
      motivo_ajuste: input.motivo,
      updated_at: new Date().toISOString(),
    })
    .eq("id", input.pago_id);

  if (eUpdate) throw new Error(eUpdate.message);

  // 5. Recalcular ambos créditos
  await recalcularCredito(originalCreditoId, adminUserId);
  await recalcularCredito(nuevoCredito.id, adminUserId);

  return { success: true };
}

export interface AnularPagoInput {
  pago_id: string;
  motivo: string;
}

export async function anularPagoAdminServer(adminUserId: string, input: AnularPagoInput) {
  await assertAdmin(adminUserId);

  const { data: pago, error: eP } = await supabaseAdmin
    .from("pagos")
    .select("*, clientes(nombre_completo)")
    .eq("id", input.pago_id)
    .maybeSingle();

  if (eP || !pago) throw new Error("Pago no encontrado");

  // Auditoria
  const valorAnterior = {
    monto_abono: Number(pago.monto_abono),
    cliente_id: pago.cliente_id,
    cliente_nombre: (pago.clientes as any)?.nombre_completo ?? "",
    anulado: false,
  };

  const valorNuevo = {
    anulado: true,
    motivo: input.motivo,
  };

  await supabaseAdmin.from("actividad_auditoria").insert({
    usuario_id: adminUserId,
    entidad: "pagos",
    entidad_id: input.pago_id,
    accion: "anular",
    valor_anterior: valorAnterior,
    valor_nuevo: valorNuevo,
  });

  // Actualizar
  const { error: eUpdate } = await supabaseAdmin
    .from("pagos")
    .update({
      anulado: true,
      motivo_ajuste: input.motivo,
      ajustado_por_admin: true,
      updated_at: new Date().toISOString(),
    })
    .eq("id", input.pago_id);

  if (eUpdate) throw new Error(eUpdate.message);

  // Recalcular crédito
  await recalcularCredito(pago.credito_id, adminUserId);

  return { success: true };
}

export interface EliminarPagoInput {
  pago_id: string;
  motivo: string;
}

export async function eliminarPagoAdminServer(adminUserId: string, input: EliminarPagoInput) {
  await assertAdmin(adminUserId);

  const { data: pago, error: eP } = await supabaseAdmin
    .from("pagos")
    .select("*, clientes(nombre_completo)")
    .eq("id", input.pago_id)
    .maybeSingle();

  if (eP || !pago) throw new Error("Pago no encontrado");

  // Auditoria
  const valorAnterior = {
    monto_abono: Number(pago.monto_abono),
    cliente_id: pago.cliente_id,
    cliente_nombre: (pago.clientes as any)?.nombre_completo ?? "",
    fecha_pago: pago.fecha_pago,
  };

  const valorNuevo = {
    eliminado: true,
    motivo: input.motivo,
  };

  await supabaseAdmin.from("actividad_auditoria").insert({
    usuario_id: adminUserId,
    entidad: "pagos",
    entidad_id: input.pago_id,
    accion: "eliminar",
    valor_anterior: valorAnterior,
    valor_nuevo: valorNuevo,
  });

  // Eliminar físicamente
  const { error: eDelete } = await supabaseAdmin
    .from("pagos")
    .delete()
    .eq("id", input.pago_id);

  if (eDelete) throw new Error(eDelete.message);

  // Recalcular crédito
  await recalcularCredito(pago.credito_id, adminUserId);

  return { success: true };
}
