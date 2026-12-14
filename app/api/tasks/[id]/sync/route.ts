import { connection, NextResponse } from "next/server";
import { stellarConfigured } from "@/lib/stellar/config";
import { HttpError, loadTask } from "@/lib/server/supabase-admin";
import { syncTask } from "@/lib/server/sync";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Refresh one task from the escrow contract. Anyone may call it: it only
 * copies public on-chain state into the board, and checks any transaction
 * hash it is given before recording it.
 */
export async function POST(req: Request, { params }: Ctx) {
  await connection(); // read env on each request, not at build time
  const { id } = await params;
  try {
    if (!stellarConfigured())
      throw new HttpError(503, "Taskwell isn't connected to Stellar yet.");
    const body = (await req.json().catch(() => ({}))) as {
      chainId?: unknown;
      txHash?: unknown;
    };
    const task = await loadTask(id);
    if (!task) throw new HttpError(404, "This task is not on the board.");
    const updated = await syncTask(task, {
      chainId: typeof body.chainId === "string" ? body.chainId : undefined,
      txHash: typeof body.txHash === "string" ? body.txHash : undefined,
    });
    return NextResponse.json({ task: updated });
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 502;
    return NextResponse.json({ error: (e as Error).message }, { status });
  }
}
