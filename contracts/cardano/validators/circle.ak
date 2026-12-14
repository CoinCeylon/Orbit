//// Orbit Original circle validator: one script that is BOTH
////   - the minting policy of the circle token (`mint`), and
////   - the lock on the circle output that holds the money (`spend`).
//// Because it is one script, the token's policy id is the script hash, so
//// "the real circle" is the output at this script holding this token.
////
//// The script takes one parameter, `seed`: an output the organiser owns. The
//// token can only be minted in the transaction that spends `seed`, and an
//// output can only be spent once, so each circle's token is unique.
////
//// Pattern: state machine. Join, Contribute and Settle spend the circle output
//// and must recreate it at the same address, with the token, EXACTLY the next
//// datum (computed in lib/orbit/rules.ak) and EXACTLY the lovelace that datum
//// accounts for (rules.holdings). Close ends the circle: every deposit back to
//// its member, pool + anchor back to the organiser, token burned.
////
//// "Never stuck": once the circle is full, Settle has no failure case other
//// than time (after deadline + grace, or once everyone paid), and anyone may
//// submit it. After the last round, or if the circle never filled up by its
//// join deadline, anyone may Close. So every circle state has an action that
//// anyone can take to move the money forward or out.

use aiken/collection/list
use aiken/crypto.{ScriptHash, VerificationKeyHash}
use aiken/interval.{Finite, Interval, IntervalBound}
use cardano/address.{Address, Script, VerificationKey}
use cardano/assets.{Assets, PolicyId}
use cardano/transaction.{InlineDatum, Output, OutputReference, Transaction}
use orbit/rules
use orbit/types.{
  BurnCircle, CircleAction, CircleDatum, Close, Contribute, CreateCircle, Join,
  MintAction, Settle, anchor, circle_token_name, max_range_ms,
}

validator circle(seed: OutputReference) {
  mint(redeemer: MintAction, policy_id: PolicyId, self: Transaction) {
    when redeemer is {
      CreateCircle -> {
        expect [circle_out] = list.filter(
          self.outputs,
          fn(o) { o.address.payment_credential == Script(policy_id) },
        )
        expect InlineDatum(raw) = circle_out.datum
        expect d: CircleDatum = raw
        and {
          // One-shot: the seed output is spent here.
          list.any(self.inputs, fn(i) { i.output_reference == seed })?,
          // Exactly one token, with the fixed name, and nothing else minted.
          (assets.flatten(self.mint) == [(policy_id, circle_token_name, 1)])?,
          // The output holds the token, the anchor and the seeded pool, nothing else.
          (circle_out.value == exact_value(rules.holdings(d), policy_id))?,
          // Starting state is clean.
          rules.is_valid_new_circle(d)?,
          // Rule 6: the organiser signs the payout order. The app only lets
          // members with a verified Midnight receipt take an early slot.
          list.has(self.extra_signatories, d.organiser)?,
        }
      }

      // Burning needs the circle output to be spent, and the spend validator
      // only allows that to end through Close, which demands this burn.
      BurnCircle -> and {
          (assets.flatten(self.mint) == [(policy_id, circle_token_name, -1)])?,
          list.any(
            self.inputs,
            fn(i) {
              assets.quantity_of(i.output.value, policy_id, circle_token_name) == 1
            },
          )?,
        }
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
    // Only a real circle output: the token and exactly the money the datum says.
    expect own_input.output.value == exact_value(rules.holdings(d), own_hash)
    // Only ONE script input in the whole transaction. Otherwise one payment
    // output could be counted for two circles at once (double satisfaction).
    expect [_] = list.filter(
      self.inputs,
      fn(i) {
        when i.output.address.payment_credential is {
          Script(_) -> True
          _ -> False
        }
      },
    )
    let (first, last) = time_range(self)

    when redeemer is {
      Join { member } -> and {
          signed_by(self, member)?,
          (last <= d.join_deadline)?,
          rules.can_join(d, member)?,
          continues_as(
            self,
            own_address,
            own_hash,
            rules.after_join(d, member, last),
          )?,
        }

      Contribute { member } -> {
        let due = rules.deadline(d)
        // On time: the whole range is before the deadline. Late: entirely after.
        let flag = if last <= due {
          1
        } else if first > due {
          2
        } else {
          fail @"validity range straddles the deadline"
        }
        and {
          // Every payment is signed by the member: nothing is pulled.
          signed_by(self, member)?,
          rules.can_contribute(d, member)?,
          (first >= d.opened_ms)?,
          continues_as(
            self,
            own_address,
            own_hash,
            rules.after_contribute(d, member, flag),
          )?,
        }
      }

      Settle -> {
        let (next, payout) = rules.settle_round(d, last)
        expect Some(recipient) = list.at(d.members, d.round)
        and {
          rules.all_joined(d)?,
          (!rules.is_finished(d))?,
          // Anyone may settle: at once if everyone paid, otherwise after
          // deadline + grace, when the default rules apply.
          or {
            rules.all_paid(d),
            first >= rules.deadline(d) + d.grace_ms,
          }?,
          // The pot can only go to this round's recipient...
          sent_to(self, recipient.pkh, payout)?,
          // ...and the circle keeps exactly what the next datum accounts for.
          continues_as(self, own_address, own_hash, next)?,
        }
      }

      Close -> and {
          or {
            rules.is_finished(d),
            // Cancel: the circle never filled up and joining has closed.
            and {
              !rules.all_joined(d),
              first > d.join_deadline,
            },
          }?,
          // The circle ends for good: its token is burned.
          (assets.flatten(self.mint) == [(own_hash, circle_token_name, -1)])?,
          // Every member gets their remaining deposit back...
          list.all(d.members, fn(m) { sent_to(self, m.pkh, m.deposit) })?,
          // ...and the organiser the pool and the anchor. Contributions are
          // always zero here (paid out at settlement; none before everyone joined).
          sent_to(self, d.organiser, d.pool + anchor)?,
        }
    }
  }

  else(_) {
    fail
  }
}

/// The token plus exactly `lovelace`, nothing else.
fn exact_value(lovelace: Int, policy: ScriptHash) -> Assets {
  assets.from_lovelace(lovelace) |> assets.add(policy, circle_token_name, 1)
}

/// Exactly one output back at the circle address, holding exactly the next
/// datum and exactly the lovelace it accounts for, plus the token.
fn continues_as(
  self: Transaction,
  own_address: Address,
  own_hash: ScriptHash,
  next: CircleDatum,
) -> Bool {
  expect [out] = list.filter(
    self.outputs,
    fn(o) { o.address.payment_credential == Script(own_hash) },
  )
  expect InlineDatum(raw) = out.datum
  expect new_d: CircleDatum = raw
  and {
    out.address == own_address,
    new_d == next,
    out.value == exact_value(rules.holdings(next), own_hash),
    // Nothing is minted or burned while the circle continues.
    assets.flatten(self.mint) == [],
  }
}

/// A finite validity range of at most 5 minutes: (lower, upper) in POSIX ms.
fn time_range(self: Transaction) -> (Int, Int) {
  expect  
      Interval {
        lower_bound: IntervalBound { bound_type: Finite(first), .. },
        upper_bound: IntervalBound { bound_type: Finite(last), .. },
      }
    = self.validity_range
  expect first <= last && last - first <= max_range_ms
  (first, last)
}

fn signed_by(self: Transaction, pkh: VerificationKeyHash) -> Bool {
  list.has(self.extra_signatories, pkh)
}

/// The outputs pay the wallet `pkh` at least `amount` lovelace in total.
fn sent_to(self: Transaction, pkh: VerificationKeyHash, amount: Int) -> Bool {
  if amount <= 0 {
    True
  } else {
    list.foldl(
      self.outputs,
      0,
      fn(o, sum) {
        if o.address.payment_credential == VerificationKey(pkh) {
          sum + assets.lovelace_of(o.value)
        } else {
          sum
        }
      },
    ) >= amount
  }
}
