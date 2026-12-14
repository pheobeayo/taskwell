"use client";

import Link from "next/link";
import {
  GraduationCap,
  Languages,
  Palette,
  PenLine,
  Sparkles,
} from "lucide-react";
import type { Category, Task, TaskStatus } from "@/lib/types";
import { CATEGORIES, STATUS_LABEL } from "@/lib/types";
import { deadlineText, formatNaira, formatUsdc } from "@/lib/format";
import { useNairaPerUsd } from "@/lib/hooks";

const CAT_ICON: Record<Category, typeof Palette> = {
  design: Palette,
  translation: Languages,
  tutoring: GraduationCap,
  writing: PenLine,
  other: Sparkles,
};

export function CategoryTag({ category }: { category: Category }) {
  const Icon = CAT_ICON[category];
  const label = CATEGORIES.find((c) => c.value === category)?.label ?? category;
  return (
    <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-soft">
      <Icon size={15} aria-hidden />
      {label}
    </span>
  );
}

type Step = "open" | "in_progress" | "delivered" | "completed";
const STEPS: Step[] = ["open", "in_progress", "delivered", "completed"];

const TONE: Record<TaskStatus, { dot: string; ring: string; stub: string }> = {
  draft: { dot: "bg-line", ring: "ring-mist", stub: "bg-mist" },
  open: { dot: "bg-gold", ring: "ring-gold-wash", stub: "bg-gold" },
  in_progress: { dot: "bg-iris", ring: "ring-iris-wash", stub: "bg-iris-wash" },
  delivered: { dot: "bg-iris", ring: "ring-iris-wash", stub: "bg-iris-wash" },
  completed: { dot: "bg-teal", ring: "ring-teal-wash", stub: "bg-teal-wash" },
  cancelled: { dot: "bg-line", ring: "ring-mist", stub: "bg-mist" },
  refunded: { dot: "bg-line", ring: "ring-mist", stub: "bg-mist" },
};

/** Four-stop track: open, in progress, delivered, paid. Closed tasks show a label only. */
export function StatusRail({ status }: { status: TaskStatus }) {
  const label = STATUS_LABEL[status];
  const at = STEPS.indexOf(status as Step);
  const tone = TONE[status];
  return (
    <div className="flex items-center gap-3" aria-label={`Status: ${label}`}>
      {at >= 0 && (
        <div className="flex items-center" aria-hidden>
          {STEPS.map((s, i) => (
            <div key={s} className="flex items-center">
              {i > 0 && (
                <span
                  className={`h-0.5 w-4 ${i <= at ? tone.dot : "bg-line"}`}
                />
              )}
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  i < at
                    ? tone.dot
                    : i === at
                      ? `${tone.dot} ring-4 ring-offset-0 ${tone.ring}`
                      : "bg-line"
                }`}
              />
            </div>
          ))}
        </div>
      )}
      <span className="text-sm font-semibold">{label}</span>
    </div>
  );
}

export function PriceStub({
  task,
  size = "md",
}: {
  task: Task;
  size?: "md" | "lg";
}) {
  const rate = useNairaPerUsd();
  const big = size === "lg";
  const price = Number(task.price_usdc);
  return (
    <div
      className={`relative flex flex-wrap items-baseline justify-center gap-x-2 overflow-hidden px-5 text-center sm:flex-col sm:flex-nowrap sm:items-center ${TONE[task.status].stub} ${
        big
          ? "py-5 sm:min-w-[220px] sm:py-8"
          : "py-3.5 sm:min-w-[150px] sm:py-5"
      }`}
    >
      <span
        className={`font-display font-extrabold tabular-nums leading-none tracking-tight text-plum ${
          big ? "text-5xl" : "text-3xl"
        }`}
      >
        ${formatUsdc(price)}
      </span>
      <span className="font-display text-sm font-semibold text-plum sm:mt-1">
        USDC
      </span>
      {rate && (
        <span className="basis-full text-xs text-plum/70 sm:mt-1">
          about {formatNaira(price * rate)}
        </span>
      )}
      {task.status === "completed" && (
        <span className="stamp-in absolute right-3 top-3 -rotate-8 rounded-md border-[3px] border-teal bg-teal-wash/80 px-2 py-0.5 font-display text-lg font-extrabold leading-tight text-teal">
          Paid
        </span>
      )}
    </div>
  );
}

export function TicketCard({ task }: { task: Task }) {
  const due = deadlineText(task.deadline);
  return (
    <Link
      href={`/tasks/${task.id}`}
      className="group flex flex-col overflow-hidden rounded-[18px] bg-paper shadow-ticket outline-offset-4 transition-transform hover:-translate-y-0.5 sm:flex-row"
    >
      <div className="flex flex-1 flex-col gap-3 p-5">
        <CategoryTag category={task.category} />
        <h3 className="font-display text-lg font-bold leading-snug group-hover:underline group-hover:decoration-2 group-hover:underline-offset-4">
          {task.title}
        </h3>
        <p className="line-clamp-2 text-ink-soft">{task.description}</p>
        <div className="mt-auto flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pt-2">
          <div className="flex flex-wrap items-center gap-2">
            <StatusRail status={task.status} />
          </div>
          <span className="text-sm text-ink-soft">
            {task.poster_name},{" "}
            <span
              className={
                due.urgent && isWorking(task.status)
                  ? "font-semibold text-danger"
                  : ""
              }
            >
              {isWorking(task.status)
                ? due.text.toLowerCase()
                : STATUS_LABEL[task.status].toLowerCase()}
            </span>
          </span>
        </div>
      </div>
      <div className="perf hidden sm:block" />
      <div className="perf-h sm:hidden" />
      <PriceStub task={task} />
    </Link>
  );
}

const isWorking = (s: TaskStatus) =>
  s === "open" || s === "in_progress" || s === "draft";
