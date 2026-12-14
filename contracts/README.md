# Taskwell escrow contract

A Soroban smart contract that holds the price of a Taskwell job in USDC until the work is done.
The poster locks the full price when they post a task. The contract releases it to the
freelancer or returns it to the poster by fixed rules. Taskwell never holds the money and takes no fee.

## How a task moves

```
create_task ──► Open ──accept_task──► InProgress ──deliver──► Delivered
                 │  ▲                    │   │                    │   │
     cancel_task │  └────release_task────┘   │ approve            │   │ approve, or claim_payment
                 ▼                           │ (pay early)        │   │ after the review period
             Cancelled              reclaim  ▼                    ▼   ▼
                                (after deadline)               Paid
                                     Refunded
```

| Function | Who signs | When | Money |
| --- | --- | --- | --- |
| `create_task(poster, reference, amount, deadline, review_period)` | poster | deadline in the future, review period 1 s to 30 days; `reference` is the app's 16-byte task id | price moves from poster to contract |
| `accept_task(id, freelancer)` | freelancer | task is `Open`, before the deadline, not the poster | none |
| `release_task(id)` | freelancer | `InProgress` (gives the task back) | none |
| `deliver(id)` | freelancer | `InProgress`, by the deadline; starts the review clock | none |
| `approve(id)` | poster | `InProgress` or `Delivered` | price goes to the freelancer |
| `claim_payment(id)` | freelancer | `Delivered`, and the review period has passed with no answer | price goes to the freelancer |
| `cancel_task(id)` | poster | `Open` (nobody took it) | price goes back to the poster |
| `reclaim(id)` | poster | `InProgress` after the deadline (freelancer never delivered) | price goes back to the poster |
| `get_task(id)`, `task_count()`, `token()` | anyone | read only | none |

The contract is deployed with one token (the USDC asset contract), so posters can't pay
in anything else. State is written before any transfer, and each task can only reach
`Paid`, `Cancelled` or `Refunded` once.

Events (`task created`, `accepted`, `released`, `delivered`, `paid`, `refunded`, with the task id as a topic)
let the app keep its Supabase `tasks` table in sync.

## Run the tests

```bash
cargo test   # from the repo root
```

19 tests cover the happy path, early payment, claiming after a silent review, cancel and reclaim,
deadlines, the poster taking their own task, double payment and signature checks.

## Build and deploy to testnet

Requires the [Stellar CLI](https://developers.stellar.org/docs/tools/cli) and the `wasm32v1-none` Rust target.

```bash
rustup target add wasm32v1-none
stellar contract build

# A funded testnet account to deploy from
stellar keys generate taskwell-deployer --network testnet --fund

# The USDC asset contract on testnet. Use Circle's testnet USDC issuer from Circle's docs,
# or your own test asset while developing.
USDC=$(stellar contract id asset --asset USDC:<ISSUER_ADDRESS> --network testnet)

stellar contract deploy \
  --wasm target/wasm32v1-none/release/taskwell_escrow.wasm \
  --source taskwell-deployer \
  --network testnet \
  -- --token "$USDC"
```

Write the contract ID and a few transaction hashes (create, accept, deliver, approve) into the
main README so judges can check them.

## Known limits

- **No disputes.** Once the work is delivered, the poster either approves it or the freelancer can claim
  after the review period. There is no arbiter and no "request changes" step yet.
- **One token per deployment.** Prices are in USDC only.
- **Timestamps come from the ledger close time**, so deadlines are accurate to a few seconds.
