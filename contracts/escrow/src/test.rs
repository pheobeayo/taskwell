#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token::{StellarAssetClient, TokenClient},
    Address, BytesN, Env,
};

const PRICE: i128 = 25_0000000; // 25 USDC (7 decimals)
const DAY: u64 = 24 * 60 * 60;
const START: u64 = 1_800_000_000;

struct Setup<'a> {
    env: Env,
    escrow: TaskwellEscrowClient<'a>,
    usdc: TokenClient<'a>,
    poster: Address,
    freelancer: Address,
}

fn setup<'a>() -> Setup<'a> {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(START);

    let issuer = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(issuer);
    let usdc = TokenClient::new(&env, &sac.address());
    let usdc_admin = StellarAssetClient::new(&env, &sac.address());

    let poster = Address::generate(&env);
    let freelancer = Address::generate(&env);
    usdc_admin.mint(&poster, &(PRICE * 4));

    let escrow_id = env.register(TaskwellEscrow, (sac.address(),));
    let escrow = TaskwellEscrowClient::new(&env, &escrow_id);

    Setup {
        env,
        escrow,
        usdc,
        poster,
        freelancer,
    }
}

fn post(s: &Setup) -> u64 {
    s.escrow.create_task(
        &s.poster,
        &reference(&s.env),
        &PRICE,
        &(START + 7 * DAY),
        &(3 * DAY),
    )
}

fn reference(env: &Env) -> BytesN<16> {
    BytesN::from_array(env, &[7u8; 16])
}

fn advance(env: &Env, secs: u64) {
    let t = env.ledger().timestamp();
    env.ledger().set_timestamp(t + secs);
}

#[test]
fn create_locks_full_price() {
    let s = setup();
    let id = post(&s);
    assert_eq!(id, 0);
    assert_eq!(s.escrow.task_count(), 1);
    assert_eq!(s.usdc.balance(&s.escrow.address), PRICE);
    assert_eq!(s.usdc.balance(&s.poster), PRICE * 3);
    let task = s.escrow.get_task(&id);
    assert_eq!(task.status, Status::Open);
    assert_eq!(task.freelancer, None);
    assert_eq!(task.reference, reference(&s.env));
}

#[test]
fn happy_path_poster_approves() {
    let s = setup();
    let id = post(&s);
    s.escrow.accept_task(&id, &s.freelancer);
    advance(&s.env, DAY);
    s.escrow.deliver(&id);
    s.escrow.approve(&id);

    assert_eq!(s.escrow.get_task(&id).status, Status::Paid);
    assert_eq!(s.usdc.balance(&s.freelancer), PRICE);
    assert_eq!(s.usdc.balance(&s.escrow.address), 0);
}

#[test]
fn poster_can_pay_before_delivery() {
    let s = setup();
    let id = post(&s);
    s.escrow.accept_task(&id, &s.freelancer);
    s.escrow.approve(&id);
    assert_eq!(s.usdc.balance(&s.freelancer), PRICE);
}

#[test]
fn freelancer_claims_after_silent_review() {
    let s = setup();
    let id = post(&s);
    s.escrow.accept_task(&id, &s.freelancer);
    s.escrow.deliver(&id);
    advance(&s.env, 3 * DAY);
    s.escrow.claim_payment(&id);
    assert_eq!(s.usdc.balance(&s.freelancer), PRICE);
    assert_eq!(s.escrow.get_task(&id).status, Status::Paid);
}

#[test]
fn claim_too_early_fails() {
    let s = setup();
    let id = post(&s);
    s.escrow.accept_task(&id, &s.freelancer);
    s.escrow.deliver(&id);
    advance(&s.env, 3 * DAY - 1);
    let res = s.escrow.try_claim_payment(&id);
    assert_eq!(res, Err(Ok(Error::ReviewNotOver)));
}

#[test]
fn cancel_open_task_refunds_poster() {
    let s = setup();
    let id = post(&s);
    s.escrow.cancel_task(&id);
    assert_eq!(s.usdc.balance(&s.poster), PRICE * 4);
    assert_eq!(s.escrow.get_task(&id).status, Status::Cancelled);
}

#[test]
fn cannot_cancel_after_someone_accepts() {
    let s = setup();
    let id = post(&s);
    s.escrow.accept_task(&id, &s.freelancer);
    assert_eq!(s.escrow.try_cancel_task(&id), Err(Ok(Error::WrongStatus)));
}

#[test]
fn reclaim_after_missed_deadline() {
    let s = setup();
    let id = post(&s);
    s.escrow.accept_task(&id, &s.freelancer);
    assert_eq!(s.escrow.try_reclaim(&id), Err(Ok(Error::DeadlineNotPassed)));
    advance(&s.env, 7 * DAY + 1);
    s.escrow.reclaim(&id);
    assert_eq!(s.usdc.balance(&s.poster), PRICE * 4);
    assert_eq!(s.escrow.get_task(&id).status, Status::Refunded);
}

#[test]
fn cannot_reclaim_once_delivered() {
    let s = setup();
    let id = post(&s);
    s.escrow.accept_task(&id, &s.freelancer);
    s.escrow.deliver(&id);
    advance(&s.env, 30 * DAY);
    assert_eq!(s.escrow.try_reclaim(&id), Err(Ok(Error::WrongStatus)));
}

#[test]
fn cannot_deliver_after_deadline() {
    let s = setup();
    let id = post(&s);
    s.escrow.accept_task(&id, &s.freelancer);
    advance(&s.env, 7 * DAY + 1);
    assert_eq!(s.escrow.try_deliver(&id), Err(Ok(Error::DeadlinePassed)));
}

#[test]
fn poster_cannot_take_own_task() {
    let s = setup();
    let id = post(&s);
    assert_eq!(
        s.escrow.try_accept_task(&id, &s.poster),
        Err(Ok(Error::PosterCannotAccept))
    );
}

#[test]
fn cannot_accept_after_deadline() {
    let s = setup();
    let id = post(&s);
    advance(&s.env, 7 * DAY);
    assert_eq!(
        s.escrow.try_accept_task(&id, &s.freelancer),
        Err(Ok(Error::DeadlinePassed))
    );
}

#[test]
fn second_freelancer_cannot_take_busy_task() {
    let s = setup();
    let id = post(&s);
    s.escrow.accept_task(&id, &s.freelancer);
    let other = Address::generate(&s.env);
    assert_eq!(
        s.escrow.try_accept_task(&id, &other),
        Err(Ok(Error::WrongStatus))
    );
}

#[test]
fn release_puts_task_back_on_board() {
    let s = setup();
    let id = post(&s);
    s.escrow.accept_task(&id, &s.freelancer);
    s.escrow.release_task(&id);
    let task = s.escrow.get_task(&id);
    assert_eq!(task.status, Status::Open);
    assert_eq!(task.freelancer, None);
    let other = Address::generate(&s.env);
    s.escrow.accept_task(&id, &other);
    assert_eq!(s.escrow.get_task(&id).freelancer, Some(other));
}

#[test]
fn cannot_pay_twice() {
    let s = setup();
    let id = post(&s);
    s.escrow.accept_task(&id, &s.freelancer);
    s.escrow.deliver(&id);
    s.escrow.approve(&id);
    assert_eq!(s.escrow.try_approve(&id), Err(Ok(Error::WrongStatus)));
    advance(&s.env, 3 * DAY);
    assert_eq!(s.escrow.try_claim_payment(&id), Err(Ok(Error::WrongStatus)));
    assert_eq!(s.usdc.balance(&s.freelancer), PRICE);
}

#[test]
fn rejects_bad_inputs() {
    let s = setup();
    let deadline = START + DAY;
    assert_eq!(
        s.escrow
            .try_create_task(&s.poster, &reference(&s.env), &0, &deadline, &DAY),
        Err(Ok(Error::InvalidAmount))
    );
    assert_eq!(
        s.escrow
            .try_create_task(&s.poster, &reference(&s.env), &PRICE, &START, &DAY),
        Err(Ok(Error::InvalidDeadline))
    );
    assert_eq!(
        s.escrow
            .try_create_task(&s.poster, &reference(&s.env), &PRICE, &deadline, &0),
        Err(Ok(Error::InvalidReviewPeriod))
    );
    assert_eq!(
        s.escrow.try_create_task(
            &s.poster,
            &reference(&s.env),
            &PRICE,
            &deadline,
            &(MAX_REVIEW_PERIOD + 1)
        ),
        Err(Ok(Error::InvalidReviewPeriod))
    );
    assert_eq!(s.escrow.try_get_task(&99), Err(Ok(Error::TaskNotFound)));
}

#[test]
fn approve_requires_poster_signature() {
    let s = setup();
    let id = post(&s);
    s.escrow.accept_task(&id, &s.freelancer);
    s.escrow.deliver(&id);
    s.escrow.approve(&id);
    // The last authorised call must be the poster approving this task.
    let auths = s.env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, s.poster);
}

#[test]
fn deliver_requires_freelancer_signature() {
    let s = setup();
    let id = post(&s);
    s.escrow.accept_task(&id, &s.freelancer);
    s.escrow.deliver(&id);
    let auths = s.env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, s.freelancer);
}

#[test]
fn stranger_cannot_approve_without_auth() {
    // No mocked auths: the poster has not signed, so approve must fail.
    let s = setup();
    let id = post(&s);
    s.escrow.accept_task(&id, &s.freelancer);
    s.env.set_auths(&[]);
    assert!(s.escrow.try_approve(&id).is_err());
    assert_eq!(s.usdc.balance(&s.freelancer), 0);
}

