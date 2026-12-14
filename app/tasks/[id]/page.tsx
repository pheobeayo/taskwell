"use client";

import Link from "next/link";
import { use, useState } from "react";
import { ArrowLeft, ExternalLink, RefreshCw } from "lucide-react";
import { CategoryTag, PriceStub, StatusRail } from "@/components/Ticket";
import { Person } from "@/components/Person";
import { TaskActions } from "@/components/TaskActions";
import { useTask } from "@/lib/hooks";
import { syncTask } from "@/lib/store";
import { deadlineText, formatDateTime } from "@/lib/format";
import {
  CONTRACT_ID,
  explorerContract,
  explorerTx,
} from "@/lib/stellar/config";
import type { Task, TxRecord } from "@/lib/types";

export default function TaskPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const { data: task, loading } = useTask(id);

  if (loading) return <p className="text-ink-soft">Loading task…</p>;
  if (!task)
    return (
      <div className="mx-auto mt-6 max-w-xl rounded-[22px] border-2 border-dashed border-line p-6 text-center sm:mt-16 sm:p-10">
        <h1 className="font-display text-2xl font-extrabold tracking-[-0.02em] sm:text-3xl">
          This task has left the board.
        </h1>
        <p className="mx-auto mt-3 max-w-sm text-ink-soft">
          The poster may have taken it down, or the link is missing a few
          characters. Check the link, or find something else to work on.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link href="/tasks" className="btn-primary">
            Browse open tasks
          </Link>
          <Link href="/tasks/new" className="btn-ghost">
            Post a task
          </Link>
        </div>
      </div>
    );

  const due = deadlineText(task.deadline);
  const working =
    task.status === "draft" ||
    task.status === "open" ||
    task.status === "in_progress";

  return (
    <div>
      <Link
        href="/tasks"
        className="inline-flex items-center gap-1.5 font-display font-semibold text-ink-soft hover:text-ink"
      >
        <ArrowLeft size={16} /> All tasks
      </Link>

      <article className="mt-4 flex flex-col overflow-hidden rounded-[22px] bg-paper shadow-ticket sm:flex-row">
        <div className="flex flex-1 flex-col gap-4 p-6 sm:p-8">
          <CategoryTag category={task.category} />
          <h1 className="font-display text-2xl font-bold leading-tight sm:text-[2rem]">
            {task.title}
          </h1>
          <p className="text-ink-soft">
            Posted by <Person id={task.poster_id} name={task.poster_name} />
            {task.assignee_id && (
              <>
                {", taken by "}
                <Person id={task.assignee_id} name={task.assignee_name} />
              </>
            )}
            {working && (
              <>
                {". "}
                <span className={due.urgent ? "font-semibold text-danger" : ""}>
                  {due.text}
                </span>
              </>
            )}
          </p>
          <div className="mt-auto flex flex-wrap items-center gap-3 pt-2">
            <StatusRail status={task.status} />
          </div>
        </div>
        <div className="perf hidden sm:block" />
        <div className="perf-h sm:hidden" />
        <PriceStub task={task} size="lg" />
      </article>

      <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_1.1fr]">
        <div className="space-y-8">
          <section>
            <h2 className="font-display text-lg font-bold">The job</h2>
            <p className="mt-2 max-w-prose whitespace-pre-line text-lg leading-relaxed">
              {task.description}
            </p>
          </section>

          {task.delivery_note && (
            <section>
              <h2 className="font-display text-lg font-bold">Delivered work</h2>
              <p className="mt-2 max-w-prose whitespace-pre-line break-words">
                {linkify(task.delivery_note)}
              </p>
            </section>
          )}

          <section>
            <h2 className="font-display text-lg font-bold">Timeline</h2>
            <Timeline task={task} />
          </section>
        </div>

        <aside className="order-first h-fit rounded-[20px] bg-paper p-5 shadow-ticket sm:p-7 lg:order-none">
          <TaskActions task={task} />
        </aside>
      </div>
    </div>
  );
}

function Timeline({ task }: { task: Task }) {
  const tx = (fn: string): TxRecord | undefined =>
    [...task.txs].reverse().find((t) => t.fn === fn);
  const rows: [string, string | null, TxRecord | undefined][] = [
    [`Posted by ${task.poster_name}`, task.created_at, undefined],
    ["Money locked in escrow", task.funded_at, tx("create_task")],
    [
      `Accepted by ${task.assignee_name ?? "a freelancer"}`,
      task.accepted_at,
      tx("accept_task"),
    ],
    ["Delivered", task.delivered_at, tx("deliver")],
  ];
  if (task.status === "cancelled")
    rows.push(["Cancelled and refunded", task.closed_at, tx("cancel_task")]);
  else if (task.status === "refunded")
    rows.push(["Deadline missed, refunded", task.closed_at, tx("reclaim")]);
  else
    rows.push([
      "Paid from escrow",
      task.completed_at,
      tx("approve") ?? tx("claim_payment"),
    ]);

  return (
    <>
      <ol className="mt-3 border-l-2 border-line pl-5">
        {rows.map(([label, at, record]) => (
          <li
            key={label}
            className={`relative pb-4 last:pb-0 ${at ? "" : "text-ink-soft/60"}`}
          >
            <span
              className={`absolute -left-[27px] top-1.5 h-3 w-3 rounded-full border-2 ${
                at ? "border-plum bg-plum" : "border-line bg-mist"
              }`}
              aria-hidden
            />
            <span className="font-semibold">{label}</span>
            {at && (
              <span className="block text-sm text-ink-soft">
                {formatDateTime(at)}
                {record && (
                  <>
                    {" · "}
                    <a
                      href={explorerTx(record.hash)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-ink underline underline-offset-2"
                    >
                      Stellar transaction <ExternalLink size={12} aria-hidden />
                    </a>
                  </>
                )}
              </span>
            )}
          </li>
        ))}
      </ol>
      {task.chain_id !== null && <ChainInfo task={task} />}
    </>
  );
}

/** Where this task lives on Stellar, and a way to re-read it. */
function ChainInfo({ task }: { task: Task }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <p className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-soft">
      <a
        href={explorerContract(CONTRACT_ID)}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1 underline underline-offset-2"
      >
        Escrow task #{task.chain_id} on Stellar{" "}
        <ExternalLink size={12} aria-hidden />
      </a>
      <button
        className="inline-flex items-center gap-1 font-semibold underline underline-offset-2"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          await syncTask(task.id)
            .catch((e: Error) => setError(e.message))
            .finally(() => setBusy(false));
        }}
      >
        <RefreshCw size={12} aria-hidden />
        {busy ? "Checking…" : "Check Stellar again"}
      </button>
      {error && <span className="text-danger">{error}</span>}
    </p>
  );
}

function linkify(text: string) {
  return text.split(/(https?:\/\/\S+)/g).map((part, i) =>
    /^https?:\/\//.test(part) ? (
      <a
        key={i}
        href={part}
        target="_blank"
        rel="noreferrer"
        className="font-semibold underline"
      >
        {part}
      </a>
    ) : (
      part
    ),
  );
}
