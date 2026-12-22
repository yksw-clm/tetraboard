CREATE TABLE premium_cancellations (
  subscription_id TEXT PRIMARY KEY,
  stripe_customer_id TEXT NOT NULL,
  invoice_id TEXT,
  reason TEXT NOT NULL CHECK (reason IN ('duplicate', 'orphan'))
) STRICT, WITHOUT ROWID;

CREATE INDEX premium_cancellations_customer ON premium_cancellations(stripe_customer_id);
