export type TaskStatus =
  | "draft"
  | "open"
  | "in_progress"
  | "delivered"
  | "completed"
  | "cancelled"
  | "refunded";

export type Category =
  | "design"
  | "translation"
  | "tutoring"
  | "writing"
  | "other";

export const CATEGORIES: { value: Category; label: string }[] = [
  { value: "design", label: "Graphic design" },
  { value: "translation", label: "Translation" },
  { value: "tutoring", label: "Tutoring" },
  { value: "writing", label: "Writing" },
  { value: "other", label: "Something else" },
];

export const STATUS_LABEL: Record<TaskStatus, string> = {
  draft: "Not funded yet",
  open: "Open",
  in_progress: "In progress",
  delivered: "Delivered",
  completed: "Paid",
  cancelled: "Cancelled",
  refunded: "Refunded",
};

/** One per signed-in person; the id is their Supabase auth user id. */
export interface Profile {
  id: string;
  name: string;
  stellar_address: string | null;
  skills: string | null;
  onboarded: boolean;
  created_at: string;
}

/** The fields a person can change on their own profile. */
export type ProfilePatch = Partial<
  Pick<Profile, "name" | "stellar_address" | "skills" | "onboarded">
>;

/** A Stellar transaction that moved a task. */
export interface TxRecord {
  fn: string;
  hash: string;
  at: string;
}

export interface Task {
  id: string;
  title: string;
  description: string;
  category: Category;
  price_usdc: number;
  deadline: string; // YYYY-MM-DD, due by the end of that day (UTC)
  review_days: number;
  contact: string;
  status: TaskStatus;
  poster_id: string;
  poster_name: string;
  assignee_id: string | null;
  assignee_name: string | null;
  chain_id: number | null;
  poster_address: string | null;
  freelancer_address: string | null;
  txs: TxRecord[];
  delivery_note: string | null;
  created_at: string;
  funded_at: string | null;
  accepted_at: string | null;
  delivered_at: string | null;
  completed_at: string | null;
  closed_at: string | null;
}

export type NewTask = Pick<
  Task,
  | "title"
  | "description"
  | "category"
  | "price_usdc"
  | "deadline"
  | "review_days"
  | "contact"
>;

/** On the public board: everything except unfunded drafts. */
export const isListed = (t: Pick<Task, "status">) => t.status !== "draft";

/** Money is still locked in the contract. */
export const isActive = (t: Pick<Task, "status">) =>
  t.status === "open" || t.status === "in_progress" || t.status === "delivered";
