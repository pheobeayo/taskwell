# Taskwell

**Small jobs, paid in dollars, held safe until the work is done.**

Taskwell is a jobs board for small, cross-border tasks. A poster in Nairobi can hire a freelancer in Lagos, and the full price sits in a Stellar smart contract (USDC) until the work is delivered. Taskwell never holds the money and takes no cut.

Built for **Stellar Hacks: Full Orbit** (December 2026).

> **Status: work in progress.** The escrow contract is written and tested, and the app now runs every payment step through it. The testnet deployment (contract ID and transaction hashes) is still to come. See [What was built when](#what-was-built-when).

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

| Part | Built before Full Orbit | Built during Full Orbit |
| --- | --- | --- |
| Next.js app shell: board, post a task, task page, My work, profiles | yes | renamed to Taskwell, reworked for USDC and the escrow |
| Google sign-in | yes | |
| Supabase schema and row-level security | yes | rewritten: drafts, Stellar fields, transaction history |
| Lightning payments, Flash, Trezor | yes | removed |
| Soroban escrow contract (`contracts/escrow`) and its tests | | yes |
| Stellar wallet connect (Stellar Wallets Kit), USDC trustline, balances | | yes |
| Every task step signed in the wallet and sent to the contract | | yes |
| Server sync that reads the contract and updates the board | | yes |
| Testnet deployment, contract ID and transaction hashes | | to do |

## The escrow contract

`contracts/escrow` is a Soroban contract in Rust. Full details, the state diagram and deploy steps are in [contracts/README.md](contracts/README.md).

| Function | Who signs | What it does |
| --- | --- | --- |
| `create_task` | poster | Locks the full price in USDC. Stores the app's task id as a reference |
| `accept_task` | freelancer | Takes an open task (not the poster) |
| `release_task` | freelancer | Gives the task back to the board |
| `deliver` | freelancer | Marks the work done, starts the review clock |
| `approve` | poster | Pays the freelancer |
| `claim_payment` | freelancer | Collects payment after a silent review period |
| `cancel_task` | poster | Refund when nobody took the task |
| `reclaim` | poster | Refund when the freelancer missed the deadline |

**Testnet deployment:** contract ID and transaction hashes will be added here.

### How the app talks to the contract

- **The browser signs, the contract decides.** Each button on a task (fund, accept, deliver, approve, claim, cancel, reclaim) builds a Soroban call, asks the person's wallet to sign it, and sends it to Stellar.
- **The board is a mirror.** After each transaction, the browser asks `POST /api/tasks/[id]/sync` to refresh the task. The server reads the task from the contract and writes what it finds. It never takes a status from the browser.
- **Listings can't be hijacked.** `create_task` stores the app's task id on chain. When a draft is first linked to a funded task, the server checks that reference, and that the amount, deadline and review period match the listing.
- **Every step links to Stellar.** The server checks each transaction hash it is given (it succeeded, called this contract, and was for this task) and adds it to the task's timeline, with a link to the block explorer.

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

You need Node 20.9+ (`nvm use` picks it up from `.nvmrc`), Yarn, a Supabase project and a Google Cloud OAuth client.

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
   | `NEXT_PUBLIC_TASKWELL_CONTRACT_ID` | yes | The deployed escrow contract (`C…`) |
   | `NEXT_PUBLIC_USDC_ISSUER` | yes | Issuer (`G…`) of the USDC the contract was deployed with |
   | `NEXT_PUBLIC_STELLAR_NETWORK` | no | `testnet` (default) or `mainnet` |
   | `NEXT_PUBLIC_STELLAR_RPC_URL` | no | Defaults to `https://soroban-testnet.stellar.org` on testnet |
   | `NEXT_PUBLIC_HORIZON_URL` | no | Defaults to the SDF Horizon server for the network |
   | `NEXT_PUBLIC_CONTACT_EMAIL` | no | Shown on Terms and Privacy |

5. **Wallets for testing.** Install a Stellar wallet such as Varial (formerly Freighter) or xBull and switch it to testnet. MetaMask's Stellar support works on mainnet only, so the app offers it only when `NEXT_PUBLIC_STELLAR_NETWORK=mainnet`. Use two accounts, a poster and a freelancer. In the app, each one connects, gets free test XLM, and adds USDC from the wallet panel. The poster then needs test USDC from [Circle's faucet](https://faucet.circle.com) (Stellar testnet).
6. **Run**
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
  api/tasks/[id]/sync/       reads a task from the contract and updates the board
components/
  TaskActions.tsx            every escrow step on the task page
  Wallet.tsx                 wallet connect, setup steps, wallet panel
  Ticket.tsx, Identity.tsx   task tickets, Google sign-in and profile setup
lib/stellar/
  config.ts                  network, contract and USDC settings; amounts, dates, error messages
  chain.ts                   read a task from the contract, check a transaction
  wallet.ts                  browser only: Stellar Wallets Kit, signing, balances, USDC trustline
lib/server/                  server-only code (Supabase admin, sync)
supabase/schema.sql          tables, row-level security, task functions, realtime
```

## Notes for contributors and AI agents

- **Next.js 16 with breaking changes.** Read `AGENTS.md` and the guides in `node_modules/next/dist/docs/` before changing framework code. `cacheComponents` is on: read dates and the URL only in client effects or behind `<Suspense>`.
- **No `src/` folder.** `@/*` maps to the repo root.
- **Never trust the browser with rules.** Money rules live in the contract. Task status is written only by the sync route, from what the contract says. The few browser actions in the database (create a draft, delete a draft, add a delivery link) are `security definer` functions in `supabase/schema.sql` that check `auth.uid()`.
- **Server secrets stay in `lib/server/`.** Those files start with `import "server-only"`.
- **Styling:** Tailwind utility classes, `lucide-react` icons, mobile first. Design tokens live in `app/globals.css`.
- **Before pushing:** `cargo test`, `yarn lint` and `yarn build`.

## Known limits

- Not deployed to testnet yet, so there are no contract ID or transaction hashes to check.
- A wallet is linked to a profile without a signed proof of ownership. Someone could link another person's address first, so the board would show the wrong name for that freelancer. The money is not at risk: the contract only ever pays the address that accepted the task.
- No dispute or "request changes" step. Once work is delivered, the poster approves it or the freelancer can claim after the review period.
- One Google account per person is enforced; one human per account isn't.

## Team and license

Built by **Ifeoluwa Sanni** and **Oluwakemi Atoyebi**.

All rights reserved. The source is shared for review; it isn't licensed for reuse. Open-source dependencies keep their own licenses.
