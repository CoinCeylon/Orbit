//// Tests for the Orbit circle validator.
////
//// Every test builds a fake transaction and asks the validator "would you
//// accept this?". Tests marked `fail` describe cheating attempts: they pass
//// only if the validator REJECTS the transaction.
////
//// Demo circle used everywhere: 4 members (alice, bob, carol, dave, in payout
//// order), 10 ADA per round, 3-minute rounds, round 0 starts at time 1_000_000.

use aiken/interval
use cardano/address
use cardano/assets
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction,
}
use circle
use orbit/rules
use orbit/types.{
  BurnCircle, CircleDatum, Close, Contribute, CreateCircle, Join, Member, Payout,
  circle_token_name,
}

// ## Test fixtures

const alice = #"a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1"

const bob = #"b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2"

const carol = #"c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3"

const dave = #"d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4"

const mallory = #"e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5"

/// Stand-in for the circle script hash (= Circle NFT policy id).
const script_hash = #"0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c"

const ada = 1_000_000

const contribution = 10 * ada

/// Min-ADA that always sits in the circle UTxO next to the NFT.
const base = 2 * ada

const round_length = 180_000

const start = 1_000_000

const seed = OutputReference { transaction_id: #"5eed", output_index: 0 }

const circle_ref = OutputReference { transaction_id: #"c1c1", output_index: 0 }

fn new_circle() -> CircleDatum {
  CircleDatum {
    members: [
      rules.fresh_member(alice),
      rules.fresh_member(bob),
      rules.fresh_member(carol),
      rules.fresh_member(dave),
    ],
    contribution,
    round_length,
    start_time: start,
    current_round: 0,
  }
}

/// Everyone joined, nobody paid round 0 yet.
fn full_circle() -> CircleDatum {
  new_circle()
    |> rules.after_join(alice)
    |> rules.after_join(bob)
    |> rules.after_join(carol)
    |> rules.after_join(dave)
}

fn pay_all(d: CircleDatum, who: List<ByteArray>) -> CircleDatum {
  when who is {
    [] -> d
    [p, ..rest] -> pay_all(rules.after_contribute(d, p), rest)
  }
}

/// Lovelace held by a circle UTxO: base + deposits left + paid contributions.
fn held(d: CircleDatum) -> Int {
  let deposits =
    list_sum(d.members, fn(m) { m.deposit_left })
  let paid =
    list_sum(
      d.members,
      fn(m) {
        if m.paid {
          d.contribution
        } else {
          0
        }
      },
    )
  base + deposits + paid
}

fn list_sum(xs: List<Member>, f: fn(Member) -> Int) -> Int {
  when xs is {
    [] -> 0
    [x, ..rest] -> f(x) + list_sum(rest, f)
  }
}

fn circle_address() {
  address.from_script(script_hash)
}

fn circle_output(d: CircleDatum, lovelace: Int) -> Output {
  Output {
    address: circle_address(),
    value: assets.from_lovelace(lovelace)
      |> assets.add(script_hash, circle_token_name, 1),
    datum: InlineDatum(d),
    reference_script: None,
  }
}

fn circle_input(d: CircleDatum) -> Input {
  Input { output_reference: circle_ref, output: circle_output(d, held(d)) }
}

fn wallet_output(pkh: ByteArray, lovelace: Int) -> Output {
  Output {
    address: address.from_verification_key(pkh),
    value: assets.from_lovelace(lovelace),
    datum: NoDatum,
    reference_script: None,
  }
}

fn wallet_input(pkh: ByteArray, ref: OutputReference) -> Input {
  Input { output_reference: ref, output: wallet_output(pkh, 100 * ada) }
}

/// A transaction spending the circle UTxO `d`, with the given outputs, signers
/// and validity range.
fn spend_tx(d, outputs, signers, range) -> Transaction {
  Transaction {
    ..transaction.placeholder,
    inputs: [circle_input(d)],
    outputs: outputs,
    extra_signatories: signers,
    validity_range: range,
  }
}

fn spend(d: CircleDatum, action, tx: Transaction) -> Bool {
  circle.circle.spend(seed, Some(d), action, circle_ref, tx)
}

/// Before the start time: the window in which members join.
const before_start = interval.between(start - 60_000, start - 1)

/// Inside round 0, before its deadline.
const in_round_0 = interval.between(start + 1, start + 60_000)

fn after_deadline(round: Int) {
  interval.after(start + ( round + 1 ) * round_length + 1)
}

// ## Create (mint the Circle NFT)

fn create_tx(d: CircleDatum, spend_seed: Bool, minted: Int) -> Transaction {
  let inputs =
    if spend_seed {
      [wallet_input(alice, seed)]
    } else {
      [wallet_input(alice, OutputReference { transaction_id: #"99", output_index: 0 })]
    }
  Transaction {
    ..transaction.placeholder,
    inputs: inputs,
    outputs: [circle_output(d, base)],
    mint: assets.from_asset(script_hash, circle_token_name, minted),
  }
}

test create_circle_ok() {
  circle.circle.mint(seed, CreateCircle, script_hash, create_tx(new_circle(), True, 1))
}

test create_fails_without_seed() fail {
  circle.circle.mint(seed, CreateCircle, script_hash, create_tx(new_circle(), False, 1))
}

test create_fails_minting_two_nfts() fail {
  circle.circle.mint(seed, CreateCircle, script_hash, create_tx(new_circle(), True, 2))
}

test create_fails_if_someone_already_joined() fail {
  let d = new_circle() |> rules.after_join(bob)
  circle.circle.mint(seed, CreateCircle, script_hash, create_tx(d, True, 1))
}

test create_fails_with_duplicate_member() fail {
  let d =
    CircleDatum {
      ..new_circle(),
      members: [rules.fresh_member(alice), rules.fresh_member(alice)],
    }
  circle.circle.mint(seed, CreateCircle, script_hash, create_tx(d, True, 1))
}

// ## Join (lock the deposit)

test join_ok() {
  let d = new_circle()
  let next = rules.after_join(d, bob)
  let tx = spend_tx(d, [circle_output(next, held(next))], [bob], before_start)
  spend(d, Join { member: bob }, tx)
}

test join_fails_without_signature() fail {
  let d = new_circle()
  let next = rules.after_join(d, bob)
  let tx = spend_tx(d, [circle_output(next, held(next))], [mallory], before_start)
  spend(d, Join { member: bob }, tx)
}

test join_fails_without_deposit() fail {
  let d = new_circle()
  let next = rules.after_join(d, bob)
  let tx = spend_tx(d, [circle_output(next, held(d))], [bob], before_start)
  spend(d, Join { member: bob }, tx)
}

test join_fails_after_start() fail {
  let d = new_circle()
  let next = rules.after_join(d, bob)
  let tx = spend_tx(d, [circle_output(next, held(next))], [bob], in_round_0)
  spend(d, Join { member: bob }, tx)
}

test join_fails_for_outsider() fail {
  let d = new_circle()
  let tx = spend_tx(d, [circle_output(d, held(d) + contribution)], [mallory], before_start)
  spend(d, Join { member: mallory }, tx)
}

test join_fails_twice() fail {
  let d = new_circle() |> rules.after_join(bob)
  let tx = spend_tx(d, [circle_output(d, held(d) + contribution)], [bob], before_start)
  spend(d, Join { member: bob }, tx)
}

// ## Contribute

test contribute_ok() {
  let d = full_circle()
  let next = rules.after_contribute(d, carol)
  let tx = spend_tx(d, [circle_output(next, held(next))], [carol], in_round_0)
  spend(d, Contribute { member: carol }, tx)
}

test contribute_fails_before_circle_is_full() fail {
  let d = new_circle() |> rules.after_join(carol)
  let next = rules.after_contribute(d, carol)
  let tx = spend_tx(d, [circle_output(next, held(next))], [carol], in_round_0)
  spend(d, Contribute { member: carol }, tx)
}

test contribute_fails_twice_in_one_round() fail {
  let d = full_circle() |> rules.after_contribute(carol)
  let tx = spend_tx(d, [circle_output(d, held(d) + contribution)], [carol], in_round_0)
  spend(d, Contribute { member: carol }, tx)
}

test contribute_fails_without_money() fail {
  let d = full_circle()
  let next = rules.after_contribute(d, carol)
  let tx = spend_tx(d, [circle_output(next, held(d))], [carol], in_round_0)
  spend(d, Contribute { member: carol }, tx)
}

test contribute_fails_if_someone_else_marks_paid() fail {
  // Mallory signs, but the datum marks carol as paid.
  let d = full_circle()
  let next = rules.after_contribute(d, carol)
  let tx = spend_tx(d, [circle_output(next, held(next))], [mallory], in_round_0)
  spend(d, Contribute { member: carol }, tx)
}

// ## Payout: everyone paid

test payout_all_paid_ok() {
  let d = full_circle() |> pay_all([alice, bob, carol, dave])
  let (next, amount) = rules.settle_round(d)
  // Alice (round 0) gets the full pot: 4 x 10 ADA.
  expect amount == 40 * ada
  let tx =
    spend_tx(
      d,
      [circle_output(next, held(d) - amount), wallet_output(alice, amount)],
      [],
      in_round_0,
    )
  spend(d, Payout, tx)
}

test payout_fails_to_wrong_recipient() fail {
  let d = full_circle() |> pay_all([alice, bob, carol, dave])
  let (next, amount) = rules.settle_round(d)
  let tx =
    spend_tx(
      d,
      [circle_output(next, held(d) - amount), wallet_output(mallory, amount)],
      [mallory],
      in_round_0,
    )
  spend(d, Payout, tx)
}

test payout_fails_if_circle_keeps_too_little() fail {
  // Recipient is paid, but an extra 5 ADA is skimmed off the circle.
  let d = full_circle() |> pay_all([alice, bob, carol, dave])
  let (next, amount) = rules.settle_round(d)
  let tx =
    spend_tx(
      d,
      [circle_output(next, held(d) - amount - 5 * ada), wallet_output(alice, amount)],
      [],
      in_round_0,
    )
  spend(d, Payout, tx)
}

test payout_fails_early_if_someone_unpaid() fail {
  // Dave has not paid and the round is not over yet.
  let d = full_circle() |> pay_all([alice, bob, carol])
  let (next, amount) = rules.settle_round(d)
  let tx =
    spend_tx(
      d,
      [circle_output(next, held(d) - amount), wallet_output(alice, amount)],
      [],
      in_round_0,
    )
  spend(d, Payout, tx)
}

// ## Default rule 1: skip BEFORE your turn -> deducted from your own pot later

test default_before_turn_round_0() {
  // Dave (turn = round 3) skips round 0. After the deadline, payout happens.
  let d = full_circle() |> pay_all([alice, bob, carol])
  let (next, amount) = rules.settle_round(d)
  // Alice still gets the full 40 ADA: Dave's deposit covered him.
  expect amount == 40 * ada
  expect Some(dave_after) = rules.find_member(next, dave)
  expect dave_after.deposit_left == 0
  expect dave_after.missed == 1
  // Not a default (yet): it will come out of his own pot.
  expect dave_after.defaults == 0
  let tx =
    spend_tx(
      d,
      [circle_output(next, held(d) - amount), wallet_output(alice, amount)],
      [],
      after_deadline(0),
    )
  spend(d, Payout, tx)
}

test default_before_turn_is_deducted_from_own_pot() {
  // Round 3 (Dave's turn). Dave skipped round 0, so his deposit is empty.
  // Everyone pays round 3. Dave's pot is 40 ADA minus 10 ADA to refill his
  // deposit: he receives 30 ADA. Nobody else lost anything.
  let d =
    CircleDatum {
      ..full_circle(),
      current_round: 3,
      members: [
        Member { pkh: alice, joined: True, paid: True, deposit_left: contribution, missed: 0, defaults: 0 },
        Member { pkh: bob, joined: True, paid: True, deposit_left: contribution, missed: 0, defaults: 0 },
        Member { pkh: carol, joined: True, paid: True, deposit_left: contribution, missed: 0, defaults: 0 },
        Member { pkh: dave, joined: True, paid: True, deposit_left: 0, missed: 1, defaults: 0 },
      ],
    }
  let (next, amount) = rules.settle_round(d)
  expect amount == 30 * ada
  expect Some(dave_after) = rules.find_member(next, dave)
  expect dave_after.deposit_left == contribution
  expect dave_after.defaults == 0
  let tx =
    spend_tx(
      d,
      [circle_output(next, held(d) - amount), wallet_output(dave, amount)],
      [],
      in_round_0,
    )
  spend(d, Payout, tx)
}

// ## Default rule 2: skip AFTER your turn -> deposit covers it, default recorded

test default_after_turn() {
  // Round 1 (Bob's turn). Alice already received her pot in round 0 and now
  // skips. Her deposit covers the round, so Bob still gets 40 ADA.
  let d =
    CircleDatum { ..full_circle(), current_round: 1 }
      |> pay_all([bob, carol, dave])
  let (next, amount) = rules.settle_round(d)
  expect amount == 40 * ada
  expect Some(alice_after) = rules.find_member(next, alice)
  expect alice_after.deposit_left == 0
  expect alice_after.missed == 1
  expect alice_after.defaults == 1
  let tx =
    spend_tx(
      d,
      [circle_output(next, held(d) - amount), wallet_output(bob, amount)],
      [],
      after_deadline(1),
    )
  spend(d, Payout, tx)
}

test default_beyond_deposit_reduces_pot() {
  // Round 2: Alice skips again, but her deposit is already used up.
  // Carol's pot is short by 10 ADA (the protection pool would cover this; it
  // is on the roadmap). The default is recorded either way.
  let d =
    CircleDatum {
      ..full_circle(),
      current_round: 2,
      members: [
        Member { pkh: alice, joined: True, paid: False, deposit_left: 0, missed: 1, defaults: 1 },
        Member { pkh: bob, joined: True, paid: True, deposit_left: contribution, missed: 0, defaults: 0 },
        Member { pkh: carol, joined: True, paid: True, deposit_left: contribution, missed: 0, defaults: 0 },
        Member { pkh: dave, joined: True, paid: True, deposit_left: contribution, missed: 0, defaults: 0 },
      ],
    }
  let (next, amount) = rules.settle_round(d)
  expect amount == 30 * ada
  expect Some(alice_after) = rules.find_member(next, alice)
  expect alice_after.defaults == 2
  let tx =
    spend_tx(
      d,
      [circle_output(next, held(d) - amount), wallet_output(carol, amount)],
      [],
      after_deadline(2),
    )
  spend(d, Payout, tx)
}

test default_cannot_be_hidden_in_datum() fail {
  // Same as default_after_turn, but the new datum "forgets" Alice's default.
  let d =
    CircleDatum { ..full_circle(), current_round: 1 }
      |> pay_all([bob, carol, dave])
  let (next, amount) = rules.settle_round(d)
  let cleaned =
    CircleDatum {
      ..next,
      members: [
        Member { pkh: alice, joined: True, paid: False, deposit_left: 0, missed: 0, defaults: 0 },
        ..[rules.fresh_member(bob)]
      ],
    }
  let tx =
    spend_tx(
      d,
      [circle_output(cleaned, held(d) - amount), wallet_output(bob, amount)],
      [],
      after_deadline(1),
    )
  spend(d, Payout, tx)
}

// ## Close

fn finished_circle() -> CircleDatum {
  CircleDatum { ..full_circle(), current_round: 4 }
}

fn close_tx(d: CircleDatum, burn: Int, range) -> Transaction {
  Transaction {
    ..transaction.placeholder,
    inputs: [circle_input(d)],
    outputs: [
      wallet_output(alice, contribution),
      wallet_output(bob, contribution),
      wallet_output(carol, contribution),
      wallet_output(dave, contribution),
    ],
    mint: assets.from_asset(script_hash, circle_token_name, burn),
    validity_range: range,
  }
}

test close_ok_returns_deposits_and_burns_nft() {
  let d = finished_circle()
  let tx = close_tx(d, -1, after_deadline(3))
  and {
    spend(d, Close, tx),
    circle.circle.mint(seed, BurnCircle, script_hash, tx),
  }
}

test close_fails_before_last_round() fail {
  let d = CircleDatum { ..full_circle(), current_round: 2 }
  spend(d, Close, close_tx(d, -1, after_deadline(3)))
}

test close_fails_without_burning_nft() fail {
  let d = finished_circle()
  spend(d, Close, close_tx(d, 0, after_deadline(3)))
}

test close_fails_if_deposit_not_returned() fail {
  let d = finished_circle()
  let tx =
    Transaction {
      ..close_tx(d, -1, after_deadline(3)),
      outputs: [wallet_output(alice, contribution)],
    }
  spend(d, Close, tx)
}

test cancel_unfilled_circle_after_start() {
  // Only Bob joined; start time passed. Bob gets his deposit back.
  let d = new_circle() |> rules.after_join(bob)
  spend(d, Close, close_tx(d, -1, after_deadline(0)))
}

test cancel_fails_before_start() fail {
  let d = new_circle() |> rules.after_join(bob)
  spend(d, Close, close_tx(d, -1, before_start))
}

// ## Double satisfaction

test fails_when_two_circles_spent_together() fail {
  let d = full_circle() |> pay_all([alice, bob, carol, dave])
  let (next, amount) = rules.settle_round(d)
  let second =
    Input {
      output_reference: OutputReference { transaction_id: #"c2c2", output_index: 0 },
      output: circle_output(d, held(d)),
    }
  let tx =
    Transaction {
      ..spend_tx(
        d,
        [circle_output(next, held(d) - amount), wallet_output(alice, amount)],
        [],
        in_round_0,
      ),
      inputs: [circle_input(d), second],
    }
  spend(d, Payout, tx)
}
