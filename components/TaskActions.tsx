"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { MessageCircle } from "lucide-react";
import { useMe } from "@/components/Identity";
import { useWallet, WalletGate } from "@/components/Wallet";
import { useNow } from "@/lib/hooks";
import { deleteDraft, setDeliveryNote, syncTask } from "@/lib/store";
import { formatDateTime, formatUsdc } from "@/lib/format";
import {
  DAY_SECONDS,
  deadlineSeconds,
  explainChainError,
  toUnits,
  uuidBytes,
} from "@/lib/stellar/config";
import { arg, callEscrow } from "@/lib/stellar/wallet";
import type { Task } from "@/lib/types";

type Progress = "sign" | "confirm" | "sync" | null;

const PROGRESS: Record<Exclude<Progress, null>, string> = {
  sign: "Confirm in your wallet…",
  confirm: "Waiting for Stellar…",
  sync: "Updating the board…",
};

/** Run one escrow call, then copy the result onto the board. */
function useEscrowCall(task: Task) {
  const { address } = useWallet();
  const [progress, setProgress] = useState<Progress>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(
    fn: string,
    args: (signer: string) => Parameters<typeof callEscrow>[2],
    before?: () => Promise<unknown>,
  ) {
    if (!address) return setError("Connect your wallet first.");
    setError(null);
    try {
      setProgress("sign");
      await before?.();
      const res = await callEscrow(address, fn, args(address), (s) =>
        setProgress(s),
      );
      setProgress("sync");
      await syncTask(task.id, {
        txHash: res.hash,
        chainId:
          fn === "create_task" && res.value !== undefined
            ? String(res.value)
            : undefined,
      });
    } catch (e) {
      setError(explainChainError(e));
    } finally {
      setProgress(null);
    }
  }

  return {
    run,
    busy: progress !== null,
    label: progress ? PROGRESS[progress] : null,
    error,
  };
}

export function TaskActions({ task }: { task: Task }) {
  const { me, askToJoin } = useMe();
  const { address } = useWallet();
  const now = useNow() / 1000;
  const call = useEscrowCall(task);
  const router = useRouter();

  const price = formatUsdc(Number(task.price_usdc));
  const isPoster = me?.id === task.poster_id;
  const isAssignee =
    (!!me && me.id === task.assignee_id) ||
    (!!address && address === task.freelancer_address);
  const due = deadlineSeconds(task.deadline);
  const pastDeadline = now > 0 && now > due;
  const reviewEnds = task.delivered_at
    ? Date.parse(task.delivered_at) / 1000 + task.review_days * DAY_SECONDS
    : null;
  const chainId = task.chain_id ?? 0;

  const status = call.error ? (
    <p className="text-sm font-semibold text-danger" role="alert">
      {call.error}
    </p>
  ) : null;

  const button = (text: string, onClick: () => void, ghost = false) => (
    <button
      className={ghost ? "btn-ghost" : "btn-primary"}
      disabled={call.busy}
      onClick={onClick}
    >
      {call.label ?? text}
    </button>
  );

  // ---------- finished ----------
  if (task.status === "completed")
    return (
      <Panel title="Paid">
        {task.assignee_name ?? "The freelancer"} received {price} USDC from the
        escrow
        {task.completed_at ? ` on ${formatDateTime(task.completed_at)}` : ""}.
      </Panel>
    );
  if (task.status === "cancelled")
    return (
      <Panel title="Cancelled">
        Nobody took this task, so {task.poster_name} cancelled it and the{" "}
        {price} USDC went back to their wallet.
      </Panel>
    );
  if (task.status === "refunded")
    return (
      <Panel title="Refunded">
        The work wasn&apos;t delivered by the deadline, so the {price} USDC went
        back to {task.poster_name}.
      </Panel>
    );

  if (!me)
    return (
      <Panel title="Can you do this?">
        <span className="block">
          Sign in to take this task. The {price} USDC is already locked in the
          escrow.
        </span>
        <button className="btn-primary mt-4" onClick={askToJoin}>
          Join to accept this task
        </button>
      </Panel>
    );

  // ---------- draft: only the poster sees it ----------
  if (task.status === "draft")
    return (
      <div className="space-y-4">
        <h3 className="font-display text-lg font-bold">
          Fund it to put it on the board
        </h3>
        <p className="text-ink-soft">
          Lock {price} USDC in the Taskwell escrow on Stellar. Freelancers can
          see the money is there before they start, and you get it back if
          nobody takes the task.
        </p>
        {pastDeadline ? (
          <p className="font-semibold text-danger">
            The deadline has passed. Delete this draft and post the task again.
          </p>
        ) : (
          <WalletGate needUsdc={Number(task.price_usdc)}>
            {button(`Lock ${price} USDC and list it`, () =>
              call.run("create_task", (signer) => [
                arg.address(signer),
                arg.bytes(uuidBytes(task.id)),
                arg.i128(toUnits(Number(task.price_usdc))),
                arg.u64(due),
                arg.u64(task.review_days * DAY_SECONDS),
              ]),
            )}
          </WalletGate>
        )}
        {status}
        <button
          className="text-sm font-semibold text-ink-soft underline underline-offset-4 hover:text-danger"
          disabled={call.busy}
          onClick={async () => {
            await deleteDraft(task.id);
            router.push("/work");
          }}
        >
          Delete this draft
        </button>
      </div>
    );

  // ---------- open ----------
  if (task.status === "open") {
    if (isPoster)
      return (
        <div className="space-y-4">
          <h3 className="font-display text-lg font-bold">
            Waiting for a freelancer
          </h3>
          <p className="text-ink-soft">
            Your {price} USDC is locked in the escrow. Freelancers will reach
            you at {task.contact} with questions.
          </p>
          <WalletGate>
            {button(
              `Cancel and get ${price} USDC back`,
              () => call.run("cancel_task", () => [arg.u64(chainId)]),
              true,
            )}
          </WalletGate>
          {status}
        </div>
      );
    return (
      <div className="space-y-4">
        <h3 className="font-display text-lg font-bold">Can you do this?</h3>
        <p className="text-ink-soft">
          The {price} USDC is already locked in the escrow. Ask{" "}
          {task.poster_name} anything first. When you accept, the task is yours
          and nobody else can take it.
        </p>
        <Contact task={task} />
        {pastDeadline ? (
          <p className="font-semibold text-danger">
            The deadline has passed, so this task can&apos;t be accepted.
          </p>
        ) : (
          <WalletGate>
            {button(`Accept for ${price} USDC`, () =>
              call.run("accept_task", (signer) => [
                arg.u64(chainId),
                arg.address(signer),
              ]),
            )}
          </WalletGate>
        )}
        {status}
      </div>
    );
  }

  // ---------- in progress ----------
  if (task.status === "in_progress") {
    if (isAssignee)
      return (
        <div className="space-y-4">
          <h3 className="font-display text-lg font-bold">Deliver the work</h3>
          <p className="text-ink-soft">
            Add a link to what you made, then mark it delivered by the end of{" "}
            {task.deadline} (UTC). {task.poster_name} then has{" "}
            {task.review_days} {task.review_days === 1 ? "day" : "days"} to
            approve. If they don&apos;t answer, you can claim the {price} USDC
            yourself.
          </p>
          <DeliveryForm
            task={task}
            busy={call.busy}
            submitLabel={call.label ?? "Mark as delivered"}
            disabled={pastDeadline}
            onDeliver={(note) =>
              call.run(
                "deliver",
                () => [arg.u64(chainId)],
                () => setDeliveryNote(task.id, note),
              )
            }
          />
          {pastDeadline && (
            <p className="font-semibold text-danger">
              The deadline has passed. {task.poster_name} can now take the
              money back.
            </p>
          )}
          {status}
          <WalletGate>
            <button
              className="text-sm font-semibold text-ink-soft underline underline-offset-4 hover:text-danger"
              disabled={call.busy}
              onClick={() => call.run("release_task", () => [arg.u64(chainId)])}
            >
              I can&apos;t finish this, give the task back
            </button>
          </WalletGate>
        </div>
      );
    if (isPoster)
      return (
        <div className="space-y-4">
          <h3 className="font-display text-lg font-bold">
            {task.assignee_name ?? "A freelancer"} is on it
          </h3>
          <p className="text-ink-soft">
            The work is due by the end of {task.deadline} (UTC). When it&apos;s
            delivered, you approve it here and the escrow pays them.
          </p>
          <WalletGate>
            <div className="flex flex-wrap gap-3">
              {pastDeadline &&
                button(`Take back your ${price} USDC`, () =>
                  call.run("reclaim", () => [arg.u64(chainId)]),
                )}
              {button(
                `Pay ${price} USDC now`,
                () => call.run("approve", () => [arg.u64(chainId)]),
                pastDeadline,
              )}
            </div>
          </WalletGate>
          {status}
        </div>
      );
    return (
      <Panel title={`Taken by ${task.assignee_name ?? "a freelancer"}`}>
        This task is in progress.{" "}
        <Link href="/tasks" className="font-semibold text-ink underline">
          Find an open one
        </Link>
        .
      </Panel>
    );
  }

  // ---------- delivered ----------
  const canClaim = reviewEnds !== null && now >= reviewEnds;
  const reviewText = reviewEnds
    ? formatDateTime(new Date(reviewEnds * 1000).toISOString())
    : "";
  if (isPoster)
    return (
      <div className="space-y-4">
        <h3 className="font-display text-lg font-bold">Review the work</h3>
        <p className="text-ink-soft">
          {task.assignee_name ?? "The freelancer"} marked it delivered. Check
          the work, then approve to release {price} USDC from the escrow.
          {!canClaim &&
            ` If you don't answer by ${reviewText}, they can claim it.`}
        </p>
        <WalletGate>
          {button(`Approve and pay ${price} USDC`, () =>
            call.run("approve", () => [arg.u64(chainId)]),
          )}
        </WalletGate>
        {status}
      </div>
    );
  if (isAssignee)
    return (
      <div className="space-y-4">
        <h3 className="font-display text-lg font-bold">
          {canClaim ? "Claim your payment" : `Waiting for ${task.poster_name}`}
        </h3>
        <p className="text-ink-soft">
          {canClaim
            ? `${task.poster_name} didn't answer within ${task.review_days} days, so you can take the ${price} USDC from the escrow now.`
            : `${task.poster_name} has until ${reviewText} to approve. After that you can claim the ${price} USDC yourself.`}
        </p>
        {canClaim && (
          <WalletGate>
            {button(`Claim ${price} USDC`, () =>
              call.run("claim_payment", () => [arg.u64(chainId)]),
            )}
          </WalletGate>
        )}
        {status}
        <DeliveryForm
          task={task}
          busy={call.busy}
          submitLabel="Update the link"
          onChain={false}
          onDeliver={(note) => setDeliveryNote(task.id, note)}
        />
      </div>
    );
  return (
    <Panel title="Delivered">
      {task.assignee_name ?? "The freelancer"} delivered the work and{" "}
      {task.poster_name} is reviewing it.
    </Panel>
  );
}

function DeliveryForm({
  task,
  busy,
  submitLabel,
  disabled,
  onChain = true,
  onDeliver,
}: {
  task: Task;
  busy: boolean;
  submitLabel: string;
  disabled?: boolean;
  onChain?: boolean;
  onDeliver: (note: string) => Promise<unknown> | void;
}) {
  const [note, setNote] = useState(task.delivery_note ?? "");
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (note.trim().length < 5)
          return setError("Add a link to the work or a short note about it.");
        setError(null);
        try {
          await onDeliver(note.trim());
        } catch (err) {
          setError((err as Error).message);
        }
      }}
    >
      <label className="field">
        <span>Link to the work</span>
        <textarea
          rows={3}
          value={note}
          maxLength={2000}
          onChange={(e) => setNote(e.target.value)}
          placeholder="https://drive.google.com/… and anything the poster should know"
        />
      </label>
      {error && <p className="text-sm font-semibold text-danger">{error}</p>}
      {onChain ? (
        <WalletGate>
          <button className="btn-primary" disabled={busy || disabled}>
            {submitLabel}
          </button>
        </WalletGate>
      ) : (
        <button className="btn-ghost" disabled={busy}>
          {submitLabel}
        </button>
      )}
    </form>
  );
}

function Contact({ task }: { task: Task }) {
  return (
    <p className="flex items-start gap-2 rounded-xl bg-mist p-3.5 text-sm">
      <MessageCircle size={16} className="mt-0.5 shrink-0" />
      <span>
        Contact {task.poster_name}:{" "}
        <strong className="break-all">{task.contact}</strong>
      </span>
    </p>
  );
}

function Panel({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-3">
      <h3 className="font-display text-lg font-bold">{title}</h3>
      <div className="text-ink-soft">{children}</div>
    </div>
  );
}
