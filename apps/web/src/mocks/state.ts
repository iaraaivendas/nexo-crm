/** Estado do modo mock: banco em memória, sessão no localStorage e barramento de eventos. */
import type { Plan, RealtimeEvent } from "@nexo/shared";
import type { Db } from "./db-types.ts";
import { createDb } from "./seed.ts";

export const LS = {
  session: "nexoMockSession",
  activeOrg: "nexoMockActiveOrg",
  plan: "nexoMockPlan",
  connection: "nexoMockConnection",
} as const;

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* modo privado: segue só em memória */
  }
}

export function mockPlan(): Plan {
  const p = read(LS.plan);
  return p === "essencial" || p === "profissional" || p === "premium" ? p : "premium";
}
export function setMockPlan(plan: Plan) {
  write(LS.plan, plan);
}
export function mockConnection(): "connected" | "disconnected" {
  return read(LS.connection) === "disconnected" ? "disconnected" : "connected";
}
export function setMockConnection(v: "connected" | "disconnected") {
  write(LS.connection, v);
}

let db: Db | null = null;
export function getDb(): Db {
  if (!db) db = createDb(Date.now(), mockPlan(), mockConnection());
  return db;
}

export function sessionUserId(): string | null {
  return read(LS.session);
}
export function setSession(userId: string | null) {
  write(LS.session, userId);
  if (userId === null) write(LS.activeOrg, null);
}
export function activeOrgId(): string | null {
  return read(LS.activeOrg);
}
export function setActiveOrg(orgId: string | null) {
  write(LS.activeOrg, orgId);
}

/* Barramento de eventos em tempo real (equivale ao WebSocket `/ws`). */
type Listener = (e: RealtimeEvent) => void;
const listeners = new Set<Listener>();
export function subscribe(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export function publish(e: RealtimeEvent) {
  for (const l of listeners) l(e);
}
export function listenerCount() {
  return listeners.size;
}

let seq = 0;
export function newId(prefix: string): string {
  seq += 1;
  return `${prefix}_n${seq.toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;
}
