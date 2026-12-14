#![no_std]
//! Taskwell escrow.
//!
//! A poster locks the full price of a task in the contract's stablecoin
//! (USDC on Stellar). The money only leaves the contract in one of these ways:
//!
//! - the poster approves the work, and the freelancer is paid;
//! - the freelancer delivered and the poster stayed silent for the whole
//!   review period, so the freelancer claims the payment;
//! - nobody took the task, and the poster cancels it and gets a refund;
//! - the freelancer took the task but did not deliver by the deadline, and the
//!   poster reclaims the money.
//!
//! Taskwell itself never holds keys to the escrow and takes no fee.

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, Address, BytesN, Env,
};

/// Longest review period a poster may choose (30 days).
pub const MAX_REVIEW_PERIOD: u64 = 30 * 24 * 60 * 60;

// Storage lifetime, in ledgers (about 5 seconds each).
const DAY_IN_LEDGERS: u32 = 17_280;
const TASK_TTL_THRESHOLD: u32 = 30 * DAY_IN_LEDGERS;
const TASK_TTL_EXTEND_TO: u32 = 90 * DAY_IN_LEDGERS;
const INSTANCE_TTL_THRESHOLD: u32 = 30 * DAY_IN_LEDGERS;
const INSTANCE_TTL_EXTEND_TO: u32 = 90 * DAY_IN_LEDGERS;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    TaskNotFound = 1,
    InvalidAmount = 2,
    InvalidDeadline = 3,
    InvalidReviewPeriod = 4,
    WrongStatus = 5,
    PosterCannotAccept = 6,
    NotFreelancer = 7,
    DeadlinePassed = 8,
    DeadlineNotPassed = 9,
    ReviewNotOver = 10,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum Status {
    /// Funded and waiting for a freelancer.
    Open,
    /// A freelancer has taken it.
    InProgress,
    /// The freelancer says the work is done; the review clock is running.
    Delivered,
    /// The freelancer has been paid.
    Paid,
    /// The poster cancelled it before anyone took it.
    Cancelled,
    /// The freelancer missed the deadline and the poster took the money back.
    Refunded,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Task {
    pub id: u64,
    /// The app's own id for this task (a UUID), so the app can prove a funded
    /// task on chain belongs to its listing.
    pub reference: BytesN<16>,
    pub poster: Address,
    pub freelancer: Option<Address>,
    /// Price in the token's smallest unit (USDC has 7 decimals on Stellar).
    pub amount: i128,
    /// Unix time (seconds) by which the work must be delivered.
    pub deadline: u64,
    /// Seconds the poster has to review a delivery before the freelancer can claim.
    pub review_period: u64,
    /// Unix time of delivery, or 0 if not delivered yet.
    pub delivered_at: u64,
    pub status: Status,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Token,
    NextId,
    Task(u64),
}

// ---------- Events ----------

#[contractevent(topics = ["task", "created"])]
pub struct TaskCreated {
    #[topic]
    pub id: u64,
    pub poster: Address,
    pub amount: i128,
    pub deadline: u64,
}

#[contractevent(topics = ["task", "accepted"])]
pub struct TaskAccepted {
    #[topic]
    pub id: u64,
    pub freelancer: Address,
}

#[contractevent(topics = ["task", "released"])]
pub struct TaskReleased {
    #[topic]
    pub id: u64,
    pub freelancer: Address,
}

#[contractevent(topics = ["task", "delivered"])]
pub struct TaskDelivered {
    #[topic]
    pub id: u64,
    pub freelancer: Address,
    pub delivered_at: u64,
}

#[contractevent(topics = ["task", "paid"])]
pub struct TaskPaid {
    #[topic]
    pub id: u64,
    pub freelancer: Address,
    pub amount: i128,
    /// true when the freelancer claimed after the review period ran out.
    pub claimed: bool,
}

#[contractevent(topics = ["task", "refunded"])]
pub struct TaskRefunded {
    #[topic]
    pub id: u64,
    pub poster: Address,
    pub amount: i128,
    /// true when nobody had taken the task; false when the deadline was missed.
    pub cancelled: bool,
}

// ---------- Contract ----------

#[contract]
pub struct TaskwellEscrow;

#[contractimpl]
impl TaskwellEscrow {
    /// Deploy with the stablecoin every task is priced in (the USDC asset contract).
    pub fn __constructor(env: Env, token: Address) {
        env.storage().instance().set(&DataKey::Token, &token);
        env.storage().instance().set(&DataKey::NextId, &0u64);
    }

    /// The stablecoin this escrow uses.
    pub fn token(env: Env) -> Address {
        bump_instance(&env);
        read_token(&env)
    }

    /// Number of tasks created so far. Task ids run from 0 to count - 1.
    pub fn task_count(env: Env) -> u64 {
        bump_instance(&env);
        env.storage().instance().get(&DataKey::NextId).unwrap_or(0)
    }

    pub fn get_task(env: Env, id: u64) -> Result<Task, Error> {
        load(&env, id)
    }

    /// Post a task and lock its full price in escrow. `reference` is the app's
    /// id for the listing. Returns the on-chain task id.
    pub fn create_task(
        env: Env,
        poster: Address,
        reference: BytesN<16>,
        amount: i128,
        deadline: u64,
        review_period: u64,
    ) -> Result<u64, Error> {
        poster.require_auth();
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        if deadline <= now(&env) {
            return Err(Error::InvalidDeadline);
        }
        if review_period == 0 || review_period > MAX_REVIEW_PERIOD {
            return Err(Error::InvalidReviewPeriod);
        }

        bump_instance(&env);
        let id: u64 = env.storage().instance().get(&DataKey::NextId).unwrap_or(0);
        env.storage().instance().set(&DataKey::NextId, &(id + 1));

        // Write state before moving money.
        let task = Task {
            id,
            reference,
            poster: poster.clone(),
            freelancer: None,
            amount,
            deadline,
            review_period,
            delivered_at: 0,
            status: Status::Open,
        };
        save(&env, &task);

        token_client(&env).transfer(&poster, env.current_contract_address(), &amount);

        TaskCreated {
            id,
            poster,
            amount,
            deadline,
        }
        .publish(&env);
        Ok(id)
    }

    /// Take an open task. Anyone except the poster may accept it.
    pub fn accept_task(env: Env, id: u64, freelancer: Address) -> Result<(), Error> {
        freelancer.require_auth();
        let mut task = load(&env, id)?;
        expect_status(&task, Status::Open)?;
        if freelancer == task.poster {
            return Err(Error::PosterCannotAccept);
        }
        if now(&env) >= task.deadline {
            return Err(Error::DeadlinePassed);
        }
        task.freelancer = Some(freelancer.clone());
        task.status = Status::InProgress;
        save(&env, &task);
        TaskAccepted { id, freelancer }.publish(&env);
        Ok(())
    }

    /// The freelancer gives the task back, so someone else can take it.
    pub fn release_task(env: Env, id: u64) -> Result<(), Error> {
        let mut task = load(&env, id)?;
        expect_status(&task, Status::InProgress)?;
        let freelancer = freelancer_of(&task)?;
        freelancer.require_auth();
        task.freelancer = None;
        task.status = Status::Open;
        save(&env, &task);
        TaskReleased { id, freelancer }.publish(&env);
        Ok(())
    }

    /// The freelancer marks the work as delivered. This starts the review clock.
    pub fn deliver(env: Env, id: u64) -> Result<(), Error> {
        let mut task = load(&env, id)?;
        expect_status(&task, Status::InProgress)?;
        let freelancer = freelancer_of(&task)?;
        freelancer.require_auth();
        let t = now(&env);
        if t > task.deadline {
            return Err(Error::DeadlinePassed);
        }
        task.delivered_at = t;
        task.status = Status::Delivered;
        save(&env, &task);
        TaskDelivered {
            id,
            freelancer,
            delivered_at: t,
        }
        .publish(&env);
        Ok(())
    }

    /// The poster approves the work and the freelancer is paid. The poster may
    /// also pay early, before the freelancer marks it delivered.
    pub fn approve(env: Env, id: u64) -> Result<(), Error> {
        let mut task = load(&env, id)?;
        if task.status != Status::Delivered && task.status != Status::InProgress {
            return Err(Error::WrongStatus);
        }
        task.poster.require_auth();
        let freelancer = freelancer_of(&task)?;
        task.status = Status::Paid;
        save(&env, &task);
        token_client(&env).transfer(&env.current_contract_address(), &freelancer, &task.amount);
        TaskPaid {
            id,
            freelancer,
            amount: task.amount,
            claimed: false,
        }
        .publish(&env);
        Ok(())
    }

    /// The freelancer collects payment when the poster has not responded
    /// within the review period after delivery.
    pub fn claim_payment(env: Env, id: u64) -> Result<(), Error> {
        let mut task = load(&env, id)?;
        expect_status(&task, Status::Delivered)?;
        let freelancer = freelancer_of(&task)?;
        freelancer.require_auth();
        let review_ends = task.delivered_at.saturating_add(task.review_period);
        if now(&env) < review_ends {
            return Err(Error::ReviewNotOver);
        }
        task.status = Status::Paid;
        save(&env, &task);
        token_client(&env).transfer(&env.current_contract_address(), &freelancer, &task.amount);
        TaskPaid {
            id,
            freelancer,
            amount: task.amount,
            claimed: true,
        }
        .publish(&env);
        Ok(())
    }

    /// The poster cancels a task nobody has taken and gets the money back.
    pub fn cancel_task(env: Env, id: u64) -> Result<(), Error> {
        let mut task = load(&env, id)?;
        expect_status(&task, Status::Open)?;
        task.poster.require_auth();
        task.status = Status::Cancelled;
        save(&env, &task);
        token_client(&env).transfer(&env.current_contract_address(), &task.poster, &task.amount);
        TaskRefunded {
            id,
            poster: task.poster.clone(),
            amount: task.amount,
            cancelled: true,
        }
        .publish(&env);
        Ok(())
    }

    /// The poster takes the money back when the freelancer missed the deadline.
    pub fn reclaim(env: Env, id: u64) -> Result<(), Error> {
        let mut task = load(&env, id)?;
        expect_status(&task, Status::InProgress)?;
        task.poster.require_auth();
        if now(&env) <= task.deadline {
            return Err(Error::DeadlineNotPassed);
        }
        task.status = Status::Refunded;
        save(&env, &task);
        token_client(&env).transfer(&env.current_contract_address(), &task.poster, &task.amount);
        TaskRefunded {
            id,
            poster: task.poster.clone(),
            amount: task.amount,
            cancelled: false,
        }
        .publish(&env);
        Ok(())
    }
}

// ---------- Helpers ----------

fn now(env: &Env) -> u64 {
    env.ledger().timestamp()
}

fn read_token(env: &Env) -> Address {
    env.storage().instance().get(&DataKey::Token).unwrap()
}

fn token_client(env: &Env) -> token::Client<'_> {
    token::Client::new(env, &read_token(env))
}

fn bump_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(INSTANCE_TTL_THRESHOLD, INSTANCE_TTL_EXTEND_TO);
}

fn load(env: &Env, id: u64) -> Result<Task, Error> {
    let key = DataKey::Task(id);
    let task: Task = env
        .storage()
        .persistent()
        .get(&key)
        .ok_or(Error::TaskNotFound)?;
    env.storage()
        .persistent()
        .extend_ttl(&key, TASK_TTL_THRESHOLD, TASK_TTL_EXTEND_TO);
    Ok(task)
}

fn save(env: &Env, task: &Task) {
    let key = DataKey::Task(task.id);
    env.storage().persistent().set(&key, task);
    env.storage()
        .persistent()
        .extend_ttl(&key, TASK_TTL_THRESHOLD, TASK_TTL_EXTEND_TO);
    bump_instance(env);
}

fn expect_status(task: &Task, status: Status) -> Result<(), Error> {
    if task.status != status {
        return Err(Error::WrongStatus);
    }
    Ok(())
}

fn freelancer_of(task: &Task) -> Result<Address, Error> {
    task.freelancer.clone().ok_or(Error::NotFreelancer)
}

#[cfg(test)]
mod test;
