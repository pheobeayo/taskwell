"use client";

import { api } from "./api";
import { db } from "./supabase";
import type { NewTask, Profile, ProfilePatch, Task } from "./types";

function fail(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

const localListeners = new Set<() => void>();
export const notifyChanged = () => localListeners.forEach((l) => l());

async function rpc(fn: string, args: Record<string, unknown>): Promise<Task> {
  const { data, error } = await db().rpc(fn, args);
  fail(error);
  notifyChanged();
  return data as Task;
}

// ---------- tasks ----------

export async function listTasks(): Promise<Task[]> {
  const { data, error } = await db()
    .from("tasks")
    .select("*")
    .order("created_at", { ascending: false });
  fail(error);
  return (data ?? []) as Task[];
}

export async function getTask(id: string): Promise<Task | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data, error } = await db()
    .from("tasks")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  fail(error);
  return data as Task | null;
}

/** Saves the task as a draft. Funding it on Stellar puts it on the board. */
export function createTask(input: NewTask) {
  return rpc("create_task", {
    p_title: input.title,
    p_description: input.description,
    p_category: input.category,
    p_price_usdc: input.price_usdc,
    p_deadline: input.deadline,
    p_review_days: input.review_days,
    p_contact: input.contact,
  });
}

export async function deleteDraft(id: string) {
  const { error } = await db().rpc("delete_draft", { p_task: id });
  fail(error);
  notifyChanged();
}

export const setDeliveryNote = (id: string, note: string) =>
  rpc("set_delivery_note", { p_task: id, p_note: note });

/** Ask the server to copy the task's state from the escrow contract. */
export async function syncTask(
  id: string,
  input: { chainId?: string; txHash?: string } = {},
): Promise<Task> {
  const { task } = await api<{ task: Task }>(`/api/tasks/${id}/sync`, input);
  notifyChanged();
  return task;
}

// ---------- profiles ----------

export async function listProfiles(): Promise<Profile[]> {
  const { data, error } = await db()
    .from("profiles")
    .select("*")
    .order("created_at");
  fail(error);
  return (data ?? []) as Profile[];
}

export async function getProfile(id: string): Promise<Profile | null> {
  const { data, error } = await db()
    .from("profiles")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  fail(error);
  return data as Profile | null;
}

/** Row-level security only lets people update their own row. */
export async function updateMyProfile(
  id: string,
  patch: ProfilePatch,
): Promise<Profile> {
  const { data, error } = await db()
    .from("profiles")
    .update(patch)
    .eq("id", id)
    .select()
    .single();
  if (error?.code === "23505")
    throw new Error("Another Taskwell account already uses this wallet.");
  fail(error);
  notifyChanged();
  return data as Profile;
}

// ---------- live updates ----------

let channelSeq = 0;

export function subscribe(onChange: () => void): () => void {
  localListeners.add(onChange);
  const client = db();
  const channel = client
    .channel(`taskwell-${++channelSeq}-${Math.random().toString(36).slice(2)}`)
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "tasks" },
      onChange,
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "profiles" },
      onChange,
    )
    .subscribe();
  return () => {
    localListeners.delete(onChange);
    client.removeChannel(channel);
  };
}
