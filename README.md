# Taskwell

**Small jobs, paid in dollars, held safe until the work is done.**

Taskwell is a jobs board for small, cross-border tasks. A poster in Nairobi can hire a freelancer in Lagos, and the full price sits in a Stellar smart contract (USDC) until the work is delivered. Taskwell never holds the money and takes no cut.

Built for **Stellar Hacks: Full Orbit** (December 2026).

> **Status: work in progress.** The app started as WorkBolt, a Lightning version built for an earlier hackathon. The Stellar escrow contract is written and tested. The web app still uses the old Lightning payment flow until it is switched over to the contract. See [What was built when](#what-was-built-when).

---

## Contents

1. [The problem](#the-problem)
2. [How Taskwell works](#how-taskwell-works)
3. [What was built when](#what-was-built-when)
4. [The escrow contract](#the-escrow-contract)
5. [How to run](#how-to-run)
6. [Project structure](#project-structure)
7. [Notes for contributors and AI agents](#notes-for-contributors-and-ai-agents)
8. [Known limits](#known-limits)
9. [Team and license](#team-and-license)

---

## The problem

A client in Nairobi wants to pay in shillings. The freelancer in Lagos can only receive naira. For a small job, moving the money across the border costs more and takes longer than the work itself:

- **Every conversion takes a bite.** Bank fees, exchange spreads and transfer charges eat a big share of a small payment.
- **It's slow.** A one-hour task can take days to clear.
- **Strangers don't trust each other.** Will the poster pay? Will the freelancer deliver?
- **Platforms hold the money**, so you end up trusting the platform, not the person.

## How Taskwell works

- **One currency for everyone.** Every task is priced in USDC, the same in Lagos and Nairobi.
- **The money is locked up front.** Posting a task locks its full price in the escrow contract. A freelancer can see the money is really there before starting.
- **Clear rules for releasing it.** The poster approves and the freelancer is paid. If the poster goes quiet after delivery, the freelancer can claim the payment once the review period ends. If nobody takes the task, or the freelancer misses the deadline, the poster gets the money back.
- **Fair by design.** Real sign-in (Google), and both the database and the contract stop a poster from taking their own task.

```mermaid
sequenceDiagram
    actor Ada as Ada (poster)
    participant C as Escrow contract
    actor Tolu as Tolu (freelancer)
    Ada->>C: create_task (locks 25 USDC)
    Tolu->>C: accept_task
    Tolu->>C: deliver (review clock starts)
    alt Ada approves
        Ada->>C: approve
        C-->>Tolu: 25 USDC
    else Ada says nothing until the review period ends
        Tolu->>C: claim_payment
        C-->>Tolu: 25 USDC
    end
```

## What was built when

Only work done during Full Orbit (December 14 to 29, 2026) is new. The commit history shows the split.

| Part | Built before Full Orbit (WorkBolt) | Built during Full Orbit |
| --- | --- | --- |
| Next.js app: board, post a task, task page, My work, profiles | yes | renamed to Taskwell |
| Supabase schema, row-level security, task functions | yes | |
| Google sign-in | yes | |
| Lightning payments, hold-invoice bond, Flash, Trezor | yes (to be removed) | |
| Soroban escrow contract (`contracts/escrow`) and its tests | | yes |
| Stellar wallet connect and app wired to the contract | | in progress |

## The escrow contract

`contracts/escrow` is a Soroban contract in Rust. Full details, the state diagram and deploy steps are in [contracts/README.md](contracts/README.md).

| Function | Who signs | What it does |
| --- | --- | --- |
| `create_task` | poster | Locks the full price in USDC |
| `accept_task` | freelancer | Takes an open task (not the poster) |
| `release_task` | freelancer | Gives the task back to the board |
| `deliver` | freelancer | Marks the work done, starts the review clock |
| `approve` | poster | Pays the freelancer |
| `claim_payment` | freelancer | Collects payment after a silent review period |
| `cancel_task` | poster | Refund when nobody took the task |
| `reclaim` | poster | Refund when the freelancer missed the deadline |

**Testnet deployment:** contract ID and transaction hashes will be added here.

## How to run

### Contract

You need Rust and, to build and deploy, the [Stellar CLI](https://developers.stellar.org/docs/tools/cli).

```bash
cargo test                      # 19 tests, from the repo root
rustup target add wasm32v1-none
stellar contract build          # builds target/wasm32v1-none/release/taskwell_escrow.wasm
```

Deploy steps are in [contracts/README.md](contracts/README.md).

### Web app

You need Node 20+, Yarn, a Supabase project and a Google Cloud OAuth client.

1. **Install**
   ```bash
   yarn
   ```
   Then create `.env.local` with the variables in step 4.
2. **Database.** In the Supabase SQL editor, run all of `supabase/schema.sql`. It drops and recreates Taskwell's tables, so only run it on a fresh project or when you're happy to clear the board.
3. **Google sign-in**
   1. Google Cloud → Google Auth Platform: create the consent screen (External), then **Audience → Publish app** so anyone can sign in. Don't upload a logo; that triggers Google verification.
   2. **Clients → Create client → Web application.** JavaScript origins: `http://localhost:3000` and your deployed URL. Redirect URI: the **Callback URL** shown in Supabase → Authentication → Sign In / Providers → Google.
   3. Paste the client ID and secret into that Supabase Google panel and enable it.
   4. Supabase → Authentication → URL Configuration: **Site URL** = your deployed URL; **Redirect URLs** = `http://localhost:3000/**` and `https://<your-app>/**`.
4. **Environment** (`.env.local`):

   | Variable | Required | What it is |
   | --- | --- | --- |
   | `NEXT_PUBLIC_SUPABASE_URL` | yes | Supabase project URL |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | yes | Supabase **publishable** key (`sb_publishable_…`) |
   | `SUPABASE_SECRET_KEY` | yes | Supabase **secret** key (`sb_secret_…`). Server only; never prefix with `NEXT_PUBLIC_`. |
   | `NEXT_PUBLIC_TREZOR_MANIFEST_EMAIL` | yes, for now | Contact email Trezor Connect asks apps for (goes away with the Lightning flow) |
   | `NEXT_PUBLIC_CONTACT_EMAIL` | no | Shown on Terms and Privacy |
   | `FLASH_API_URL` | no | Old Lightning flow only |
   | `TASKWELL_NWC_URL` | no | Old Lightning flow only. Empty switches the bond off. |
   | `ESCROW_CLAIM_AFTER_MINUTES` | no | Old Lightning flow only. Default 60. |

5. **Run**
   ```bash
   yarn dev      # http://localhost:3000
   yarn lint
   yarn build
   ```

## Project structure

```
contracts/escrow/            Soroban escrow contract (Rust) and tests
app/                         Next.js pages and API routes
  tasks/, work/, profile/    board, post a task, task page, My work, profile
  api/                       server routes (old Lightning flow: escrow, flash, lnurl, verify-signature)
components/                  UI: tickets, sign-in, payment screens
lib/                         data access (Supabase), helpers
lib/server/                  server-only code
supabase/schema.sql          tables, row-level security, task functions, realtime
```

## Notes for contributors and AI agents

- **Next.js 16 with breaking changes.** Read `AGENTS.md` and the guides in `node_modules/next/dist/docs/` before changing framework code. `cacheComponents` is on: read dates and the URL only in client effects or behind `<Suspense>`.
- **No `src/` folder.** `@/*` maps to the repo root.
- **Never trust the browser with rules.** Task actions in the database go through `security definer` functions in `supabase/schema.sql` that check `auth.uid()`. Money rules live in the contract.
- **Server secrets stay in `lib/server/`.** Those files start with `import "server-only"`.
- **Styling:** Tailwind utility classes, `lucide-react` icons, mobile first. Design tokens live in `app/globals.css`.
- **Before pushing:** `cargo test`, `yarn lint` and `yarn build`.

## Known limits

- The web app is not yet wired to the contract (see [What was built when](#what-was-built-when)).
- No dispute or "request changes" step. Once work is delivered, the poster approves it or the freelancer can claim after the review period.
- One Google account per person is enforced; one human per account isn't.

## Team and license

Built by **Ifeoluwa Sanni** and **Oluwakemi Atoyebi**.

All rights reserved. The source is shared for review; it isn't licensed for reuse. Open-source dependencies keep their own licenses.
