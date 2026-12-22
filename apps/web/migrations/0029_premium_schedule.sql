ALTER TABLE premium_subscriptions ADD COLUMN scheduled_plan TEXT
  CHECK (scheduled_plan IN ('month', 'year', 'unknown'));
