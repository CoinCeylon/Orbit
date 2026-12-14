//// Orbit circle validator: one script that is BOTH
////   - the minting policy of the Circle NFT (`mint`), and
////   - the lock on the circle UTxO that holds the money (`spend`).
////
//// Because it is one script, the NFT's policy id equals the circle script
//// hash. So "the real circle" = the UTxO at this script holding this NFT.
////
//// The script takes one parameter, `seed`: a UTxO the organiser owns. The NFT
//// can only be minted in the transaction that spends `seed`, and a UTxO can
//// only be spent once, so each circle's NFT can only ever be minted once.
////
//// Pattern: state machine. Every action spends the circle UTxO and must
//// recreate it (same address, same NFT) with exactly the next datum, as
//// computed in lib/orbit/rules.ak. Close is the only action that ends it.

use aiken/collection/dict
use aiken/collection/list
use aiken/crypto.{ScriptHash, VerificationKeyHash}
use aiken/interval
use cardano/address.{Address, Script, VerificationKey}
use cardano/assets.{PolicyId}
use cardano/transaction.{InlineDatum, Output, OutputReference, Transaction}
use orbit/rules
use orbit/types.{
  BurnCircle, CircleAction, CircleDatum, Close, Contribute, CreateCircle, Join,
  MintAction, Payout, circle_token_name,
}

validator circle(seed: OutputReference) {
  mint(redeemer: MintAction, policy_id: PolicyId, self: Transaction) {
    when redeemer is {
      CreateCircle -> {
        // The circle output: the only output sent to this script's address.
        expect [circle_out] =
          list.filter(
            self.outputs,
            fn(o) { o.address.payment_credential == Script(policy_id) },
          )
        expect InlineDatum(raw) = circle_out.datum
        expect d: CircleDatum = raw
        and {
          // One-shot: the seed UTxO must be spent here.
          list.any(self.inputs, fn(i) { i.output_reference == seed })?,
          // Exactly one NFT, with the fixed name, and nothing else.
          (dict.to_pairs(assets.tokens(self.mint, policy_id)) == [
            Pair(circle_token_name, 1),
          ])?,
          // The NFT goes into the circle UTxO...
          (assets.quantity_of(circle_out.value, policy_id, circle_token_name) == 1)?,
          // ...whose starting state is clean.
          rules.is_valid_new_circle(d)?,
        }
      }

      // Burning is only possible while spending the circle UTxO, and the
      // spend validator only allows that through Close. So we just check
      // that this really is a burn.
      BurnCircle ->
        assets.quantity_of(self.mint, policy_id, circle_token_name) == -1
    }
  }

  spend(
    datum: Option<CircleDatum>,
    redeemer: CircleAction,
    own_ref: OutputReference,
    self: Transaction,
  ) {
    expect Some(d) = datum
    expect Some(own_input) = transaction.find_input(self.inputs, own_ref)
    let own_address = own_input.output.address
    expect Script(own_hash) = own_address.payment_credential
    let in_lovelace = assets.lovelace_of(own_input.output.value)

    // Only ONE circle UTxO may be spent per transaction. Without this, one
    // payment output could be counted twice for two circles
    // ("double satisfaction").
    let circle_inputs =
      list.filter(
        self.inputs,
        fn(i) { i.output.address.payment_credential == Script(own_hash) },
      )
    expect [_] = circle_inputs

    when redeemer is {
      Join { member } -> {
        let (out_lovelace, new_d) =
          continuing_output(self, own_address, own_hash)
        and {
          signed_by(self, member)?,
          // Joining closes when round 0 starts.
          interval.is_entirely_before(self.validity_range, d.start_time)?,
          rules.can_join(d, member)?,
          (new_d == rules.after_join(d, member))?,
          // The deposit (= one contribution) is actually locked.
          (out_lovelace >= in_lovelace + d.contribution)?,
        }
      }

      Contribute { member } -> {
        let (out_lovelace, new_d) =
          continuing_output(self, own_address, own_hash)
        and {
          // Each payment is signed by the member: nothing is pulled.
          signed_by(self, member)?,
          rules.can_contribute(d, member)?,
          (new_d == rules.after_contribute(d, member))?,
          (out_lovelace >= in_lovelace + d.contribution)?,
        }
      }

      Payout -> {
        let (out_lovelace, new_d) =
          continuing_output(self, own_address, own_hash)
        let (expected_d, payout) = rules.settle_round(d)
        expect Some(recipient) = list.at(d.members, d.current_round)
        and {
          rules.all_joined(d)?,
          (!rules.is_finished(d))?,
          // Pay out early only if everyone paid. If someone did not pay,
          // wait for the round deadline; then the default rules apply.
          or {
            rules.all_paid(d),
            interval.is_entirely_after(
              self.validity_range,
              rules.round_deadline(d),
            ),
          }?,
          (new_d == expected_d)?,
          // Anyone may trigger payout, but the pot can only go to this
          // round's recipient...
          pays_at_least(self.outputs, recipient.pkh, payout)?,
          // ...and nothing else may leave the circle.
          (out_lovelace >= in_lovelace - payout)?,
        }
      }

      Close -> {
        // Close is allowed when every round is done, or when the circle never
        // filled up and its start time has passed (cancelled circle).
        let cancelled = and {
            !rules.all_joined(d),
            interval.is_entirely_after(self.validity_range, d.start_time),
          }
        and {
          or {
            rules.is_finished(d),
            cancelled,
          }?,
          // The circle ends for good: its NFT is burned.
          (assets.quantity_of(self.mint, own_hash, circle_token_name) == -1)?,
          // Every member gets back what is left of their deposit.
          list.all(
            d.members,
            fn(m) { pays_at_least(self.outputs, m.pkh, m.deposit_left) },
          )?,
        }
      }
    }
  }

  else(_) {
    fail
  }
}

/// The recreated circle UTxO: exactly one output back to the same address,
/// holding the Circle NFT, with an inline datum. Returns its lovelace and datum.
fn continuing_output(
  self: Transaction,
  own_address: Address,
  own_hash: ScriptHash,
) -> (Int, CircleDatum) {
  expect [out] =
    list.filter(self.outputs, fn(o) { o.address == own_address })
  expect assets.quantity_of(out.value, own_hash, circle_token_name) == 1
  expect InlineDatum(raw) = out.datum
  expect new_d: CircleDatum = raw
  (assets.lovelace_of(out.value), new_d)
}

fn signed_by(self: Transaction, pkh: VerificationKeyHash) -> Bool {
  list.has(self.extra_signatories, pkh)
}

/// Some output pays at least `amount` lovelace to the wallet `pkh`.
fn pays_at_least(
  outputs: List<Output>,
  pkh: VerificationKeyHash,
  amount: Int,
) -> Bool {
  if amount <= 0 {
    True
  } else {
    list.any(
      outputs,
      fn(o) {
        o.address.payment_credential == VerificationKey(pkh) && assets.lovelace_of(
          o.value,
        ) >= amount
      },
    )
  }
}
