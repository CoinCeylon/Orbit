//// Data types for Orbit Original.
////
//// The whole state of one savings circle lives in ONE output at the circle
//// script address. That output holds all the money (a small anchor, the
//// protection pool, every member's deposit and this round's contributions),
//// one circle token (so the real circle can always be found) and the
//// CircleDatum below as an inline datum.

use aiken/crypto.{VerificationKeyHash}

/// One member's state inside a circle.
pub type Member {
  /// The member's wallet key hash. Only this key can join or pay for them.
  pkh: VerificationKeyHash,
  /// True once they have locked their deposit.
  joined: Bool,
  /// This round: 0 = not paid yet, 1 = paid on time, 2 = paid late.
  paid: Int,
  /// Lovelace of their deposit still held by the circle (starts at C).
  deposit: Int,
  /// Lovelace they owe: covered for them before their turn, taken from their payout.
  debt: Int,
  /// Rounds they did not pay at all.
  missed: Int,
  /// Rounds they paid after the deadline.
  late: Int,
  /// Missed after their turn, or still owing after their turn.
  defaulted: Bool,
}

/// The state of a circle (the inline datum of the circle output).
pub type CircleDatum {
  /// Seeds the pool, signs the payout order, and gets the pool back at the end.
  organiser: VerificationKeyHash,
  /// All members in payout order: members[0] receives the pot in round 0, ...
  members: List<Member>,
  /// Lovelace each member pays every round. The deposit is the same amount.
  contribution: Int,
  /// The protection pool, in lovelace.
  pool: Int,
  /// POSIX ms. Joining must happen before this; after it an unfilled circle can be cancelled.
  join_deadline: Int,
  /// POSIX ms when the current round opened (0 until everyone has joined).
  opened_ms: Int,
  /// How long members have to pay on time, from opened_ms.
  window_ms: Int,
  /// Extra wait after the deadline before anyone may settle a round with missing payments.
  grace_ms: Int,
  /// The round being collected now (0-based). Equals the member count when finished.
  round: Int,
  /// Total lovelace that neither deposits nor the pool could cover (reduced pots).
  shortfall: Int,
}

/// What a transaction does with the circle output (the spend redeemer).
pub type CircleAction {
  Join { member: VerificationKeyHash }
  Contribute { member: VerificationKeyHash }
  Settle
  Close
}

/// What a transaction does with the circle token (the mint redeemer).
pub type MintAction {
  CreateCircle
  BurnCircle
}

/// Asset name of the circle token. Its policy id is the circle script hash.
pub const circle_token_name: ByteArray = "ORBIT_CIRCLE"

/// Lovelace the organiser leaves in the circle output so it always meets the
/// ledger's minimum-ADA rule, even when every deposit and the pool are empty.
/// Returned to the organiser at close.
pub const anchor: Int = 5_000_000

/// Settlement fee: pot / fee_divisor goes to the pool (1%).
pub const fee_divisor: Int = 100

/// Longest validity range accepted (5 minutes), so nobody can stretch time.
pub const max_range_ms: Int = 300_000
