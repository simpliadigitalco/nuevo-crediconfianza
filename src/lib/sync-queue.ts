// Cola de sincronización offline (IndexedDB)
// - enqueue/remove/list de operaciones pendientes
// - flush(supabase) reintenta secuencialmente
// - Eventos: window.dispatchEvent(new CustomEvent('cc:queue-changed'))

import { supabase } from "@/integrations/supabase/client";
import { crearCredito, registrarPago } from "@/lib/creditos.functions";
import { saveAdvisorFinancialConfig } from "@/lib/admin-users.functions";

const DB_NAME = "crediconfianza-sync";
const STORE = "queue";
const DB_VERSION = 1;

export type QueuedOp =
  | { id: string; kind: "cliente"; payload: any; createdAt: number }
  | { id: string; kind: "credito"; payload: any; createdAt: number }
  | { id: string; kind: "credito_srv"; payload: any; createdAt: number }
  | { id: string; kind: "pago"; payload: any; createdAt: number }
  | { id: string; kind: "pago_srv"; payload: any; createdAt: number }
  | { id: string; kind: "gasto"; payload: any; createdAt: number }
  | { id: string; kind: "advisor_financial"; payload: any; createdAt: number }
  | { id: string; kind: "credito_update"; payload: { id: string; patch: any }; createdAt: number };

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDB().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const req = fn(t.objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

function emitChange() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("cc:queue-changed"));
  }
}

export async function enqueue(op: Omit<QueuedOp, "id" | "createdAt"> & Partial<Pick<QueuedOp, "id" | "createdAt">>): Promise<string> {
  const full: QueuedOp = {
    id: op.id ?? crypto.randomUUID(),
    createdAt: op.createdAt ?? Date.now(),
    kind: op.kind as any,
    payload: (op as any).payload,
  } as QueuedOp;
  await tx("readwrite", (s) => s.put(full));
  emitChange();
  return full.id;
}

export async function listQueue(): Promise<QueuedOp[]> {
  const all = await tx<QueuedOp[]>("readonly", (s) => s.getAll() as IDBRequest<QueuedOp[]>);
  return (all ?? []).sort((a, b) => a.createdAt - b.createdAt);
}

export async function removeFromQueue(id: string): Promise<void> {
  await tx("readwrite", (s) => s.delete(id) as unknown as IDBRequest<unknown>);
  emitChange();
}

export async function countQueue(): Promise<number> {
  return tx<number>("readonly", (s) => s.count());
}

const LAST_SYNC_KEY = "cc:last-sync";

export function getLastSync(): number | null {
  if (typeof localStorage === "undefined") return null;
  const v = localStorage.getItem(LAST_SYNC_KEY);
  return v ? Number(v) : null;
}

function setLastSync(ts: number) {
  if (typeof localStorage !== "undefined") {
    localStorage.setItem(LAST_SYNC_KEY, String(ts));
  }
}

let flushing = false;
export async function flushQueue(): Promise<{ ok: number; failed: number; skipped?: boolean }> {
  if (flushing) return { ok: 0, failed: 0, skipped: true };
  if (typeof navigator !== "undefined" && !navigator.onLine) return { ok: 0, failed: 0, skipped: true };
  flushing = true;
  let ok = 0;
  let failed = 0;
  try {
    const items = await listQueue();
    for (const item of items) {
      try {
        await replay(item);
        await removeFromQueue(item.id);
        ok++;
      } catch (e) {
        console.error("[sync-queue] falló op", item.kind, e);
        failed++;
      }
    }
    if (failed === 0) setLastSync(Date.now());
  } finally {
    flushing = false;
    emitChange();
  }
  return { ok, failed };
}

async function replay(item: QueuedOp): Promise<void> {
  if (item.kind === "cliente") {
    const { error } = await supabase.from("clientes").insert(item.payload);
    if (error) throw error;
  } else if (item.kind === "credito") {
    const { error } = await supabase.from("creditos").insert(item.payload);
    if (error) throw error;
  } else if (item.kind === "credito_srv") {
    // Cálculos realizados en el servidor
    await crearCredito({ data: item.payload });
  } else if (item.kind === "pago") {
    const { error } = await supabase.from("pagos").insert(item.payload);
    if (error) throw error;
    if (item.payload.__credito_patch) {
      const { id, patch } = item.payload.__credito_patch;
      const { error: e2 } = await supabase.from("creditos").update(patch).eq("id", id);
      if (e2) throw e2;
      delete item.payload.__credito_patch;
    }
  } else if (item.kind === "pago_srv") {
    await registrarPago({ data: item.payload });
  } else if (item.kind === "gasto") {
    const { error } = await supabase.from("gastos").insert(item.payload);
    if (error) throw error;
  } else if (item.kind === "advisor_financial") {
    await saveAdvisorFinancialConfig({ data: item.payload });
  } else if (item.kind === "credito_update") {
    const { id, patch } = item.payload;
    const { error } = await supabase.from("creditos").update(patch).eq("id", id);
    if (error) throw error;
  }
}

let initialized = false;
export function initSyncListeners() {
  if (initialized || typeof window === "undefined") return;
  initialized = true;
  window.addEventListener("online", () => {
    void flushQueue();
  });
  // Re-intento periódico mientras hay conexión (cada 60s)
  setInterval(() => {
    if (navigator.onLine) void flushQueue();
  }, 60_000);
  // intento inicial
  if (navigator.onLine) void flushQueue();
}

