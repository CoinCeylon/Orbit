//// The circle's rules as plain functions on the datum.
////
//// Why a separate module: these functions do not look at transactions at all,
//// only at "state before -> state after". That makes the money rules easy to
//// read and to unit-test on their own. The validator (validators/circle.ak)
//// then only has to check that a transaction matches what these functions say.

use aiken/collection/list
use aiken/crypto.{VerificationKeyHash}
use aiken/math
use orbit/types.{CircleDatum, Member}

// ## Creating a circle

/// A brand-new circle must start clean: at least 2 distinct members, nobody
/// joined or paid yet, no history, round 0. Otherwise an organiser could
/// create a circle where someone "already paid" or "already defaulted".
pub fn is_valid_new_circle(d: CircleDatum) -> Bool {
  let pkhs = list.map(d.members, fn(m) { m.pkh })
  and {
    list.length(d.members) >= 2,
    // No duplicate members (each key appears once in the payout order).
    list.length(list.unique(pkhs)) == list.length(pkhs),
    d.contribution > 0,
    d.round_length > 0,
    d.current_round == 0,
    list.all(d.members, fn(m) { m == fresh_member(m.pkh) }),
  }
}

/// The state of a member who has been invited but has not joined yet.
pub fn fresh_member(pkh: VerificationKeyHash) -> Member {
  Member { pkh, joined: False, paid: False, deposit_left: 0, missed: 0, defaults: 0 }
}

// ## Looking things up

pub fn find_member(d: CircleDatum, pkh: VerificationKeyHash) -> Option<Member> {
  list.find(d.members, fn(m) { m.pkh == pkh })
}

pub fn all_joined(d: CircleDatum) -> Bool {
  list.all(d.members, fn(m) { m.joined })
}

pub fn all_paid(d: CircleDatum) -> Bool {
  list.all(d.members, fn(m) { m.paid })
}

/// True once every round has been paid out.
pub fn is_finished(d: CircleDatum) -> Bool {
  d.current_round >= list.length(d.members)
}

/// Round r is open from start + r*length until start + (r+1)*length.
pub fn round_deadline(d: CircleDatum) -> Int {
  d.start_time + ( d.current_round + 1 ) * d.round_length
}

/// Apply `f` to the member with key `pkh`, leave everyone else unchanged.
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

/// An invited member who has not joined yet may join.
pub fn can_join(d: CircleDatum, pkh: VerificationKeyHash) -> Bool {
  when find_member(d, pkh) is {
    Some(m) -> !m.joined
    None -> False
  }
}

/// Joining locks a deposit equal to one contribution.
pub fn after_join(d: CircleDatum, pkh: VerificationKeyHash) -> CircleDatum {
  update_member(
    d,
    pkh,
    fn(m) { Member { ..m, joined: True, deposit_left: d.contribution } },
  )
}

// ## Contribute

/// Contributions only start once the circle is full, only while rounds are
/// left, and each member pays at most once per round.
pub fn can_contribute(d: CircleDatum, pkh: VerificationKeyHash) -> Bool {
  when find_member(d, pkh) is {
    Some(m) -> and {
        all_joined(d),
        !is_finished(d),
        !m.paid,
      }
    None -> False
  }
}

pub fn after_contribute(d: CircleDatum, pkh: VerificationKeyHash) -> CircleDatum {
  update_member(d, pkh, fn(m) { Member { ..m, paid: True } })
}

// ## Payout (this is where the default rules live)

/// Settle the current round. Returns the new datum and how many lovelace the
/// recipient (members[current_round]) must receive.
///
/// Step 1, for every member who did NOT pay this round:
///   - their deposit covers the missed contribution (as much as is left), so
///     the recipient still gets a full pot;
///   - `missed` goes up by one;
///   - if their own turn is still to come (or is now) and the deposit covered
///     the whole amount, this is NOT a default: step 2 refills the deposit from
///     their own pot, so in the end they paid for their own miss.
///     Otherwise (their turn already passed, or the deposit was not enough)
///     `defaults` goes up by one.
///
/// Step 2: the recipient's deposit is topped back up to one contribution out of
/// their own pot. This is how "skipped before your turn" is deducted later.
///
/// Every member's `paid` flag is reset for the next round.
pub fn settle_round(d: CircleDatum) -> (CircleDatum, Int) {
  let round = d.current_round
  let c = d.contribution

  // Step 1: charge missed payments to deposits.
  let settled =
    list.indexed_map(d.members, fn(i, m) { settle_member(m, i, round, c) })
  let members = list.map(settled, fn(pair) { pair.1st })
  let shortfall = list.foldl(settled, 0, fn(pair, total) { total + pair.2nd })
  let pot = list.length(members) * c - shortfall

  // Step 2: refill the recipient's deposit from their own pot.
  expect Some(recipient) = list.at(members, round)
  let refill = math.min(c - recipient.deposit_left, pot)
  let members =
    list.indexed_map(
      members,
      fn(i, m) {
        if i == round {
          Member { ..m, deposit_left: m.deposit_left + refill }
        } else {
          m
        }
      },
    )

  (CircleDatum { ..d, members: members, current_round: round + 1 }, pot - refill)
}

/// One member at payout time. Returns (updated member, uncovered amount).
fn settle_member(m: Member, index: Int, round: Int, c: Int) -> (Member, Int) {
  if m.paid {
    (Member { ..m, paid: False }, 0)
  } else {
    let covered = math.min(c, m.deposit_left)
    let uncovered = c - covered
    // Recovered later = their turn is now or still ahead AND the deposit paid
    // it all. Then their own pot will pay the deposit back (step 2).
    let recovered_later = index >= round && uncovered == 0
    let new_defaults =
      if recovered_later {
        m.defaults
      } else {
        m.defaults + 1
      }
    (
      Member {
        ..m,
        paid: False,
        deposit_left: m.deposit_left - covered,
        missed: m.missed + 1,
        defaults: new_defaults,
      },
      uncovered,
    )
  }
}
