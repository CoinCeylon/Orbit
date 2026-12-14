//// Tests for Orbit Original (validators/circle.ak and lib/orbit/rules.ak).
////
//// Rule tests check the money rules on plain data. Validator tests build a
//// fake transaction and ask the real validator "would you accept this?".
//// Tests marked `fail` are cheating or mistaken transactions: they pass only
//// if the validator REJECTS them.
////
//// Fixture: 4 members a, b, c, d in payout order (a gets round 0, d round 3),
//// organiser o, contribution 5 tADA, deposit 5 tADA, pool 10 tADA, anchor 5 tADA.
//// Round 0 opened at 2_000_000 ms, 3-minute window, 30 s grace.

use aiken/collection/list
use aiken/interval
use cardano/address
use cardano/assets
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction,
}
use circle
use orbit/rules
use orbit/types.{
  BurnCircle, CircleDatum, Close, Contribute, CreateCircle, Join, Member, Settle,
  anchor, circle_token_name,
}

// ## Fixtures

const a = #"0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a"

const b = #"0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b"

const c = #"0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c"

const d = #"0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d"

const o = #"0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e"

const thief = #"0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f"

const policy = #"5c5c5c5c5c5c5c5c5c5c5c5c5c5c5c5c5c5c5c5c5c5c5c5c5c5c5c5c"

const other_script = #"6d6d6d6d6d6d6d6d6d6d6d6d6d6d6d6d6d6d6d6d6d6d6d6d6d6d6d6d"

const ada = 1_000_000

const contribution = 5_000_000

const seed = OutputReference { transaction_id: #"5eed", output_index: 0 }

const state_ref = OutputReference { transaction_id: #"57a7e0", output_index: 0 }

const join_deadline = 1_000_000

const opened = 2_000_000

const window = 180_000

const grace = 30_000

const due = 2_180_000

fn joined(pkh: ByteArray) -> Member {
  Member { ..rules.fresh_member(pkh), joined: True, deposit: contribution }
}

fn with_paid(m: Member, flag: Int) -> Member {
  Member { ..m, paid: flag }
}

fn state(members: List<Member>, round: Int, pool: Int) -> CircleDatum {
  CircleDatum {
    organiser: o,
    members,
    contribution,
    pool,
    join_deadline,
    opened_ms: opened,
    window_ms: window,
    grace_ms: grace,
    round,
    shortfall: 0,
  }
}

/// Full circle, round 0, nobody paid yet, pool 10 tADA.
fn full() -> CircleDatum {
  state([joined(a), joined(b), joined(c), joined(d)], 0, 10 * ada)
}

/// Full circle in `round`, everyone except the listed slots has paid on time.
fn round_with_missing(round: Int, missing: List<Int>, pool: Int) -> CircleDatum {
  state(
    list.indexed_map(
      [joined(a), joined(b), joined(c), joined(d)],
      fn(i, m) {
        if list.has(missing, i) {
          m
        } else {
          with_paid(m, 1)
        }
      },
    ),
    round,
    pool,
  )
}

/// A brand-new circle: nobody joined, organiser seeded 10 tADA.
fn created() -> CircleDatum {
  CircleDatum {
    ..state(
      [
        rules.fresh_member(a),
        rules.fresh_member(b),
        rules.fresh_member(c),
        rules.fresh_member(d),
      ],
      0,
      10 * ada,
    ),
    opened_ms: 0,
  }
}

fn token_value(lovelace: Int) -> assets.Assets {
  assets.from_lovelace(lovelace) |> assets.add(policy, circle_token_name, 1)
}

fn state_out(s: CircleDatum) -> Output {
  Output {
    address: address.from_script(policy),
    value: token_value(rules.holdings(s)),
    datum: InlineDatum(s),
    reference_script: None,
  }
}

fn wallet(pkh: ByteArray, lovelace: Int) -> Output {
  Output {
    address: address.from_verification_key(pkh),
    value: assets.from_lovelace(lovelace),
    datum: NoDatum,
    reference_script: None,
  }
}

fn spend_tx(
  s: CircleDatum,
  outputs: List<Output>,
  signers: List<ByteArray>,
  range,
) -> Transaction {
  Transaction {
    ..transaction.placeholder,
    inputs: [Input { output_reference: state_ref, output: state_out(s) }],
    outputs,
    extra_signatories: signers,
    validity_range: range,
  }
}

fn spend(s: CircleDatum, action, tx: Transaction) -> Bool {
  circle.circle.spend(seed, Some(s), action, state_ref, tx)
}

fn mint(action, tx: Transaction) -> Bool {
  circle.circle.mint(seed, action, policy, tx)
}

const join_range = interval.between(500_000, 700_000)

const on_time = interval.between(opened + 1_000, opened + 60_000)

const late = interval.between(due + 1_000, due + 60_000)

const straddling = interval.between(due - 10_000, due + 10_000)

const before_grace_end = interval.between(due + 1_000, due + 20_000)

const settle_upper = due + grace + 60_000

const after_grace = interval.between(due + grace, settle_upper)

/// A correct settlement transaction for `s`, computed from the rules.
fn settle_tx(s: CircleDatum, range, upper: Int) -> Transaction {
  let (next, payout) = rules.settle_round(s, upper)
  expect Some(recipient) = list.at(s.members, s.round)
  spend_tx(s, [wallet(recipient.pkh, payout), state_out(next)], [], range)
}

fn member_at(s: CircleDatum, i: Int) -> Member {
  expect Some(m) = list.at(s.members, i)
  m
}

// ## Rules: money held

test holdings_count_anchor_pool_deposits_and_payments() {
  // anchor 5 + pool 10 + 4 deposits of 5 + 3 payments of 5 = 50 tADA
  rules.holdings(round_with_missing(0, [3], 10 * ada)) == 50 * ada
}

// ## Rules: creating a circle

test new_circle_is_valid() {
  rules.is_valid_new_circle(created())
}

test new_circle_rejects_a_duplicate_member() {
  let s = created()
  !rules.is_valid_new_circle(
    CircleDatum {
      ..s,
      members: [
        rules.fresh_member(a),
        rules.fresh_member(a),
        rules.fresh_member(c),
      ],
    },
  )
}

test new_circle_rejects_organiser_as_member() {
  !rules.is_valid_new_circle(CircleDatum { ..created(), organiser: a })
}

test new_circle_rejects_a_member_created_in_debt() {
  let s = created()
  !rules.is_valid_new_circle(
    CircleDatum {
      ..s,
      members: [
        Member { ..rules.fresh_member(a), debt: 1 },
        rules.fresh_member(b),
      ],
    },
  )
}

test new_circle_rejects_a_single_member() {
  !rules.is_valid_new_circle(
    CircleDatum { ..created(), members: [rules.fresh_member(a)] },
  )
}

// ## Rules: join

test last_join_opens_round_zero() {
  let s = CircleDatum {
    ..created(),
    members: [joined(a), joined(b), joined(c), rules.fresh_member(d)],
  }
  let next = rules.after_join(s, d, 777)
  rules.all_joined(next) && next.opened_ms == 777 && member_at(next, 3).deposit == contribution
}

test earlier_join_does_not_open_the_round() {
  rules.after_join(created(), a, 777).opened_ms == 0
}

// ## Rules: settlement (the default rules)

test everyone_paid_recipient_gets_pot_minus_one_percent() {
  let (next, payout) = rules.settle_round(
    round_with_missing(0, [], 10 * ada),
    9,
  )
  // pot 20, fee 0.2 to the pool
  payout == 19_800_000 && next.pool == 10_200_000 && next.round == 1 && next.opened_ms == 9
}

test miss_before_turn_records_a_debt_and_pot_stays_full() {
  // b (slot 1, turn still ahead) never pays in round 0.
  let (next, payout) = rules.settle_round(
    round_with_missing(0, [1], 10 * ada),
    9,
  )
  let mb = member_at(next, 1)
  and {
    payout == 19_800_000,
    mb.deposit == 0,
    mb.debt == contribution,
    mb.missed == 1,
    !mb.defaulted,
    next.shortfall == 0,
  }
}

test debt_is_deducted_at_the_debtors_own_turn() {
  // Round 1, b receives; b owes 5 from round 0, deposit used up; all paid.
  let s = round_with_missing(1, [], 10 * ada)
  let s = CircleDatum {
    ..s,
    members: list.indexed_map(
      s.members,
      fn(i, m) {
        if i == 1 {
          Member { ..m, deposit: 0, debt: contribution, missed: 1 }
        } else {
          m
        }
      },
    ),
  }
  let (next, payout) = rules.settle_round(s, 9)
  let mb = member_at(next, 1)
  // 20 - 0.2 fee - 5 debt = 14.8; the 5 refills b's deposit.
  payout == 14_800_000 && mb.debt == 0 && mb.deposit == contribution && !mb.defaulted && next.pool == 10_200_000
}

test miss_after_turn_deposit_covers_and_marks_defaulted() {
  // Round 1: a (slot 0) already received in round 0 and never pays.
  let (next, payout) = rules.settle_round(
    round_with_missing(1, [0], 10 * ada),
    9,
  )
  let ma = member_at(next, 0)
  payout == 19_800_000 && ma.deposit == 0 && ma.defaulted && ma.debt == 0 && next.pool == 10_200_000
}

test miss_after_turn_pool_covers_when_deposit_is_gone() {
  let s = round_with_missing(2, [0], 10 * ada)
  let s = CircleDatum {
    ..s,
    members: list.indexed_map(
      s.members,
      fn(i, m) {
        if i == 0 {
          Member { ..m, deposit: 0, defaulted: True, missed: 1 }
        } else {
          m
        }
      },
    ),
  }
  let (next, payout) = rules.settle_round(s, 9)
  // Pool 10 - 5 cover + 0.2 fee = 5.2
  payout == 19_800_000 && next.pool == 5_200_000 && member_at(next, 0).defaulted && next.shortfall == 0
}

test deposit_and_pool_exhausted_reduced_pot_but_still_settles() {
  let s = round_with_missing(2, [0], 0)
  let s = CircleDatum {
    ..s,
    members: list.indexed_map(
      s.members,
      fn(i, m) {
        if i == 0 {
          Member { ..m, deposit: 0, defaulted: True }
        } else {
          m
        }
      },
    ),
  }
  let (next, payout) = rules.settle_round(s, 9)
  // pot 15, fee 0.15, payout 14.85, 5 recorded as shortfall
  payout == 14_850_000 && next.shortfall == contribution && next.pool == 150_000 && next.round == 3
}

test recipient_missing_own_round_pays_from_own_pot() {
  // Round 1: b is the recipient and does not pay.
  let (next, payout) = rules.settle_round(
    round_with_missing(1, [1], 10 * ada),
    9,
  )
  let mb = member_at(next, 1)
  // Deposit covers 5 (debt 5), then the debt is taken from b's own payout.
  payout == 14_800_000 && mb.debt == 0 && mb.deposit == contribution && !mb.defaulted
}

test nobody_pays_the_round_still_settles() {
  let (next, payout) = rules.settle_round(
    round_with_missing(0, [0, 1, 2, 3], 10 * ada),
    9,
  )
  // All 4 deposits cover; a's own debt (5) comes off a's payout and refills a's deposit.
  and {
    payout == 14_800_000,
    member_at(next, 0).deposit == contribution,
    member_at(next, 0).debt == 0,
    member_at(next, 3).debt == contribution,
    next.round == 1,
  }
}

test debt_bigger_than_payout_marks_defaulted() {
  let s = round_with_missing(1, [], 10 * ada)
  let s = CircleDatum {
    ..s,
    members: list.indexed_map(
      s.members,
      fn(i, m) {
        if i == 1 {
          Member { ..m, deposit: 0, debt: 30 * ada }
        } else {
          m
        }
      },
    ),
  }
  let (next, payout) = rules.settle_round(s, 9)
  let mb = member_at(next, 1)
  payout == 0 && mb.debt == 10_200_000 && mb.defaulted && mb.deposit == contribution
}

test late_payment_is_counted() {
  member_at(rules.after_contribute(full(), c, 2), 2).late == 1
}

test settlement_never_changes_total_money_held() {
  // Whatever happens, the money before = money after + payout.
  let s = round_with_missing(1, [0, 2], 3 * ada)
  let (next, payout) = rules.settle_round(s, 9)
  rules.holdings(s) == rules.holdings(next) + payout
}

test full_story_four_rounds_and_everything_returned() {
  // Round 0: all pay. Round 1: c (turn ahead) never pays. Round 2: a (turn
  // passed) never pays; c's turn: debt deducted. Round 3: all pay.
  let s0 = round_with_missing(0, [], 10 * ada)
  let (s1, p0) = rules.settle_round(s0, 1)
  let pay = fn(s: CircleDatum, missing: List<Int>) {
    CircleDatum {
      ..s,
      members: list.indexed_map(
        s.members,
        fn(i, m) {
          if list.has(missing, i) {
            m
          } else {
            with_paid(m, 1)
          }
        },
      ),
    }
  }
  let (s2, p1) = rules.settle_round(pay(s1, [2]), 2)
  let (s3, p2) = rules.settle_round(pay(s2, [0]), 3)
  let (s4, p3) = rules.settle_round(pay(s3, []), 4)
  let mc = member_at(s4, 2)
  let ma = member_at(s4, 0)
  and {
    rules.is_finished(s4),
    p0 == 19_800_000,
    p1 == 19_800_000,
    // c's turn: 20 - 0.2 - 5 debt
    p2 == 14_800_000,
    p3 == 19_800_000,
    mc.debt == 0,
    mc.deposit == contribution,
    !mc.defaulted,
    ma.defaulted,
    ma.deposit == 0,
    // Everything that is left is exactly deposits + pool + anchor: all returnable at close.
    rules.holdings(s4) == anchor + s4.pool + 15 * ada,
  }
}

// ## Validator: create (mint the circle token)

fn create_tx(
  s: CircleDatum,
  spend_seed: Bool,
  signers,
  mint_qty: Int,
  lovelace: Int,
) -> Transaction {
  let seed_input = if spend_seed {
    seed
  } else {
    OutputReference { transaction_id: #"99", output_index: 0 }
  }
  Transaction {
    ..transaction.placeholder,
    inputs: [
      Input { output_reference: seed_input, output: wallet(o, 100 * ada) },
    ],
    outputs: [
      Output {
        address: address.from_script(policy),
        value: assets.from_lovelace(lovelace)
          |> assets.add(policy, circle_token_name, mint_qty),
        datum: InlineDatum(s),
        reference_script: None,
      },
    ],
    mint: assets.from_asset(policy, circle_token_name, mint_qty),
    extra_signatories: signers,
    validity_range: join_range,
  }
}

test create_ok() {
  mint(
    CreateCircle,
    create_tx(created(), True, [o], 1, rules.holdings(created())),
  )
}

test create_fails_without_the_seed() fail {
  mint(
    CreateCircle,
    create_tx(created(), False, [o], 1, rules.holdings(created())),
  )
}

test create_fails_without_organiser_signature_on_payout_order() fail {
  mint(
    CreateCircle,
    create_tx(created(), True, [a], 1, rules.holdings(created())),
  )
}

test create_fails_minting_two_tokens() fail {
  mint(
    CreateCircle,
    create_tx(created(), True, [o], 2, rules.holdings(created())),
  )
}

test create_fails_if_pool_not_locked() fail {
  mint(CreateCircle, create_tx(created(), True, [o], 1, anchor))
}

test create_fails_with_a_member_already_paid() fail {
  let s = created()
  let dirty = CircleDatum {
    ..s,
    members: [
      Member { ..rules.fresh_member(a), paid: 1 },
      rules.fresh_member(b),
    ],
  }
  mint(CreateCircle, create_tx(dirty, True, [o], 1, rules.holdings(dirty)))
}

test burn_fails_without_spending_the_circle() fail {
  mint(
    BurnCircle,
    Transaction {
      ..transaction.placeholder,
      mint: assets.from_asset(policy, circle_token_name, -1),
    },
  )
}

// ## Validator: join

test join_ok() {
  let s = created()
  spend(
    s,
    Join { member: a },
    spend_tx(s, [state_out(rules.after_join(s, a, 700_000))], [a], join_range),
  )
}

test last_join_opens_the_round_ok() {
  let s = CircleDatum {
    ..created(),
    members: [joined(a), joined(b), joined(c), rules.fresh_member(d)],
  }
  spend(
    s,
    Join { member: d },
    spend_tx(s, [state_out(rules.after_join(s, d, 700_000))], [d], join_range),
  )
}

test join_fails_without_member_signature() fail {
  let s = created()
  spend(
    s,
    Join { member: a },
    spend_tx(s, [state_out(rules.after_join(s, a, 700_000))], [b], join_range),
  )
}

test join_fails_after_the_join_deadline() fail {
  let s = created()
  let r = interval.between(join_deadline, join_deadline + 1_000)
  spend(
    s,
    Join { member: a },
    spend_tx(
      s,
      [state_out(rules.after_join(s, a, join_deadline + 1_000))],
      [a],
      r,
    ),
  )
}

test join_fails_if_deposit_not_locked() fail {
  let s = created()
  let next = rules.after_join(s, a, 700_000)
  let cheap = Output {
    ..state_out(next),
    value: token_value(rules.holdings(s)),
  }
  spend(s, Join { member: a }, spend_tx(s, [cheap], [a], join_range))
}

test join_fails_twice() fail {
  let s = rules.after_join(created(), a, 700_000)
  spend(
    s,
    Join { member: a },
    spend_tx(s, [state_out(rules.after_join(s, a, 700_000))], [a], join_range),
  )
}

test join_fails_for_a_stranger() fail {
  let s = created()
  spend(
    s,
    Join { member: thief },
    spend_tx(
      s,
      [state_out(rules.after_join(s, thief, 700_000))],
      [thief],
      join_range,
    ),
  )
}

// ## Validator: contribute

test contribute_on_time_ok() {
  let s = full()
  spend(
    s,
    Contribute { member: c },
    spend_tx(s, [state_out(rules.after_contribute(s, c, 1))], [c], on_time),
  )
}

test contribute_late_ok() {
  let s = full()
  spend(
    s,
    Contribute { member: c },
    spend_tx(s, [state_out(rules.after_contribute(s, c, 2))], [c], late),
  )
}

test contribute_fails_claiming_on_time_when_late() fail {
  let s = full()
  spend(
    s,
    Contribute { member: c },
    spend_tx(s, [state_out(rules.after_contribute(s, c, 1))], [c], late),
  )
}

test contribute_fails_without_member_signature() fail {
  let s = full()
  spend(
    s,
    Contribute { member: c },
    spend_tx(s, [state_out(rules.after_contribute(s, c, 1))], [a], on_time),
  )
}

test contribute_fails_when_range_straddles_deadline() fail {
  let s = full()
  spend(
    s,
    Contribute { member: c },
    spend_tx(s, [state_out(rules.after_contribute(s, c, 1))], [c], straddling),
  )
}

test contribute_fails_twice_in_a_round() fail {
  let s = rules.after_contribute(full(), c, 1)
  spend(
    s,
    Contribute { member: c },
    spend_tx(s, [state_out(rules.after_contribute(s, c, 1))], [c], on_time),
  )
}

test contribute_fails_before_everyone_joined() fail {
  let s = rules.after_join(created(), a, 700_000)
  spend(
    s,
    Contribute { member: a },
    spend_tx(s, [state_out(rules.after_contribute(s, a, 1))], [a], join_range),
  )
}

test contribute_fails_without_paying() fail {
  let s = full()
  let next = rules.after_contribute(s, c, 1)
  spend(
    s,
    Contribute { member: c },
    spend_tx(
      s,
      [Output { ..state_out(next), value: token_value(rules.holdings(s)) }],
      [c],
      on_time,
    ),
  )
}

test contribute_fails_marking_someone_else_paid() fail {
  let s = full()
  let next = rules.after_contribute(rules.after_contribute(s, c, 1), d, 1)
  spend(
    s,
    Contribute { member: c },
    spend_tx(s, [state_out(next)], [c], on_time),
  )
}

// ## Validator: settle (always possible after the deadline)

test settle_early_when_everyone_paid_ok() {
  let s = round_with_missing(0, [], 10 * ada)
  spend(s, Settle, settle_tx(s, on_time, opened + 60_000))
}

test settle_fails_early_when_someone_has_not_paid() fail {
  let s = round_with_missing(0, [1], 10 * ada)
  spend(s, Settle, settle_tx(s, before_grace_end, due + 20_000))
}

test settle_never_payer_before_turn_ok() {
  spend(
    round_with_missing(0, [1], 10 * ada),
    Settle,
    settle_tx(round_with_missing(0, [1], 10 * ada), after_grace, settle_upper),
  )
}

test settle_never_payer_after_turn_ok() {
  spend(
    round_with_missing(2, [0], 10 * ada),
    Settle,
    settle_tx(round_with_missing(2, [0], 10 * ada), after_grace, settle_upper),
  )
}

test settle_with_deposit_and_pool_exhausted_ok() {
  let s = round_with_missing(2, [0], 0)
  let s = CircleDatum {
    ..s,
    members: list.indexed_map(
      s.members,
      fn(i, m) {
        if i == 0 {
          Member { ..m, deposit: 0 }
        } else {
          m
        }
      },
    ),
  }
  spend(s, Settle, settle_tx(s, after_grace, settle_upper))
}

test settle_when_nobody_paid_ok() {
  let s = round_with_missing(1, [0, 1, 2, 3], 10 * ada)
  spend(s, Settle, settle_tx(s, after_grace, settle_upper))
}

test settle_fails_paying_the_wrong_recipient() fail {
  let s = round_with_missing(0, [], 10 * ada)
  let (next, payout) = rules.settle_round(s, opened + 60_000)
  spend(
    s,
    Settle,
    spend_tx(s, [wallet(thief, payout), state_out(next)], [], on_time),
  )
}

test settle_fails_paying_the_recipient_too_little() fail {
  let s = round_with_missing(0, [], 10 * ada)
  let (next, payout) = rules.settle_round(s, opened + 60_000)
  spend(
    s,
    Settle,
    spend_tx(s, [wallet(a, payout - 1), state_out(next)], [], on_time),
  )
}

test settle_fails_erasing_a_debt() fail {
  let s = round_with_missing(0, [1], 10 * ada)
  let (next, payout) = rules.settle_round(s, settle_upper)
  let forgiven = CircleDatum {
    ..next,
    members: list.map(next.members, fn(m) { Member { ..m, debt: 0 } }),
  }
  spend(
    s,
    Settle,
    spend_tx(s, [wallet(a, payout), state_out(forgiven)], [], after_grace),
  )
}

test settle_fails_taking_money_out_of_the_circle() fail {
  let s = round_with_missing(0, [], 10 * ada)
  let (next, payout) = rules.settle_round(s, opened + 60_000)
  let robbed = Output {
    ..state_out(next),
    value: token_value(rules.holdings(next) - ada),
  }
  spend(
    s,
    Settle,
    spend_tx(s, [wallet(a, payout), robbed, wallet(thief, ada)], [], on_time),
  )
}

test settle_fails_after_the_last_round() fail {
  let s = round_with_missing(4, [], 10 * ada)
  spend(s, Settle, spend_tx(s, [state_out(s)], [], after_grace))
}

test settle_fails_on_a_fake_circle_without_token() fail {
  let s = round_with_missing(0, [], 10 * ada)
  let tx = settle_tx(s, on_time, opened + 60_000)
  let fake = Output {
    ..state_out(s),
    value: assets.from_lovelace(rules.holdings(s)),
  }
  spend(
    s,
    Settle,
    Transaction {
      ..tx,
      inputs: [Input { output_reference: state_ref, output: fake }],
    },
  )
}

test settle_fails_with_a_second_script_input() fail {
  let s = round_with_missing(0, [], 10 * ada)
  let tx = settle_tx(s, on_time, opened + 60_000)
  let other = Input {
    output_reference: OutputReference { transaction_id: #"07", output_index: 1 },
    output: Output {
      ..wallet(a, 50 * ada),
      address: address.from_script(other_script),
    },
  }
  spend(
    s,
    Settle,
    Transaction { ..tx, inputs: list.concat(tx.inputs, [other]) },
  )
}

test settle_fails_with_a_stretched_time_range() fail {
  let s = round_with_missing(0, [1], 10 * ada)
  let wide = interval.between(due + grace, due + grace + 3_600_000)
  spend(s, Settle, settle_tx(s, wide, due + grace + 3_600_000))
}

test settle_fails_minting_a_second_token() fail {
  let s = round_with_missing(0, [], 10 * ada)
  let tx = settle_tx(s, on_time, opened + 60_000)
  spend(
    s,
    Settle,
    Transaction { ..tx, mint: assets.from_asset(policy, circle_token_name, 1) },
  )
}

// ## Validator: close and cancel (nothing stays locked)

fn finished() -> CircleDatum {
  let s = round_with_missing(4, [0, 1, 2, 3], 7 * ada)
  CircleDatum {
    ..s,
    members: list.indexed_map(
      s.members,
      fn(i, m) {
        if i == 0 {
          Member { ..m, deposit: 0, defaulted: True }
        } else {
          m
        }
      },
    ),
  }
}

fn close_outputs(s: CircleDatum) -> List<Output> {
  list.concat(
    list.map(
      list.filter(s.members, fn(m) { m.deposit > 0 }),
      fn(m) { wallet(m.pkh, m.deposit) },
    ),
    [wallet(o, s.pool + anchor)],
  )
}

fn close_tx(
  s: CircleDatum,
  outputs: List<Output>,
  burn: Int,
  range,
) -> Transaction {
  Transaction {
    ..spend_tx(s, outputs, [], range),
    mint: assets.from_asset(policy, circle_token_name, burn),
  }
}

test close_returns_every_deposit_and_the_pool_and_burns() {
  spend(
    finished(),
    Close,
    close_tx(finished(), close_outputs(finished()), -1, after_grace),
  )
}

test close_fails_before_the_last_round() fail {
  let s = round_with_missing(3, [0, 1, 2, 3], 7 * ada)
  spend(s, Close, close_tx(s, close_outputs(s), -1, after_grace))
}

test close_fails_without_burning_the_token() fail {
  spend(
    finished(),
    Close,
    close_tx(finished(), close_outputs(finished()), 0, after_grace),
  )
}

test close_fails_if_a_member_is_not_refunded() fail {
  let outs = list.filter(
    close_outputs(finished()),
    fn(out) { out != wallet(b, contribution) },
  )
  spend(
    finished(),
    Close,
    close_tx(
      finished(),
      list.concat(outs, [wallet(thief, contribution)]),
      -1,
      after_grace,
    ),
  )
}

test close_fails_if_organiser_does_not_get_pool_and_anchor() fail {
  let outs = list.filter(
    close_outputs(finished()),
    fn(out) { out != wallet(o, 12 * ada) },
  )
  spend(
    finished(),
    Close,
    close_tx(
      finished(),
      list.concat(outs, [wallet(o, anchor)]),
      -1,
      after_grace,
    ),
  )
}

test cancel_unfilled_circle_after_join_deadline_refunds_all() {
  let s = rules.after_join(rules.after_join(created(), a, 700_000), b, 700_000)
  let r = interval.between(join_deadline + 1, join_deadline + 60_000)
  let outs = [
    wallet(a, contribution),
    wallet(b, contribution),
    wallet(o, 10 * ada + anchor),
  ]
  spend(s, Close, close_tx(s, outs, -1, r))
}

test cancel_fails_before_the_join_deadline() fail {
  let s = rules.after_join(created(), a, 700_000)
  let outs = [wallet(a, contribution), wallet(o, 10 * ada + anchor)]
  spend(s, Close, close_tx(s, outs, -1, join_range))
}
