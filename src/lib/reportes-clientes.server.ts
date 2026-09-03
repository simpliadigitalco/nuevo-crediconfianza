import { supabaseAdmin } from "@/integrations/supabase/client.server";

/**
 * Reportes de control diario: clientes nuevos, clientes renovados y verificación
 * de documento duplicado.
 *
 * Todo aquí es SOLO LECTURA sobre las tablas existentes. No se crean, modifican
 * ni borran registros históricos.
 */

// El negocio opera en UTC-5 (Perú/Colombia). El servidor corre en UTC, así que
// un "día" local va de las 05:00Z a las 05:00Z del día siguiente.
const TZ_OFFSET_HORAS = 5;

/** Instante UTC en que empieza el día local `fecha` (YYYY-MM-DD). */
function inicioDiaLocalUTC(fecha: string): string {
  return new Date(
    new Date(fecha + "T00:00:00Z").getTime() + TZ_OFFSET_HORAS * 3600_000,
  ).toISOString();
}

/** Instante UTC en que termina el día local `fecha` (exclusivo). */
function finDiaLocalUTC(fecha: string): string {
  return new Date(
    new Date(fecha + "T00:00:00Z").getTime() + (TZ_OFFSET_HORAS + 24) * 3600_000,
  ).toISOString();
}

/** Día local (UTC-5) al que pertenece un timestamptz. */
function diaLocal(ts: string): string {
  return new Date(new Date(ts).getTime() - TZ_OFFSET_HORAS * 3600_000)
    .toISOString()
    .slice(0, 10);
}

async function isAdmin(userId: string) {
  const { data } = await supabaseAdmin
    .from("user_roles")
    .select("role")
    .eq("user_id", userId);
  return (data ?? []).some((r) => r.role === "admin");
}

/**
 * Resuelve sobre qué asesor se consulta.
 * - Asesor: siempre su propia cartera, ignorando cualquier asesor_id que envíe.
 * - Admin: todos, o el asesor que elija en el filtro.
 */
async function resolverAlcance(userId: string, asesorIdPedido?: string | null) {
  const admin = await isAdmin(userId);
  if (!admin) return { admin: false, asesorId: userId as string | null };
  return { admin: true, asesorId: asesorIdPedido ?? null };
}

export interface RangoInput {
  desde: string; // YYYY-MM-DD
  hasta: string; // YYYY-MM-DD (inclusive)
  asesor_id?: string | null;
}

// ============================================================
// 1) CLIENTES NUEVOS
// ============================================================

/**
 * Cliente nuevo = persona registrada por primera vez en el sistema dentro del
 * rango. Se mide por `clientes.created_at`, es decir por el alta de la PERSONA,
 * no por crédito: crear un segundo crédito a alguien ya registrado no lo vuelve
 * a contar como nuevo.
 */
export async function getClientesNuevosServer(userId: string, input: RangoInput) {
  const { admin, asesorId } = await resolverAlcance(userId, input.asesor_id);

  let q = supabaseAdmin
    .from("clientes")
    .select(
      "id, codigo_cliente, nombre_completo, documento_identidad, telefono, barrio, created_at, asesor_id, profiles(nombre_completo)",
    )
    .is("deleted_at", null)
    .gte("created_at", inicioDiaLocalUTC(input.desde))
    .lt("created_at", finDiaLocalUTC(input.hasta))
    .order("created_at", { ascending: false });

  if (asesorId) q = q.eq("asesor_id", asesorId);

  const { data, error } = await q;
  if (error) throw new Error(error.message);

  const clientes = (data ?? []) as any[];
  const ids = clientes.map((c) => c.id);

  // Primer crédito de cada cliente nuevo (informativo: puede no tener ninguno aún).
  const primerCredito = new Map<string, { monto: number; fecha: string }>();
  if (ids.length > 0) {
    const { data: creds } = await supabaseAdmin
      .from("creditos")
      .select("cliente_id, monto_prestado, fecha_inicio, created_at")
      .in("cliente_id", ids)
      .is("deleted_at", null)
      .order("created_at", { ascending: true });
    for (const c of (creds ?? []) as any[]) {
      if (!primerCredito.has(c.cliente_id)) {
        primerCredito.set(c.cliente_id, {
          monto: Number(c.monto_prestado ?? 0),
          fecha: c.fecha_inicio as string,
        });
      }
    }
  }

  const items = clientes.map((c) => {
    const pc = primerCredito.get(c.id);
    return {
      cliente_id: c.id,
      codigo_cliente: c.codigo_cliente,
      nombre_completo: c.nombre_completo,
      documento_identidad: c.documento_identidad,
      telefono: c.telefono,
      barrio: c.barrio,
      asesor_id: c.asesor_id,
      asesor_nombre: c.profiles?.nombre_completo ?? "—",
      fecha_registro: c.created_at,
      primer_credito_monto: pc?.monto ?? null,
      primer_credito_fecha: pc?.fecha ?? null,
    };
  });

  return {
    admin,
    items,
    total: items.length,
    monto_total: items.reduce((s, i) => s + (i.primer_credito_monto ?? 0), 0),
    sin_documento: items.filter((i) => !i.documento_identidad).length,
  };
}

// ============================================================
// 2) CLIENTES RENOVADOS
// ============================================================

/**
 * Renovación = el cliente terminó de pagar COMPLETAMENTE un crédito anterior
 * (estado 'cancelado') y después se le otorgó uno nuevo. Puede ser el mismo día.
 *
 * IMPORTANTE: no nos apoyamos en `creditos.tipo_credito`. Un crédito otorgado
 * desde "Nuevo préstamo" se guarda como tipo 'nuevo' aunque sea una renovación
 * real, así que ese campo dejaría fuera buena parte del histórico ya cargado.
 * Lo derivamos de los datos: crédito anterior cancelado + crédito posterior.
 *
 * Un crédito 'refinanciado' NO cuenta: ahí el saldo se enrolló en uno nuevo sin
 * haberse terminado de pagar. Eso es ampliación, no renovación.
 *
 * LA FECHA DE LA RENOVACIÓN ES `created_at`, NO `fecha_inicio`.
 * `fecha_inicio` es el día del PRIMER PAGO, que casi siempre cae al día siguiente
 * del desembolso (237 de 240 casos en la base). Filtrar por ahí hacía que una
 * renovación entregada ayer apareciera como de hoy, y el conteo no cuadraba con
 * el cierre de caja, que sí filtra los créditos por `created_at`. Usamos el mismo
 * criterio y el mismo huso (UTC-5) que el cierre para que ambos coincidan.
 */
export async function getClientesRenovadosServer(userId: string, input: RangoInput) {
  const { admin, asesorId } = await resolverAlcance(userId, input.asesor_id);

  // 1) Créditos otorgados dentro del rango (candidatos a ser la renovación).
  let q = supabaseAdmin
    .from("creditos")
    .select(
      "id, cliente_id, asesor_id, monto_prestado, fecha_inicio, created_at, numero_credito, tipo_credito, " +
        "clientes(id, nombre_completo, documento_identidad, codigo_cliente, deleted_at), " +
        "profiles(nombre_completo)",
    )
    .is("deleted_at", null)
    .gte("created_at", inicioDiaLocalUTC(input.desde))
    .lt("created_at", finDiaLocalUTC(input.hasta))
    .order("created_at", { ascending: false });

  if (asesorId) q = q.eq("asesor_id", asesorId);

  const { data: candidatos, error } = await q;
  if (error) throw new Error(error.message);

  const lista = ((candidatos ?? []) as any[]).filter((c) => !c.clientes?.deleted_at);
  if (lista.length === 0) {
    return { admin, items: [], total: 0, monto_total: 0 };
  }

  // 2) Todo el histórico de créditos de esos clientes, para ubicar el anterior.
  const clienteIds = Array.from(new Set(lista.map((c) => c.cliente_id)));
  const { data: histRaw, error: eH } = await supabaseAdmin
    .from("creditos")
    .select("id, cliente_id, estado, monto_prestado, fecha_inicio, created_at, numero_credito")
    .in("cliente_id", clienteIds)
    .is("deleted_at", null);
  if (eH) throw new Error(eH.message);

  const porCliente = new Map<string, any[]>();
  for (const c of (histRaw ?? []) as any[]) {
    const arr = porCliente.get(c.cliente_id) ?? [];
    arr.push(c);
    porCliente.set(c.cliente_id, arr);
  }

  // 3) Para cada candidato, el último crédito CANCELADO anterior a él.
  const parejas: { nuevo: any; anterior: any }[] = [];
  for (const nuevo of lista) {
    const previos = (porCliente.get(nuevo.cliente_id) ?? [])
      .filter(
        (c) =>
          c.id !== nuevo.id &&
          c.estado === "cancelado" &&
          new Date(c.created_at).getTime() <= new Date(nuevo.created_at).getTime(),
      )
      .sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
      );
    if (previos.length > 0) parejas.push({ nuevo, anterior: previos[0] });
  }

  if (parejas.length === 0) return { admin, items: [], total: 0, monto_total: 0 };

  // 4) Fecha real en que terminó de pagar el anterior = último abono no anulado.
  //    `creditos.updated_at` no sirve: cualquier edición posterior lo mueve.
  const anteriorIds = Array.from(new Set(parejas.map((p) => p.anterior.id)));
  const { data: pagos } = await supabaseAdmin
    .from("pagos")
    .select("credito_id, fecha_pago")
    .in("credito_id", anteriorIds)
    .eq("anulado", false);

  const ultimoPago = new Map<string, string>();
  for (const p of (pagos ?? []) as any[]) {
    const prev = ultimoPago.get(p.credito_id);
    if (!prev || (p.fecha_pago as string) > prev) {
      ultimoPago.set(p.credito_id, p.fecha_pago as string);
    }
  }

  const items = parejas.map(({ nuevo, anterior }) => ({
    cliente_id: nuevo.cliente_id,
    nombre_completo: nuevo.clientes?.nombre_completo ?? "—",
    documento_identidad: nuevo.clientes?.documento_identidad ?? null,
    codigo_cliente: nuevo.clientes?.codigo_cliente ?? null,
    asesor_id: nuevo.asesor_id,
    asesor_nombre: nuevo.profiles?.nombre_completo ?? "—",
    credito_anterior_id: anterior.id,
    credito_anterior_numero: anterior.numero_credito,
    monto_anterior: Number(anterior.monto_prestado ?? 0),
    fecha_fin_anterior: ultimoPago.get(anterior.id) ?? null,
    credito_nuevo_id: nuevo.id,
    credito_nuevo_numero: nuevo.numero_credito,
    monto_nuevo: Number(nuevo.monto_prestado ?? 0),
    /** Día en que se entregó el dinero. Es el que cuadra con el cierre de caja. */
    fecha_renovacion: diaLocal(nuevo.created_at),
    /** Día de la primera cuota. Casi siempre el día siguiente al desembolso. */
    fecha_primer_pago: nuevo.fecha_inicio,
  }));

  items.sort((a, b) => (a.fecha_renovacion < b.fecha_renovacion ? 1 : -1));

  return {
    admin,
    items,
    total: items.length,
    monto_total: items.reduce((s, i) => s + i.monto_nuevo, 0),
  };
}

// ============================================================
// 3) VERIFICACIÓN DE DOCUMENTO DUPLICADO
// ============================================================

/**
 * Avisa si un DNI/documento ya existe ANTES de intentar guardar.
 *
 * Corre con service_role a propósito: por RLS un asesor no puede leer clientes
 * de otro asesor, así que desde el navegador nunca detectaría el duplicado más
 * importante (el mismo señor ya registrado por un compañero). Devolvemos lo
 * mínimo para dar el aviso: nombre, código y asesor. Nada de teléfono, dirección
 * ni datos financieros del cliente ajeno.
 */
export async function verificarDocumentoServer(userId: string, documento: string) {
  const doc = (documento ?? "").trim();
  if (doc.length < 4) return { existe: false as const };

  const { data, error } = await supabaseAdmin
    .from("clientes")
    .select("id, nombre_completo, codigo_cliente, asesor_id, created_at, profiles(nombre_completo)")
    .eq("documento_identidad", doc)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return { existe: false as const };

  const d = data as any;
  return {
    existe: true as const,
    cliente_id: d.id,
    nombre_completo: d.nombre_completo,
    codigo_cliente: d.codigo_cliente,
    asesor_nombre: d.profiles?.nombre_completo ?? "—",
    es_de_mi_cartera: d.asesor_id === userId,
    fecha_registro: d.created_at,
  };
}
