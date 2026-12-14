import {
  Account,
  BASE_FEE,
  Contract,
  contract,
  inspectTransaction,
  nativeToScVal,
  rpc,
  scValToNative,
  TransactionBuilder,
  type xdr,
} from "@stellar/stellar-sdk";
import { CONTRACT_ID, PASSPHRASE, RPC_URL } from "./config";

export type ChainStatus =
  | "Open"
  | "InProgress"
  | "Delivered"
  | "Paid"
  | "Cancelled"
  | "Refunded";

/** A task as the escrow contract stores it. */
export interface ChainTask {
  id: bigint;
  reference: string; // 32 hex characters
  poster: string;
  freelancer: string | null;
  amount: bigint;
  deadline: bigint;
  reviewPeriod: bigint;
  deliveredAt: bigint;
  status: ChainStatus;
}

/** Contract functions that change a task, and the ones the app records. */
export const TASK_FUNCTIONS = [
  "create_task",
  "accept_task",
  "release_task",
  "deliver",
  "approve",
  "claim_payment",
  "cancel_task",
  "reclaim",
] as const;
export type TaskFunction = (typeof TASK_FUNCTIONS)[number];

export function rpcServer() {
  return new rpc.Server(RPC_URL, { allowHttp: RPC_URL.startsWith("http://") });
}

const big = (v: unknown) => BigInt(v as bigint | number | string);

/** Decode the `Task` struct the contract returns. */
export function decodeChainTask(val: xdr.ScVal): ChainTask {
  const raw = scValToNative(val) as Record<string, unknown>;
  const status = Array.isArray(raw.status) ? raw.status[0] : raw.status;
  const ref = raw.reference as Uint8Array;
  return {
    id: big(raw.id),
    reference: Array.from(ref, (b) => b.toString(16).padStart(2, "0")).join(""),
    poster: String(raw.poster),
    freelancer: raw.freelancer ? String(raw.freelancer) : null,
    amount: big(raw.amount),
    deadline: big(raw.deadline),
    reviewPeriod: big(raw.review_period),
    deliveredAt: big(raw.delivered_at),
    status: String(status) as ChainStatus,
  };
}

/** Read a task from the contract without signing anything. Null if it doesn't exist. */
export async function readChainTask(id: bigint): Promise<ChainTask | null> {
  const tx = new TransactionBuilder(new Account(contract.NULL_ACCOUNT, "0"), {
    fee: BASE_FEE,
    networkPassphrase: PASSPHRASE,
  })
    .addOperation(
      new Contract(CONTRACT_ID).call(
        "get_task",
        nativeToScVal(id, { type: "u64" }),
      ),
    )
    .setTimeout(30)
    .build();
  const sim = await rpcServer().simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) {
    if (/Error\(Contract, #1\)/.test(sim.error)) return null;
    throw new Error(`Could not read the task from Stellar: ${sim.error}`);
  }
  const retval = sim.result?.retval;
  if (!retval) throw new Error("Stellar returned no task.");
  return decodeChainTask(retval);
}

/** What a transaction did to the escrow contract, read from its envelope. */
export interface TaskCall {
  fn: TaskFunction;
  chainId: bigint;
  at: string;
}

/**
 * Check that a transaction succeeded and called one of the escrow's task
 * functions, and work out which on-chain task it was about.
 */
export async function readTaskCall(hash: string): Promise<TaskCall> {
  if (!/^[0-9a-f]{64}$/i.test(hash)) throw new Error("Not a transaction hash.");
  const server = rpcServer();
  let res = await server.getTransaction(hash);
  for (let i = 0; i < 4 && res.status === rpc.Api.GetTransactionStatus.NOT_FOUND; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    res = await server.getTransaction(hash);
  }
  if (res.status !== rpc.Api.GetTransactionStatus.SUCCESS)
    throw new Error("That transaction didn't succeed on Stellar.");

  const parsed = TransactionBuilder.fromXDR(res.envelopeXdr, PASSPHRASE);
  const summary = inspectTransaction(parsed);
  const ops = "inner" in summary ? summary.inner.operations : summary.operations;
  const node = ops[0]?.invocation;
  if (!node || node.type !== "execute")
    throw new Error("That transaction isn't a Taskwell contract call.");
  const call = node.args as { source: string; function: string; args: unknown[] };
  if (call.source !== CONTRACT_ID)
    throw new Error("That transaction called a different contract.");

  const fn = call.function as TaskFunction;
  if (!TASK_FUNCTIONS.includes(fn))
    throw new Error("That transaction didn't change a task.");

  let chainId: bigint;
  if (fn === "create_task") {
    if (!res.returnValue) throw new Error("The new task id is missing.");
    chainId = big(scValToNative(res.returnValue));
  } else {
    chainId = big(call.args[0]);
  }
  return { fn, chainId, at: new Date(res.createdAt * 1000).toISOString() };
}
