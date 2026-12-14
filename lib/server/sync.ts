import "server-only";
import {
  readChainTask,
  readTaskCall,
  type ChainStatus,
  type ChainTask,
} from "@/lib/stellar/chain";
import {
  DAY_SECONDS,
  deadlineSeconds,
  toUnits,
} from "@/lib/stellar/config";
import type { Task, TaskStatus, TxRecord } from "@/lib/types";
import { admin, HttpError } from "./supabase-admin";

const STATUS: Record<ChainStatus, TaskStatus> = {
  Open: "open",
  InProgress: "in_progress",
  Delivered: "delivered",
  Paid: "completed",
  Cancelled: "cancelled",
  Refunded: "refunded",
};

const uuidHex = (id: string) => id.replace(/-/g, "").toLowerCase();
const now = () => new Date().toISOString();

/**
 * Bring a task's row in line with the escrow contract. The contract is the
 * source of truth: everything written here is read from Stellar, never taken
 * from the browser. `chainId` is only needed the first time, to link a draft
 * to the task its poster just funded; the contract's stored reference proves
 * the link. `txHash`, when given, is checked and added to the task's history.
 */
export async function syncTask(
  task: Task,
  input: { chainId?: string; txHash?: string },
): Promise<Task> {
  let chainId: bigint;
  if (task.chain_id !== null) {
    chainId = BigInt(task.chain_id);
  } else if (input.chainId && /^\d{1,19}$/.test(input.chainId)) {
    chainId = BigInt(input.chainId);
  } else if (input.txHash) {
    chainId = (await readTaskCall(input.txHash)).chainId;
  } else {
    throw new HttpError(400, "This task hasn't been funded on Stellar yet.");
  }

  const chain = await readChainTask(chainId);
  if (!chain) throw new HttpError(404, "That task isn't on Stellar.");
  if (chain.reference !== uuidHex(task.id))
    throw new HttpError(409, "That Stellar task belongs to a different listing.");
  if (task.chain_id === null) checkTerms(task, chain);

  const patch: Partial<Task> = {
    chain_id: Number(chainId),
    status: STATUS[chain.status],
    poster_address: chain.poster,
    freelancer_address: chain.freelancer,
    funded_at: task.funded_at ?? now(),
    delivered_at:
      chain.deliveredAt > BigInt(0)
        ? new Date(Number(chain.deliveredAt) * 1000).toISOString()
        : null,
  };

  // Who is doing it: the profile whose saved wallet the contract recorded
  if (!chain.freelancer) {
    Object.assign(patch, { assignee_id: null, assignee_name: null, accepted_at: null });
  } else if (chain.freelancer !== task.freelancer_address || !task.assignee_id) {
    const { data: person } = await admin()
      .from("profiles")
      .select("id, name")
      .eq("stellar_address", chain.freelancer)
      .maybeSingle();
    const ok = person && person.id !== task.poster_id;
    Object.assign(patch, {
      assignee_id: ok ? person.id : null,
      assignee_name: ok ? person.name : null,
      accepted_at: task.accepted_at ?? now(),
    });
  }
  if (chain.status === "Paid") patch.completed_at = task.completed_at ?? now();
  if (chain.status === "Cancelled" || chain.status === "Refunded")
    patch.closed_at = task.closed_at ?? now();

  if (input.txHash && !task.txs.some((t) => t.hash === input.txHash)) {
    const call = await readTaskCall(input.txHash);
    if (call.chainId !== chainId)
      throw new HttpError(409, "That transaction was for a different task.");
    const record: TxRecord = { fn: call.fn, hash: input.txHash, at: call.at };
    patch.txs = [...task.txs, record].sort((a, b) => a.at.localeCompare(b.at));
  }

  const { data, error } = await admin()
    .from("tasks")
    .update(patch)
    .eq("id", task.id)
    .select()
    .single();
  if (error) {
    if (error.code === "23505")
      throw new HttpError(409, "That Stellar task is already linked to another listing.");
    throw new Error(error.message);
  }
  return data as Task;
}

/** The first time a task is linked, what was funded must match what was listed. */
function checkTerms(task: Task, chain: ChainTask) {
  const wrong =
    chain.amount !== toUnits(Number(task.price_usdc)) ||
    chain.deadline !== BigInt(deadlineSeconds(task.deadline)) ||
    chain.reviewPeriod !== BigInt(task.review_days * DAY_SECONDS);
  if (wrong)
    throw new HttpError(
      409,
      "The amount or dates funded on Stellar don't match this listing.",
    );
}
