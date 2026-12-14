CREATE TABLE IF NOT EXISTS orbit_user (
  id text PRIMARY KEY,
  name text NOT NULL,
  email text UNIQUE NOT NULL,
  email_verified boolean NOT NULL DEFAULT false,
  image text,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'admin')),
  two_factor_enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS session (
  id text PRIMARY KEY,
  expires_at timestamptz NOT NULL,
  token text UNIQUE NOT NULL,
  ip_address text,
  user_agent text,
  user_id text NOT NULL REFERENCES orbit_user(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS session_user_idx ON session(user_id);
CREATE TABLE IF NOT EXISTS account (
  id text PRIMARY KEY,
  account_id text NOT NULL,
  provider_id text NOT NULL,
  user_id text NOT NULL REFERENCES orbit_user(id) ON DELETE CASCADE,
  access_token text,
  refresh_token text,
  id_token text,
  access_token_expires_at timestamptz,
  refresh_token_expires_at timestamptz,
  scope text,
  password text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(provider_id, account_id)
);
CREATE TABLE IF NOT EXISTS verification (
  id text PRIMARY KEY,
  identifier text NOT NULL,
  value text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS verification_identifier ON verification(identifier);
CREATE TABLE IF NOT EXISTS two_factor (
  id text PRIMARY KEY,
  secret text NOT NULL,
  backup_codes text NOT NULL,
  user_id text NOT NULL UNIQUE REFERENCES orbit_user(id) ON DELETE CASCADE,
  verified boolean NOT NULL DEFAULT true,
  failed_verification_count integer DEFAULT 0,
  locked_until timestamptz
);
CREATE TABLE IF NOT EXISTS auth_rate_limit (
  id text PRIMARY KEY, key text NOT NULL UNIQUE, count integer NOT NULL, last_request bigint NOT NULL
);
CREATE TABLE IF NOT EXISTS terms (
  version integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title text NOT NULL,
  body text NOT NULL,
  created_by text REFERENCES orbit_user(id),
  published_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS terms_acceptance (
  user_id text NOT NULL REFERENCES orbit_user(id),
  version integer NOT NULL REFERENCES terms(version),
  accepted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, version)
);
CREATE TABLE IF NOT EXISTS site_content (
  slug text PRIMARY KEY,
  title text NOT NULL,
  video_id text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS circle (
  id text PRIMARY KEY,
  owner_id text NOT NULL REFERENCES orbit_user(id),
  name text NOT NULL,
  state text NOT NULL CHECK (state IN ('draft', 'active', 'closed')),
  reserve integer NOT NULL DEFAULT 0 CHECK (reserve BETWEEN 0 AND 10000),
  returned_reserve integer NOT NULL DEFAULT 0 CHECK (returned_reserve >= 0),
  reserve_funder integer NOT NULL CHECK (reserve_funder BETWEEN 1 AND 10),
  current_round integer NOT NULL DEFAULT 1 CHECK (current_round BETWEEN 1 AND 10),
  duration_hours integer NOT NULL CHECK (duration_hours BETWEEN 1 AND 720),
  grace_hours integer NOT NULL CHECK (grace_hours BETWEEN 0 AND 168),
  sample boolean NOT NULL DEFAULT false,
  agreement jsonb NOT NULL,
  agreement_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS member (
  circle_id text NOT NULL REFERENCES circle(id),
  slot integer NOT NULL CHECK (slot BETWEEN 1 AND 10),
  user_id text REFERENCES orbit_user(id),
  alias text NOT NULL,
  accepted_hash text NOT NULL,
  terms_version integer NOT NULL REFERENCES terms(version),
  accepted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (circle_id, slot),
  UNIQUE(circle_id, user_id)
);
CREATE INDEX IF NOT EXISTS member_user ON member(user_id);
CREATE TABLE IF NOT EXISTS invite (
  circle_id text NOT NULL REFERENCES circle(id),
  slot integer NOT NULL CONSTRAINT invite_slot_range CHECK (slot BETWEEN 1 AND 10),
  token_digest text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  redeemed_at timestamptz,
  PRIMARY KEY (circle_id, slot)
);
CREATE TABLE IF NOT EXISTS round (
  circle_id text NOT NULL REFERENCES circle(id),
  number integer NOT NULL CHECK (number BETWEEN 1 AND 10),
  opened_at timestamptz NOT NULL,
  due_at timestamptz NOT NULL,
  grace_until timestamptz NOT NULL,
  settled_at timestamptz,
  reserve_draw integer NOT NULL DEFAULT 0 CHECK (reserve_draw >= 0),
  CHECK (opened_at <= due_at AND due_at <= grace_until),
  PRIMARY KEY (circle_id, number)
);
CREATE TABLE IF NOT EXISTS contribution (
  circle_id text NOT NULL,
  round_number integer NOT NULL,
  slot integer NOT NULL,
  amount integer NOT NULL CHECK (amount = 5),
  timing text NOT NULL CHECK (timing IN ('on_time', 'late', 'covered')),
  recorded_at timestamptz NOT NULL,
  PRIMARY KEY (circle_id, round_number, slot),
  FOREIGN KEY (circle_id, slot) REFERENCES member(circle_id, slot),
  FOREIGN KEY (circle_id, round_number) REFERENCES round(circle_id, number)
);
CREATE TABLE IF NOT EXISTS reserve_funding (
  id text PRIMARY KEY,
  circle_id text NOT NULL REFERENCES circle(id),
  recorded_by text NOT NULL REFERENCES orbit_user(id),
  amount integer NOT NULL CHECK (amount > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS payout (
  circle_id text NOT NULL,
  round_number integer NOT NULL,
  recipient integer NOT NULL,
  amount integer NOT NULL CONSTRAINT payout_amount_range CHECK (amount BETWEEN 0 AND 50),
  settled_at timestamptz NOT NULL,
  PRIMARY KEY (circle_id, round_number),
  FOREIGN KEY (circle_id, recipient) REFERENCES member(circle_id, slot),
  FOREIGN KEY (circle_id, round_number) REFERENCES round(circle_id, number)
);
CREATE TABLE IF NOT EXISTS dispute (
  id text PRIMARY KEY,
  circle_id text NOT NULL REFERENCES circle(id),
  opened_by text NOT NULL REFERENCES orbit_user(id),
  subject text NOT NULL,
  details text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved')),
  resolution text,
  resolved_by text REFERENCES orbit_user(id),
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS demo_receipt (
  id text PRIMARY KEY,
  token_digest text NOT NULL UNIQUE,
  owner_id text NOT NULL REFERENCES orbit_user(id),
  circle_id text NOT NULL,
  round_number integer NOT NULL,
  slot integer NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (circle_id, round_number, slot) REFERENCES contribution(circle_id, round_number, slot)
);
CREATE TABLE IF NOT EXISTS audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id text REFERENCES orbit_user(id),
  action text NOT NULL,
  target_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS wallet_link (
  user_id text PRIMARY KEY REFERENCES orbit_user(id) ON DELETE CASCADE,
  cardano_address text UNIQUE NOT NULL,
  linked_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS wallet_challenge (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES orbit_user(id) ON DELETE CASCADE,
  address text NOT NULL,
  payload text NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz
);

-- Orbit Original practice rules: every member's deposit, debt and default
-- status, and the circle's recorded shortfall. Idempotent, so databases made
-- by an earlier version are upgraded in place.
ALTER TABLE member ADD COLUMN IF NOT EXISTS deposit integer NOT NULL DEFAULT 5 CHECK (deposit BETWEEN 0 AND 5);
ALTER TABLE member ADD COLUMN IF NOT EXISTS debt integer NOT NULL DEFAULT 0 CHECK (debt >= 0);
ALTER TABLE member ADD COLUMN IF NOT EXISTS missed integer NOT NULL DEFAULT 0 CHECK (missed >= 0);
ALTER TABLE member ADD COLUMN IF NOT EXISTS defaulted boolean NOT NULL DEFAULT false;
ALTER TABLE circle ADD COLUMN IF NOT EXISTS shortfall integer NOT NULL DEFAULT 0 CHECK (shortfall >= 0);
-- Payouts are no longer always 50 tADA (fee, debt deduction, reduced pot).
ALTER TABLE payout DROP CONSTRAINT IF EXISTS payout_amount_check;
-- The organiser may now sit in any slot, so slot 1 can be invited too.
ALTER TABLE invite DROP CONSTRAINT IF EXISTS invite_slot_check;
