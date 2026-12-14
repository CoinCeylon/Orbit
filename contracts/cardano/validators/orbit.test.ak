//// Tests for the Orbit escrow validator (validators/orbit.ak), covering every
//// rule the Preprod scripts in onchain/ exercise: open (mint), contribute on
//// time / late, settle, the reserve covering a missed payment, and the final
//// settlement that burns the state token.
////
//// Each test builds a fake transaction and asks the real validator handler
//// "would you accept this?". Tests marked `fail` are cheating or mistaken
//// transactions: they pass only if the validator REJECTS them.
////
//// Fixture: 10 members m1..m10 in payout order, m10 is also the funder.
//// 5 tADA per member per round, pot 50 tADA, bond 2 tADA, reserve 135 tADA,
//// round opened at 1_000_000 ms, 7-minute payment window (due 1_420_000), no grace.

use aiken/collection/list
use aiken/interval
use cardano/address
use cardano/assets
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction,
}
use orbit.{Abort, Contribute, Settle, State}
use orbit_rules.{amount_paid, blank_slots, pot}

// ## Fixtures

const m1 = #"01010101010101010101010101010101010101010101010101010101"

const m2 = #"02020202020202020202020202020202020202020202020202020202"

const m3 = #"03030303030303030303030303030303030303030303030303030303"

const m4 = #"04040404040404040404040404040404040404040404040404040404"

const m5 = #"05050505050505050505050505050505050505050505050505050505"

const m6 = #"06060606060606060606060606060606060606060606060606060606"

const m7 = #"07070707070707070707070707070707070707070707070707070707"

const m8 = #"08080808080808080808080808080808080808080808080808080808"

const m9 = #"09090909090909090909090909090909090909090909090909090909"

const m10 = #"10101010101010101010101010101010101010101010101010101010"

const policy = #"0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c"

const marker = #"4f52424954"

const ada = 1_000_000

const seed = OutputReference { transaction_id: #"5eed", output_index: 0 }

const state_ref = OutputReference { transaction_id: #"57a7e0", output_index: 0 }

const opened = 1_000_000

const window = 420_000

const due = 1_420_000

fn all_members() {
  [m1, m2, m3, m4, m5, m6, m7, m8, m9, m10]
}

fn round_state(round: Int, reserve: Int, payments: List<Int>) -> State {
  State {
    members: all_members(),
    funder: m10,
    agreement_hash: #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    bond: 2 * ada,
    reserve,
    round,
    opened_ms: opened,
    payment_window_ms: window,
    grace_ms: 0,
    payments,
  }
}

fn fresh(round: Int, reserve: Int) -> State {
  round_state(round, reserve, blank_slots())
}

/// Exactly what the state UTxO must hold: bond + reserve + payments + token.
fn held(s: State) -> Int {
  s.bond + s.reserve + amount_paid(s.payments)
}

fn state_output(s: State, lovelace: Int) -> Output {
  Output {
    address: address.from_script(policy),
    value: assets.from_lovelace(lovelace) |> assets.add(policy, marker, 1),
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

fn with_slot(payments: List<Int>, slot: Int, flag: Int) -> List<Int> {
  list.indexed_map(
    payments,
    fn(i, old) {
      if i == slot {
        flag
      } else {
        old
      }
    },
  )
}

fn spend_tx(s: State, outputs, signers, range) -> Transaction {
  Transaction {
    ..transaction.placeholder,
    inputs: [
      Input { output_reference: state_ref, output: state_output(s, held(s)) },
    ],
    outputs,
    extra_signatories: signers,
    validity_range: range,
  }
}

fn spend(s: State, action, tx: Transaction) -> Bool {
  orbit.orbit.spend(seed, Some(s), action, state_ref, tx)
}

fn mint(tx: Transaction) -> Bool {
  let redeemer: Data = 0
  orbit.orbit.mint(seed, redeemer, policy, tx)
}

/// Inside the payment window (on time).
const on_time = interval.between(opened + 1_000, opened + 60_000)

/// Entirely after the deadline (late).
const after_due = interval.between(due + 1_000, due + 60_000)

/// Starts before the deadline and ends after it: neither on time nor late.
const straddling = interval.between(due - 10_000, due + 10_000)

/// A settlement window after the deadline; next round opens at its upper bound.
const settle_upper = due + 90_000

const settling = interval.between(due + 1_000, settle_upper)

// ## Open the circle (mint the ORBIT state token)

fn open_tx(
  s: State,
  spend_seed: Bool,
  signers: List<ByteArray>,
  lovelace: Int,
  range,
) -> Transaction {
  let seed_input = if spend_seed {
    seed
  } else {
    OutputReference { transaction_id: #"99", output_index: 0 }
  }
  Transaction {
    ..transaction.placeholder,
    inputs: [
      Input { output_reference: seed_input, output: wallet(m10, 200 * ada) },
    ],
    outputs: [state_output(s, lovelace)],
    mint: assets.from_asset(policy, marker, 1),
    extra_signatories: signers,
    validity_range: range,
  }
}

/// The opening state: round 1, opened at the tx's upper validity bound.
fn opening(upper: Int) -> State {
  State { ..fresh(1, 135 * ada), opened_ms: upper }
}

const open_range = interval.between(900_000, 1_000_000)

test open_ok() {
  let s = opening(1_000_000)
  mint(open_tx(s, True, all_members(), held(s), open_range))
}

test open_fails_if_one_member_did_not_sign() fail {
  let s = opening(1_000_000)
  mint(
    open_tx(s, True, [m1, m2, m3, m4, m5, m6, m7, m8, m9], held(s), open_range),
  )
}

test open_fails_without_spending_the_seed() fail {
  let s = opening(1_000_000)
  mint(open_tx(s, False, all_members(), held(s), open_range))
}

test open_fails_if_opened_ms_is_not_the_upper_bound() fail {
  let s = opening(999_000)
  mint(open_tx(s, True, all_members(), held(s), open_range))
}

test open_fails_if_value_is_not_exactly_bond_plus_reserve() fail {
  let s = opening(1_000_000)
  mint(open_tx(s, True, all_members(), held(s) + 1, open_range))
}

test open_fails_with_a_validity_range_over_five_minutes() fail {
  let s = opening(1_000_000)
  mint(
    open_tx(
      s,
      True,
      all_members(),
      held(s),
      interval.between(600_000, 1_000_000),
    ),
  )
}

test open_fails_with_a_bond_below_two_ada() fail {
  let s = State { ..opening(1_000_000), bond: 1 * ada }
  mint(open_tx(s, True, all_members(), held(s), open_range))
}

test open_fails_if_the_funder_is_not_a_member() fail {
  let s = State {
    ..opening(1_000_000),
    funder: #"ffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
  }
  mint(open_tx(s, True, all_members(), held(s), open_range))
}

test open_fails_minting_two_tokens() fail {
  let s = opening(1_000_000)
  let tx = Transaction {
    ..open_tx(s, True, all_members(), held(s), open_range),
    mint: assets.from_asset(policy, marker, 2),
  }
  mint(tx)
}

// ## Contribute

fn pay(
  s: State,
  slot: Int,
  flag: Int,
  signer: ByteArray,
  range,
  extra: Int,
) -> Bool {
  let next = State { ..s, payments: with_slot(s.payments, slot, flag) }
  spend(
    s,
    Contribute { slot },
    spend_tx(s, [state_output(next, held(next) + extra)], [signer], range),
  )
}

test contribute_on_time_ok() {
  pay(fresh(1, 135 * ada), 0, 1, m1, on_time, 0)
}

test contribute_late_ok() {
  pay(fresh(4, 130 * ada), 1, 2, m2, after_due, 0)
}

test contribute_fails_claiming_on_time_after_the_deadline() fail {
  pay(fresh(4, 130 * ada), 1, 1, m2, after_due, 0)
}

test contribute_fails_claiming_late_when_on_time() fail {
  pay(fresh(1, 135 * ada), 0, 2, m1, on_time, 0)
}

test contribute_fails_straddling_the_deadline() fail {
  pay(fresh(1, 135 * ada), 0, 1, m1, straddling, 0)
}

test contribute_fails_before_the_round_opens() fail {
  pay(
    fresh(1, 135 * ada),
    0,
    1,
    m1,
    interval.between(opened - 5_000, opened + 5_000),
    0,
  )
}

test contribute_fails_without_the_member_signature() fail {
  pay(fresh(1, 135 * ada), 0, 1, m2, on_time, 0)
}

test contribute_fails_paying_less_than_five_ada() fail {
  pay(fresh(1, 135 * ada), 0, 1, m1, on_time, -1)
}

test contribute_fails_paying_twice_in_a_round() fail {
  let s = round_state(1, 135 * ada, with_slot(blank_slots(), 0, 1))
  pay(s, 0, 1, m1, on_time, 0)
}

test contribute_fails_while_minting() fail {
  let s = fresh(1, 135 * ada)
  let next = State { ..s, payments: with_slot(s.payments, 0, 1) }
  let tx = Transaction {
    ..spend_tx(s, [state_output(next, held(next))], [m1], on_time),
    mint: assets.from_asset(policy, marker, 1),
  }
  spend(s, Contribute { slot: 0 }, tx)
}

// ## Settle (normal round)

fn all_paid() {
  [1, 1, 1, 1, 1, 1, 1, 1, 1, 1]
}

/// The continuing state after settling `s` with `draw` from the reserve.
fn after_settle(s: State, draw: Int) -> State {
  State {
    ..s,
    round: s.round + 1,
    opened_ms: settle_upper,
    reserve: s.reserve - draw,
    payments: blank_slots(),
  }
}

fn settle_tx(
  s: State,
  next: State,
  recipient: ByteArray,
  paid: Int,
  range,
) -> Transaction {
  spend_tx(
    s,
    [state_output(next, held(next)), wallet(recipient, paid)],
    [],
    range,
  )
}

test settle_normal_round_ok() {
  let s = round_state(1, 135 * ada, all_paid())
  spend(s, Settle, settle_tx(s, after_settle(s, 0), m1, pot, settling))
}

test settle_counts_a_late_payment() {
  let s = round_state(4, 130 * ada, [1, 2, 1, 1, 1, 1, 1, 1, 1, 1])
  spend(s, Settle, settle_tx(s, after_settle(s, 0), m4, pot, settling))
}

test settle_fails_before_the_deadline() fail {
  let s = round_state(1, 135 * ada, all_paid())
  spend(
    s,
    Settle,
    settle_tx(
      s,
      after_settle(s, 0),
      m1,
      pot,
      interval.between(due - 30_000, due + 30_000),
    ),
  )
}

test settle_fails_paying_the_wrong_member() fail {
  let s = round_state(1, 135 * ada, all_paid())
  spend(s, Settle, settle_tx(s, after_settle(s, 0), m2, pot, settling))
}

test settle_fails_paying_less_than_the_pot() fail {
  let s = round_state(1, 135 * ada, all_paid())
  spend(s, Settle, settle_tx(s, after_settle(s, 0), m1, pot - 1, settling))
}

test settle_fails_if_next_round_does_not_open_at_the_upper_bound() fail {
  let s = round_state(1, 135 * ada, all_paid())
  let next = State { ..after_settle(s, 0), opened_ms: settle_upper - 1_000 }
  spend(s, Settle, settle_tx(s, next, m1, pot, settling))
}

test settle_fails_if_payments_are_not_reset() fail {
  let s = round_state(1, 135 * ada, all_paid())
  let next = State { ..after_settle(s, 0), payments: all_paid() }
  spend(s, Settle, settle_tx(s, next, m1, pot, settling))
}

// ## Settle with the reserve covering a missed payment

test reserve_covers_a_member_who_already_received_the_pot() {
  // Round 3: m1 (paid out in round 1) skips; the reserve adds the missing 5 tADA.
  let s = round_state(3, 135 * ada, [0, 1, 1, 1, 1, 1, 1, 1, 1, 1])
  spend(s, Settle, settle_tx(s, after_settle(s, 5 * ada), m3, pot, settling))
}

test reserve_cover_fails_if_reserve_keeps_the_missing_amount() fail {
  let s = round_state(3, 135 * ada, [0, 1, 1, 1, 1, 1, 1, 1, 1, 1])
  spend(s, Settle, settle_tx(s, after_settle(s, 0), m3, pot, settling))
}

test settle_fails_if_the_recipient_did_not_pay() fail {
  let s = round_state(3, 135 * ada, [1, 1, 0, 1, 1, 1, 1, 1, 1, 1])
  spend(s, Settle, settle_tx(s, after_settle(s, 5 * ada), m3, pot, settling))
}

test settle_fails_if_a_later_member_did_not_pay() fail {
  let s = round_state(3, 135 * ada, [1, 1, 1, 1, 1, 1, 1, 1, 1, 0])
  spend(s, Settle, settle_tx(s, after_settle(s, 5 * ada), m3, pot, settling))
}

test settle_fails_if_the_reserve_would_drop_below_its_floor() fail {
  // Round 5 floor = 5 x 5 x 5 = 125 tADA; 128 - 5 = 123 is too low.
  let s = round_state(5, 128 * ada, [0, 1, 1, 1, 1, 1, 1, 1, 1, 1])
  spend(s, Settle, settle_tx(s, after_settle(s, 5 * ada), m5, pot, settling))
}

test round_five_floor_is_met_by_the_demo_reserve() {
  let s = round_state(5, 130 * ada, all_paid())
  spend(s, Settle, settle_tx(s, after_settle(s, 0), m5, pot, settling))
}

// ## Final settlement (round 10): burn the token, return reserve + bond

fn final_tx(s: State, burn: Int, funder_gets: Int) -> Transaction {
  Transaction {
    ..spend_tx(s, [wallet(m10, funder_gets)], [], settling),
    mint: assets.from_asset(policy, marker, burn),
  }
}

test final_settlement_burns_and_returns_reserve_and_bond() {
  let s = round_state(10, 130 * ada, all_paid())
  spend(s, Settle, final_tx(s, -1, pot + 130 * ada + 2 * ada))
}

test final_burn_is_accepted_by_the_mint_policy() {
  let s = round_state(10, 130 * ada, all_paid())
  mint(final_tx(s, -1, pot + 130 * ada + 2 * ada))
}

test final_settlement_fails_without_burning() fail {
  let s = round_state(10, 130 * ada, all_paid())
  spend(
    s,
    Settle,
    spend_tx(
      s,
      [wallet(m10, pot + 132 * ada), state_output(s, held(s))],
      [],
      settling,
    ),
  )
}

test final_settlement_fails_keeping_part_of_the_reserve() fail {
  let s = round_state(10, 130 * ada, all_paid())
  spend(s, Settle, final_tx(s, -1, pot + 130 * ada))
}

test burn_fails_without_the_state_input() fail {
  let tx = Transaction {
    ..transaction.placeholder,
    mint: assets.from_asset(policy, marker, -1),
  }
  mint(tx)
}

// ## v2: Abort a stuck circle

// Round 4: member04 (slot 3) is the recipient and never pays, so the round can
// never settle. Everyone else paid on time. Reserve 130 tADA, bond 2 tADA.

const abort_window = 604_800_000

/// The first moment an abort is allowed (grace is 0 in the fixture).
const abort_from = due + abort_window

fn stuck() -> State {
  round_state(4, 130 * ada, [1, 1, 1, 0, 1, 1, 1, 1, 1, 1])
}

/// Correct refunds: 5 tADA back to each payer; the funder (m10, who also paid)
/// gets 5 + 130 reserve + 2 bond.
fn refunds() -> List<Output> {
  [
    wallet(m1, 5 * ada),
    wallet(m2, 5 * ada),
    wallet(m3, 5 * ada),
    wallet(m5, 5 * ada),
    wallet(m6, 5 * ada),
    wallet(m7, 5 * ada),
    wallet(m8, 5 * ada),
    wallet(m9, 5 * ada),
    wallet(m10, 137 * ada),
  ]
}

fn abort_tx(outputs: List<Output>, burn: Bool, range) -> Transaction {
  let s = stuck()
  Transaction {
    ..spend_tx(s, outputs, [], range),
    mint: if burn {
      assets.from_asset(policy, marker, -1)
    } else {
      assets.zero
    },
  }
}

const after_window = interval.between(abort_from, abort_from + 60_000)

test abort_refunds_everyone_and_records_the_non_payer() {
  spend(
    stuck(),
    Abort { defaulted: [3] },
    abort_tx(refunds(), True, after_window),
  )
}

test abort_impossible_before_the_window() fail {
  // One second too early: inside deadline + grace + 7 days.
  let early = interval.between(abort_from - 1_000, abort_from + 59_000)
  spend(stuck(), Abort { defaulted: [3] }, abort_tx(refunds(), True, early))
}

test abort_impossible_right_after_the_deadline() fail {
  spend(stuck(), Abort { defaulted: [3] }, abort_tx(refunds(), True, settling))
}

test abort_fails_if_a_payer_is_not_refunded() fail {
  let missing_m2 = list.filter(refunds(), fn(o) { o != wallet(m2, 5 * ada) })
  spend(
    stuck(),
    Abort { defaulted: [3] },
    abort_tx(missing_m2, True, after_window),
  )
}

test abort_fails_if_funder_does_not_get_reserve_and_bond() fail {
  let short = list.map(
    refunds(),
    fn(o) {
      if o == wallet(m10, 137 * ada) {
        wallet(m10, 5 * ada)
      } else {
        o
      }
    },
  )
  spend(stuck(), Abort { defaulted: [3] }, abort_tx(short, True, after_window))
}

test abort_fails_if_the_wrong_member_is_recorded() fail {
  spend(
    stuck(),
    Abort { defaulted: [2] },
    abort_tx(refunds(), True, after_window),
  )
}

test abort_fails_if_the_non_payer_is_left_out() fail {
  spend(
    stuck(),
    Abort { defaulted: [] },
    abort_tx(refunds(), True, after_window),
  )
}

test abort_fails_without_burning_the_token() fail {
  spend(
    stuck(),
    Abort { defaulted: [3] },
    abort_tx(refunds(), False, after_window),
  )
}

test abort_fails_when_the_round_can_still_settle() fail {
  // Everyone paid: the round must be settled, not aborted.
  let s = round_state(4, 130 * ada, [1, 1, 1, 1, 1, 1, 1, 1, 1, 1])
  let outs = list.concat(refunds(), [wallet(m4, 5 * ada)])
  spend(
    s,
    Abort { defaulted: [] },
    Transaction {
      ..spend_tx(s, outs, [], after_window),
      mint: assets.from_asset(policy, marker, -1),
    },
  )
}

test abort_refunds_two_non_payers_case() {
  // Two members (slots 3 and 6) never paid: both recorded, the other 8 refunded.
  let s = round_state(4, 130 * ada, [1, 1, 1, 0, 1, 1, 0, 1, 1, 1])
  let outs = list.filter(refunds(), fn(o) { o != wallet(m7, 5 * ada) })
  spend(
    s,
    Abort { defaulted: [3, 6] },
    Transaction {
      ..spend_tx(s, outs, [], after_window),
      mint: assets.from_asset(policy, marker, -1),
    },
  )
}
