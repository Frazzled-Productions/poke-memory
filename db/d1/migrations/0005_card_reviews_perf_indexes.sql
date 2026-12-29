-- Performance indexes on card_reviews for hourly push due-card queries
-- (getPushDueCards filters by user_id, due_date <= today, hidden_since IS NULL)
-- and incremental sync pulls (pullSession with sinceUpdatedAt filter).
CREATE INDEX IF NOT EXISTS card_reviews_user_due
  ON card_reviews (user_id, due_date)
  WHERE hidden_since IS NULL;

CREATE INDEX IF NOT EXISTS card_reviews_user_updated
  ON card_reviews (user_id, updated_at);
