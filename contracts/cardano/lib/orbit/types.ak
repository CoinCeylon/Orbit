//// Data types shared by the Orbit circle validator.
////
//// The whole state of one savings circle lives in ONE UTxO at the circle
//// script address. That UTxO holds the money (deposits + this round's
//// contributions), one Circle NFT (so we can always find the "real" circle),
//// and the CircleDatum below as an inline datum.

use aiken/crypto.{VerificationKeyHash}

/// One member's state inside a circle.
pub type Member {
  /// The member's wallet key hash. Only this key can join/contribute for them.
  pkh: VerificationKeyHash,
  /// True once they have locked their deposit.
  joined: Bool,
  /// True if they have paid the CURRENT round. Reset to False at every payout.
  paid: Bool,
  /// How much of their deposit (in lovelace) is still held by the circle.
  /// Starts equal to one contribution; shrinks when it covers a missed payment.
  deposit_left: Int,
  /// Total rounds this member did not pay on time (for the reputation record).
  missed: Int,
  /// Missed payments that were NOT paid back from the member's own pot,
  /// i.e. someone else's money (or nobody) covered it. Lenders care about this.
  defaults: Int,
}

/// The state of a circle, stored as the inline datum of the circle UTxO.
pub type CircleDatum {
  /// All members, in payout order: members[0] receives the pot in round 0, ...
  members: List<Member>,
  /// Lovelace each member pays every round. The deposit is the same amount.
  contribution: Int,
  /// Length of one round in milliseconds (2-3 minutes for the demo).
  round_length: Int,
  /// POSIX time (ms) when round 0 starts. Everyone must join before this.
  start_time: Int,
  /// Index of the round being collected now (0-based). Equals the number of
  /// members once every round has been paid out.
  current_round: Int,
}

/// What a transaction wants to do with the circle UTxO (the spend redeemer).
pub type CircleAction {
  /// `member` locks their deposit.
  Join { member: VerificationKeyHash }
  /// `member` pays this round's contribution.
  Contribute { member: VerificationKeyHash }
  /// Send this round's pot to this round's recipient and move to the next round.
  Payout
  /// Return the remaining deposits and burn the Circle NFT.
  Close
}

/// What a transaction wants to do with the Circle NFT (the mint redeemer).
pub type MintAction {
  CreateCircle
  BurnCircle
}

/// Asset name of the Circle NFT. Its policy id is the circle script hash,
/// so each circle has its own unique NFT.
pub const circle_token_name: ByteArray = "ORBIT_CIRCLE"
