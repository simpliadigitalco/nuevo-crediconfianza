import { supabaseAdmin } from "@/integrations/supabase/client.server";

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

async function assertAsesorActivo(asesorId: string, label: string) {
  const { data, error } = await supabaseAdmin
    .from("profiles")
    .select("id, activo")
    .eq("id", asesorId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error(`${label} no existe`);
  if (!data.activo) throw new Error(`${label} está inactivo`);
}

async function moverClientes(opts: {
  filtro: { asesor_id?: string; cliente_id?: string };
  nuevoAsesorId: string;
}) {
  const { filtro, nuevoAsesorId } = opts;

  // Clientes
  let q = supabaseAdmin.from("clientes").update({ asesor_id: nuevoAsesorId, updated_at: new Date().toISOString() });
  if (filtro.asesor_id) q = q.eq("asesor_id", filtro.asesor_id);
  if (filtro.cliente_id) q = q.eq("id", filtro.cliente_id);
  const { error: e1 } = await q;
  if (e1) throw new Error(`Clientes: ${e1.message}`);

  // Créditos (todos los estados, para que el nuevo asesor pueda ver el historial vía RLS)
  let q2 = supabaseAdmin.from("creditos").update({ asesor_id: nuevoAsesorId, updated_at: new Date().toISOString() });
  if (filtro.asesor_id) q2 = q2.eq("asesor_id", filtro.asesor_id);
  if (filtro.cliente_id) q2 = q2.eq("cliente_id", filtro.cliente_id);
  const { error: e2 } = await q2;
  if (e2) throw new Error(`Créditos: ${e2.message}`);

  // Pagos
  let q3 = supabaseAdmin.from("pagos").update({ asesor_id: nuevoAsesorId });
  if (filtro.asesor_id) q3 = q3.eq("asesor_id", filtro.asesor_id);
  if (filtro.cliente_id) q3 = q3.eq("cliente_id", filtro.cliente_id);
  const { error: e3 } = await q3;
  if (e3) throw new Error(`Pagos: ${e3.message}`);

  // Multas
  let q4 = supabaseAdmin.from("multas").update({ asesor_id: nuevoAsesorId });
  if (filtro.asesor_id) q4 = q4.eq("asesor_id", filtro.asesor_id);
  if (filtro.cliente_id) q4 = q4.eq("cliente_id", filtro.cliente_id);
  const { error: e4 } = await q4;
  if (e4) throw new Error(`Multas: ${e4.message}`);
}

async function registrarReasignaciones(opts: {
  clienteIds: string[];
  asesorAnteriorId: string;
  asesorNuevoId: string;
  adminId: string;
  motivo?: string;
}) {
  if (!opts.clienteIds.length) return;
  const rows = opts.clienteIds.map((id) => ({
    cliente_id: id,
    asesor_anterior_id: opts.asesorAnteriorId,
    asesor_nuevo_id: opts.asesorNuevoId,
    realizado_por_admin_id: opts.adminId,
    motivo: opts.motivo ?? null,
  }));
  const { error } = await supabaseAdmin.from("reasignaciones_clientes").insert(rows);
  if (error) throw new Error(`Auditoría: ${error.message}`);
}

export async function transferCarteraServer(
  adminId: string,
  input: { asesor_origen_id: string; asesor_destino_id: string; motivo?: string },
) {
  await assertAdmin(adminId);
  if (input.asesor_origen_id === input.asesor_destino_id) {
    throw new Error("El asesor origen y destino deben ser distintos");
  }
  await assertAsesorActivo(input.asesor_destino_id, "Asesor destino");

  // Listar clientes activos del origen para auditoría
  const { data: clientes, error } = await supabaseAdmin
    .from("clientes")
    .select("id")
    .eq("asesor_id", input.asesor_origen_id)
    .is("deleted_at", null);
  if (error) throw new Error(error.message);
  const clienteIds = (clientes ?? []).map((c) => c.id);

  await moverClientes({
    filtro: { asesor_id: input.asesor_origen_id },
    nuevoAsesorId: input.asesor_destino_id,
  });

  await registrarReasignaciones({
    clienteIds,
    asesorAnteriorId: input.asesor_origen_id,
    asesorNuevoId: input.asesor_destino_id,
    adminId,
    motivo: input.motivo,
  });

  return { transferidos: clienteIds.length };
}

export async function reasignarClienteServer(
  adminId: string,
  input: { cliente_id: string; asesor_nuevo_id: string; motivo?: string },
) {
  await assertAdmin(adminId);
  await assertAsesorActivo(input.asesor_nuevo_id, "Asesor destino");

  const { data: cliente, error } = await supabaseAdmin
    .from("clientes")
    .select("id, asesor_id")
    .eq("id", input.cliente_id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!cliente) throw new Error("Cliente no encontrado");
  if (cliente.asesor_id === input.asesor_nuevo_id) {
    throw new Error("El cliente ya pertenece a ese asesor");
  }

  await moverClientes({
    filtro: { cliente_id: input.cliente_id },
    nuevoAsesorId: input.asesor_nuevo_id,
  });

  await registrarReasignaciones({
    clienteIds: [input.cliente_id],
    asesorAnteriorId: cliente.asesor_id,
    asesorNuevoId: input.asesor_nuevo_id,
    adminId,
    motivo: input.motivo,
  });

  return { ok: true };
}

export async function desactivarAsesorServer(
  adminId: string,
  input: { asesor_id: string; asesor_destino_id: string; motivo?: string },
) {
  await assertAdmin(adminId);
  if (input.asesor_id === adminId) throw new Error("No puedes desactivarte a ti mismo");

  // Forzar reasignar cartera antes de desactivar (regla acordada con el usuario)
  await transferCarteraServer(adminId, {
    asesor_origen_id: input.asesor_id,
    asesor_destino_id: input.asesor_destino_id,
    motivo: input.motivo ?? "Desactivación de asesor",
  });

  const { error } = await supabaseAdmin
    .from("profiles")
    .update({ activo: false, updated_at: new Date().toISOString() })
    .eq("id", input.asesor_id);
  if (error) throw new Error(error.message);

  return { ok: true };
}
