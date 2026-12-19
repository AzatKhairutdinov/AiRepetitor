import { type FlowMachine, type Owner, type PersistedFlow, stateMeta } from "@airepetitor/flows";
import type { BatchItem } from "drizzle-orm/batch";
import { drizzle } from "drizzle-orm/d1";
import { flowTransition, materialFlow } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";

interface Transition {
  machine: FlowMachine;
  machineVersion: number;
  materialId: string;
  sourceId?: string;
  from: PersistedFlow | null;
  to: PersistedFlow;
  event: string;
  /** Statements that must go in the same D1 call as the snapshot. */
  alongside?: BatchItem<"sqlite">[];
}

/**
 * Log row for a transition; the owner is whoever carried out the state being left, or the
 * Learner for «Повторить».
 */
export function transitionRow(t: Omit<Transition, "machineVersion">) {
  const ownerState = t.from?.value ?? t.to.value;
  const owner: Owner = t.event === "RETRY" ? "learner" : stateMeta(t.machine, ownerState).owner;
  return {
    id: crypto.randomUUID(),
    materialId: t.materialId,
    sourceId: t.sourceId ?? null,
    machine: t.machine.id,
    fromState: t.from?.value ?? null,
    toState: t.to.value,
    owner,
    event: t.event,
  };
}

/** Stores the Material's current snapshot and logs the transition. */
export async function saveMaterialFlow(env: Env, t: Transition) {
  const d = drizzle(env.DB);
  const row = {
    materialId: t.materialId,
    machine: t.machine.id,
    machineVersion: t.machineVersion,
    snapshot: JSON.stringify(t.to),
    updatedAt: new Date(),
  };
  const statements: [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]] = [
    d
      .insert(materialFlow)
      .values(row)
      .onConflictDoUpdate({ target: materialFlow.materialId, set: row }),
    ...(t.alongside ?? []),
  ];
  // Logging only when the state changed keeps the log to real transitions.
  if (t.from?.value === t.to.value) return d.batch(statements);
  return d.batch([...statements, d.insert(flowTransition).values(transitionRow(t))]);
}

/** Logs a transition of a child flow (no stored snapshot); unchanged states are not logged. */
export async function logTransition(env: Env, t: Omit<Transition, "machineVersion">) {
  if (t.from?.value === t.to.value) return;
  await drizzle(env.DB).insert(flowTransition).values(transitionRow(t));
}
