//// The circle's rules as plain functions on the datum: "state before ->
//// state after". They never look at a transaction, which makes the money
//// rules easy to read and test. The validator (validators/circle.ak) checks
//// that a transaction matches exactly what these functions say.

use aiken/collection/list
use aiken/crypto.{VerificationKeyHash}
use aiken/math
use orbit/types.{CircleDatum, Member, anchor, fee_divisor}

// ## Money held

/// The exact lovelace the circle output must hold for datum `d`:
/// anchor + pool + every deposit + this round's contributions.
/// Checked on every transaction, so the money and the record never disagree.
pub fn holdings(d: CircleDatum) -> Int {
  anchor + d.pool + list.foldl(
    d.members,
    0,
    fn(m, sum) {
      sum + m.deposit + if m.paid > 0 {
        d.contribution
      } else {
        0
      }
    },
  )
}

// ## Creating a circle

pub fn fresh_member(pkh: VerificationKeyHash) -> Member {
  Member {
    pkh,
    joined: False,
    paid: 0,
    deposit: 0,
    debt: 0,
    missed: 0,
    late: 0,
    defaulted: False,
  }
}

/// A new circle must start clean, so nobody can be created "already paid",
/// "already in debt" or "already defaulted".
pub fn is_valid_new_circle(d: CircleDatum) -> Bool {
  let pkhs = list.map(d.members, fn(m) { m.pkh })
  and {
    list.length(d.members) >= 2,
    // Each key once; the organiser is not a member (keeps refunds unambiguous).
    list.length(list.unique(pkhs)) == list.length(pkhs),
    !list.has(pkhs, d.organiser),
    // At least 1 tADA so every payout can meet the minimum-ADA rule.
    d.contribution >= 1_000_000,
    d.pool >= 0,
    d.window_ms >= 60_000,
    d.grace_ms >= 0,
    d.round == 0,
    d.opened_ms == 0,
    d.shortfall == 0,
    list.all(d.members, fn(m) { m == fresh_member(m.pkh) }),
  }
}

// ## Looking things up

pub fn find_member(d: CircleDatum, pkh: VerificationKeyHash) -> Option<Member> {
  list.find(d.members, fn(m) { m.pkh == pkh })
}

pub fn all_joined(d: CircleDatum) -> Bool {
  list.all(d.members, fn(m) { m.joined })
}

pub fn all_paid(d: CircleDatum) -> Bool {
  list.all(d.members, fn(m) { m.paid > 0 })
}

pub fn is_finished(d: CircleDatum) -> Bool {
  d.round >= list.length(d.members)
}

/// End of the on-time window for the current round.
pub fn deadline(d: CircleDatum) -> Int {
  d.opened_ms + d.window_ms
}

fn update_member(
  d: CircleDatum,
  pkh: VerificationKeyHash,
  f: fn(Member) -> Member,
) -> CircleDatum {
  CircleDatum {
    ..d,
    members: list.map(
      d.members,
      fn(m) {
        if m.pkh == pkh {
          f(m)
        } else {
          m
        }
      },
    ),
  }
}

// ## Join

pub fn can_join(d: CircleDatum, pkh: VerificationKeyHash) -> Bool {
  when find_member(d, pkh) is {
    Some(m) -> !m.joined
    None -> False
  }
}

/// Joining locks a deposit of one contribution. The join that completes the
/// circle opens round 0 at that transaction's upper time bound `now`.
pub fn after_join(
  d: CircleDatum,
  pkh: VerificationKeyHash,
  now: Int,
) -> CircleDatum {
  let joined = update_member(
    d,
    pkh,
    fn(m) { Member { ..m, joined: True, deposit: d.contribution } },
  )
  if all_joined(joined) {
    CircleDatum { ..joined, opened_ms: now }
  } else {
    joined
  }
}

// ## Contribute

pub fn can_contribute(d: CircleDatum, pkh: VerificationKeyHash) -> Bool {
  when find_member(d, pkh) is {
    Some(m) -> and {
        all_joined(d),
        !is_finished(d),
        m.paid == 0,
      }
    None -> False
  }
}

/// `flag` is 1 (on time) or 2 (late); late payments are counted.
pub fn after_contribute(
  d: CircleDatum,
  pkh: VerificationKeyHash,
  flag: Int,
) -> CircleDatum {
  update_member(
    d,
    pkh,
    fn(m) {
      Member {
        ..m,
        paid: flag,
        late: if flag == 2 {
          m.late + 1
        } else {
          m.late
        },
      }
    },
  )
}

// ## Settle (all the default rules live here)

/// Settle the current round. Returns the next datum and the lovelace the
/// recipient (members[round]) must receive. `now` (the settle transaction's
/// upper time bound) opens the next round.
///
/// This function has no failure case once the circle is full and unfinished:
/// whatever members did or did not pay, it produces a valid next state. That
/// is what guarantees a circle can never get stuck.
///
/// Step 1, every member who did not pay this round:
///   - their deposit covers what it can, then the pool covers what it can;
///   - not had their turn yet (index >= round): the covered amount becomes
///     their debt, to be taken from their own payout (step 3);
///   - already had their turn (index < round): marked defaulted;
///   - whatever neither could cover is a shortfall: the pot is reduced.
/// Step 2: 1% of the pot goes to the pool as a fee.
/// Step 3: the recipient's debt is deducted from their payout: first it
///   refills their deposit, the rest repays the pool. Debt they still owe
///   after their own turn marks them defaulted.
pub fn settle_round(d: CircleDatum, now: Int) -> (CircleDatum, Int) {
  let round = d.round
  let c = d.contribution
  let n = list.length(d.members)

  // Step 1, walking the members in order so the pool is shared fairly.
  let (_, members_rev, pool, uncovered) = list.foldl(
    d.members,
    (0, [], d.pool, 0),
    fn(m, acc) {
      let (i, done, pool_left, short) = acc
      let (m2, pool2, unc) = settle_member(m, i, round, c, pool_left)
      (i + 1, [m2, ..done], pool2, short + unc)
    },
  )
  let members = list.reverse(members_rev)

  // Step 2.
  let pot = n * c - uncovered
  let fee = pot / fee_divisor

  // Step 3.
  expect Some(recipient) = list.at(members, round)
  let deduction = math.min(recipient.debt, pot - fee)
  let refill = math.min(c - recipient.deposit, deduction)
  let still_owed = recipient.debt - deduction
  let members = list.indexed_map(
    members,
    fn(i, m) {
      if i == round {
        Member {
          ..m,
          deposit: m.deposit + refill,
          debt: still_owed,
          defaulted: m.defaulted || still_owed > 0,
        }
      } else {
        m
      }
    },
  )

  (
    CircleDatum {
      ..d,
      members,
      pool: pool + fee + deduction - refill,
      round: round + 1,
      opened_ms: now,
      shortfall: d.shortfall + uncovered,
    },
    pot - fee - deduction,
  )
}

/// One member at settlement. Returns (member, pool left, uncovered amount).
fn settle_member(
  m: Member,
  index: Int,
  round: Int,
  c: Int,
  pool: Int,
) -> (Member, Int, Int) {
  if m.paid > 0 {
    (Member { ..m, paid: 0 }, pool, 0)
  } else {
    let from_deposit = math.min(c, m.deposit)
    let from_pool = math.min(c - from_deposit, pool)
    let uncovered = c - from_deposit - from_pool
    let turn_still_ahead = index >= round
    (
      Member {
        ..m,
        paid: 0,
        deposit: m.deposit - from_deposit,
        debt: if turn_still_ahead {
          m.debt + from_deposit + from_pool
        } else {
          m.debt
        },
        missed: m.missed + 1,
        defaulted: m.defaulted || !turn_still_ahead,
      },
      pool - from_pool,
      uncovered,
    )
  }
}

// ## Close

/// A finished circle, or one that never filled up by its join deadline, can be
/// closed (the time part of "never filled" is checked by the validator).
pub fn can_close(d: CircleDatum) -> Bool {
  is_finished(d) || !all_joined(d)
}
