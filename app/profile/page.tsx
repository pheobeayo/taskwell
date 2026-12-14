// File: app/profile/page.tsx
"use client";

import { useState } from "react";
import Link from "next/link";
import { LogOut } from "lucide-react";
import { useMe } from "@/components/Identity";
import { WalletPanel } from "@/components/Wallet";
import { updateMyProfile } from "@/lib/store";
import type { Profile } from "@/lib/types";

export default function ProfilePage() {
  const { me, email, ready, askToJoin, signOut } = useMe();

  if (!ready) return null;

  if (!me)
    return (
      <div className="max-w-2xl">
        <h1 className="font-display text-3xl font-bold sm:text-4xl">
          Profile and wallet
        </h1>
        <p className="mt-2 text-ink-soft">
          Sign in to post tasks, take them on and get paid.
        </p>
        <button onClick={askToJoin} className="btn-primary mt-5">
          Join with Google
        </button>
      </div>
    );

  return (
    <div className="max-w-2xl space-y-10">
      <h1 className="font-display text-3xl font-bold sm:text-4xl">{me.name}</h1>
      {/* Remount when the saved profile changes, so the form shows what is stored */}
      <Details
        key={`${me.name}|${me.skills}`}
        me={me}
      />
      <WalletPanel />
      <Account email={email} onSignOut={signOut} />
    </div>
  );
}

function Account({
  email,
  onSignOut,
}: {
  email: string | null;
  onSignOut: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <section className="rounded-[20px] border border-line p-5 sm:p-7">
      <h2 className="font-display text-lg font-bold">Account</h2>
      <p className="mt-2 text-ink-soft">
        Signed in with Google
        {email ? (
          <>
            {" "}
            as <span className="font-semibold text-ink break-all">{email}</span>
          </>
        ) : null}
        . Your email isn&apos;t shown to other users.
      </p>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          await onSignOut().finally(() => setBusy(false));
        }}
        className="btn-ghost mt-4"
      >
        <LogOut size={16} aria-hidden />
        {busy ? "Signing out…" : "Sign out"}
      </button>
      <p className="mt-3 text-sm text-ink-soft">
        This signs you out of Taskwell on this device. Your Google account stays
        signed in elsewhere, and next time Google lets you choose which account
        to use.
      </p>
      <p className="mt-4 text-sm">
        <Link
          href="/terms"
          className="font-semibold underline underline-offset-4"
        >
          Terms of Service
        </Link>
        <span className="mx-2 text-ink-soft">·</span>
        <Link
          href="/privacy"
          className="font-semibold underline underline-offset-4"
        >
          Privacy Policy
        </Link>
      </p>
    </section>
  );
}

function Details({ me }: { me: Profile }) {
  const [name, setName] = useState(me.name);
  const [skills, setSkills] = useState(me.skills ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim())
      return setMsg({
        ok: false,
        text: "Add the name people see on your tasks.",
      });
    setBusy(true);
    setMsg(null);
    try {
      await updateMyProfile(me.id, {
        name: name.trim(),
        skills: skills.trim() || null,
        onboarded: true,
      });
      setMsg({ ok: true, text: "Profile saved." });
    } catch (err) {
      setMsg({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={save}
      className="space-y-5 rounded-[20px] bg-paper p-5 shadow-ticket sm:p-7"
    >
      <label className="field">
        <span>Your name</span>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={60}
        />
        <small>Shown on every task you post or take on.</small>
      </label>
      <label className="field">
        <span>What you can do</span>
        <textarea
          rows={3}
          value={skills}
          onChange={(e) => setSkills(e.target.value)}
          placeholder="Igbo translation, flyer design, maths tutoring"
          maxLength={300}
        />
      </label>
      {msg && (
        <p
          className={`text-sm font-semibold ${msg.ok ? "text-teal" : "text-danger"}`}
        >
          {msg.text}
        </p>
      )}
      <button className="btn-primary" disabled={busy}>
        {busy ? "Saving…" : "Save profile"}
      </button>
    </form>
  );
}
