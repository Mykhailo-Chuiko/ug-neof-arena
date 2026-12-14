-- UG NEOF ARENA · pre-launch reset
-- Keeps user accounts, roles, profiles, tournaments, registrations, matches and premium memberships.
-- Resets virtual currency and temporary game/event progress before public launch.

CREATE TABLE IF NOT EXISTS wallet_balances (
  user_id INTEGER PRIMARY KEY,
  balance INTEGER NOT NULL DEFAULT 0 CHECK(balance >= 0),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS wallet_transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  amount INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  type TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
UPDATE wallet_balances SET balance = 0, updated_at = CURRENT_TIMESTAMP;
DELETE FROM wallet_transactions;

CREATE TABLE IF NOT EXISTS minigame_profiles (
  user_id INTEGER PRIMARY KEY,
  level INTEGER NOT NULL DEFAULT 1,
  xp INTEGER NOT NULL DEFAULT 0,
  total_xp INTEGER NOT NULL DEFAULT 0,
  games_played INTEGER NOT NULL DEFAULT 0,
  wins INTEGER NOT NULL DEFAULT 0,
  losses INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
UPDATE minigame_profiles
SET level=1, xp=0, total_xp=0, games_played=0, wins=0, losses=0, updated_at=CURRENT_TIMESTAMP;
CREATE TABLE IF NOT EXISTS minigame_guess_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  secret_number INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  guess_history TEXT NOT NULL DEFAULT '[]',
  stake INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at TEXT
);
DELETE FROM minigame_guess_sessions;

-- Clear any unfinished or historical UG Mines rounds.
DELETE FROM minigame_mines_sessions;

CREATE TABLE IF NOT EXISTS minigame_slots_state (
  user_id INTEGER PRIMARY KEY,
  free_spins INTEGER NOT NULL DEFAULT 0,
  bonus_stake INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
UPDATE minigame_slots_state SET free_spins=0, bonus_stake=0, updated_at=CURRENT_TIMESTAMP;

CREATE TABLE IF NOT EXISTS fortune_wheel_state (user_id INTEGER PRIMARY KEY, last_free_at TEXT);
CREATE TABLE IF NOT EXISTS fortune_wheel_spins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  prize_index INTEGER NOT NULL,
  prize_name TEXT NOT NULL,
  spin_type TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
DELETE FROM fortune_wheel_state;
DELETE FROM fortune_wheel_spins;

CREATE TABLE IF NOT EXISTS advent_claims (
  user_id INTEGER NOT NULL,
  day INTEGER NOT NULL,
  reward_amount INTEGER NOT NULL DEFAULT 0,
  recovered INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(user_id,day)
);
CREATE TABLE IF NOT EXISTS advent_user_state (
  user_id INTEGER PRIMARY KEY,
  free_recovery_used INTEGER NOT NULL DEFAULT 0,
  paid_recoveries INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS advent_activity (
  user_id INTEGER NOT NULL,
  activity TEXT NOT NULL,
  total INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(user_id,activity)
);
CREATE TABLE IF NOT EXISTS advent_task_assignments (
  user_id INTEGER NOT NULL,
  day INTEGER NOT NULL,
  tasks_json TEXT NOT NULL,
  baselines_json TEXT NOT NULL,
  completed_task TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(user_id,day)
);
DELETE FROM advent_claims;
DELETE FROM advent_user_state;
DELETE FROM advent_activity;
DELETE FROM advent_task_assignments;

-- Reset daily premium roulette timers and temporary effects, but retain paid premium access.
CREATE TABLE IF NOT EXISTS premium_daily_spin_state (user_id INTEGER PRIMARY KEY, last_spin_at TEXT);
CREATE TABLE IF NOT EXISTS premium_effects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  effect TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'roulette',
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS premium_roulette_spins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  prize_id TEXT NOT NULL,
  prize_label TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
DELETE FROM premium_daily_spin_state;
DELETE FROM premium_effects;
DELETE FROM premium_roulette_spins;
