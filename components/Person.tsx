"use client";

export function Person({
  name,
}: {
  id?: string | null;
  name: string | null;
}) {
  return <strong className="text-ink">{name}</strong>;
}
