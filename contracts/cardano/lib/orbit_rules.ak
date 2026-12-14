use aiken/collection/list

pub const size = 10

pub const contribution = 5_000_000

pub const pot = 50_000_000

/// v2: how long after the deadline + grace a stuck round must wait before
/// anyone may abort the circle (7 days). Long enough for a late payer or a
/// reserve top-up; short enough that money is not locked forever.
pub const abort_window_ms = 604_800_000

pub fn blank_slots() -> List<Int> {
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
}

pub fn amount_paid(payments: List<Int>) -> Int {
  list.count(payments, fn(payment) { payment > 0 }) * contribution
}

pub fn minimum_reserve(round: Int) -> Int {
  contribution * round * ( size - round )
}

pub fn covered_amount(
  round: Int,
  payments: List<Int>,
  reserve: Int,
) -> Option<Int> {
  let still_waiting = list.drop(payments, round - 1)
  let draw = pot - amount_paid(payments)
  if list.has(still_waiting, 0) || reserve - draw < minimum_reserve(round) {
    None
  } else {
    Some(draw)
  }
}

test round_nine_pauses_when_recipient_misses() {
  covered_amount(9, [1, 1, 1, 1, 1, 1, 1, 1, 0, 1], 50_000_000) == None
}

test earlier_recipient_can_use_funded_reserve() {
  covered_amount(9, [0, 1, 1, 1, 1, 1, 1, 1, 1, 1], 50_000_000) == Some(
    5_000_000,
  )
}

test reserve_floor_applies_even_with_full_pot() {
  covered_amount(1, [1, 1, 1, 1, 1, 1, 1, 1, 1, 1], 40_000_000) == None
}

test final_round_uses_cover_without_future_reserve() {
  covered_amount(10, [0, 0, 1, 1, 1, 1, 1, 1, 1, 2], 10_000_000) == Some(
    10_000_000,
  )
}
