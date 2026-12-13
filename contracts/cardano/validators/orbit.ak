use aiken/collection/list
use aiken/crypto.{VerificationKeyHash}
use aiken/interval.{Finite, Interval, IntervalBound}
use aiken/primitive/bytearray
use cardano/address.{Address, Script, VerificationKey, from_script}
use cardano/assets.{Assets, PolicyId}
use cardano/transaction.{InlineDatum, Output, OutputReference, Transaction}
use orbit_rules.{amount_paid, blank_slots, covered_amount, pot, size}

const marker = #"4f52424954"

pub type State {
  members: List<VerificationKeyHash>,
  funder: VerificationKeyHash,
  agreement_hash: ByteArray,
  bond: Int,
  reserve: Int,
  round: Int,
  opened_ms: Int,
  payment_window_ms: Int,
  grace_ms: Int,
  payments: List<Int>,
}

pub type OrbitAction {
  Contribute { slot: Int }
  FundReserve { amount: Int }
  Settle
}

fn paid_value(state: State, policy: PolicyId) -> Assets {
  assets.from_lovelace(state.bond + state.reserve + amount_paid(state.payments))
    |> assets.add(policy, marker, 1)
}

fn one_marker_output(tx: Transaction, policy: PolicyId) -> Output {
  expect [output] =
    list.filter(tx.outputs, fn(output) { assets.quantity_of(output.value, policy, marker) != 0 })
  output
}

fn continuing(tx: Transaction, policy: PolicyId, state: State) -> Bool {
  let output = one_marker_output(tx, policy)
  expect InlineDatum(data) = output.datum
  expect next: State = data
  and {
    output.address == from_script(policy),
    output.value == paid_value(state, policy),
    next == state,
    assets.flatten(tx.mint) == [],
  }
}

fn time_range(tx: Transaction) -> (Int, Int) {
  expect Interval {
    lower_bound: IntervalBound { bound_type: Finite(first), .. },
    upper_bound: IntervalBound { bound_type: Finite(last), .. },
  } = tx.validity_range
  expect first <= last && last - first <= 300_000
  (first, last)
}

fn sent_to(tx: Transaction, key: VerificationKeyHash, total: Int) -> Bool {
  let actual = list.foldl(
    tx.outputs,
    0,
    fn(output, sum) {
      if output.address.payment_credential == VerificationKey(key) {
        sum + assets.lovelace_of(output.value)
      } else {
        sum
      }
    },
  )
  actual >= total
}

validator orbit(seed: OutputReference) {
  mint(_redeemer: Data, policy: PolicyId, tx: Transaction) {
    when assets.flatten(tx.mint) is {
      [(mint_policy, name, 1)] -> {
        let output = one_marker_output(tx, policy)
        expect InlineDatum(raw) = output.datum
        expect state: State = raw
        let (_, last) = time_range(tx)
        and {
          mint_policy == policy,
          name == marker,
          list.any(tx.inputs, fn(input) { input.output_reference == seed }),
          output.address == from_script(policy),
          output.value == paid_value(state, policy),
          list.length(state.members) == size,
          list.length(list.unique(state.members)) == size,
          list.has(state.members, state.funder),
          list.all(state.members, fn(key) { list.has(tx.extra_signatories, key) }),
          bytearray.length(state.agreement_hash) == 32,
          state.bond >= 2_000_000,
          state.reserve >= 0,
          state.round == 1,
          state.opened_ms == last,
          state.payment_window_ms >= 60_000,
          state.payment_window_ms <= 2_592_000_000,
          state.grace_ms >= 0,
          state.grace_ms <= 604_800_000,
          state.payments == blank_slots(),
        }
      }
      [(burn_policy, name, -1)] ->
        and {
          burn_policy == policy,
          name == marker,
          list.any(tx.inputs, fn(input) {
            input.output.address == from_script(policy) &&
            assets.quantity_of(input.output.value, policy, marker) == 1
          }),
        }
      _ -> False
    }
  }

  spend(datum: Option<State>, action: OrbitAction, input_ref: OutputReference, tx: Transaction) {
    expect Some(state) = datum
    expect Some(input) = list.find(tx.inputs, fn(input) { input.output_reference == input_ref })
    expect Script(policy) = input.output.address.payment_credential
    expect input.output.address == from_script(policy)
    expect input.output.value == paid_value(state, policy)
    let (first, last) = time_range(tx)
    let due = state.opened_ms + state.payment_window_ms
    when action is {
      Contribute { slot } -> {
        expect Some(member) = list.at(state.members, slot)
        expect Some(0) = list.at(state.payments, slot)
        expect list.has(tx.extra_signatories, member)
        expect first >= state.opened_ms
        let timing = if last <= due { 1 } else if first > due { 2 } else { fail }
        let payments = list.indexed_map(state.payments, fn(i, old) { if i == slot { timing } else { old } })
        continuing(tx, policy, State { ..state, payments })
      }
      FundReserve { amount } ->
        amount > 0 &&
        list.has(tx.extra_signatories, state.funder) &&
        continuing(tx, policy, State { ..state, reserve: state.reserve + amount })
      Settle -> {
        expect first >= due + state.grace_ms
        expect Some(draw) = covered_amount(state.round, state.payments, state.reserve)
        expect Some(recipient) = list.at(state.members, state.round - 1)
        expect list.has(state.members, recipient)
        let remaining = state.reserve - draw
        if state.round == size {
          let return_amount = remaining + state.bond
          and {
            assets.flatten(tx.mint) == [(policy, marker, -1)],
            if recipient == state.funder {
              sent_to(tx, recipient, pot + return_amount)
            } else {
              sent_to(tx, recipient, pot) && sent_to(tx, state.funder, return_amount)
            },
          }
        } else {
          sent_to(tx, recipient, pot) &&
          continuing(tx, policy, State {
            ..state,
            round: state.round + 1,
            opened_ms: last,
            reserve: remaining,
            payments: blank_slots(),
          })
        }
      }
    }
  }

  else(_) {
    fail
  }
}
