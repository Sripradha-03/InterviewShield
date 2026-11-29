USE interviewshield;

CREATE TABLE IF NOT EXISTS identity_verification_reviews (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  session_id BIGINT UNSIGNED NOT NULL,
  candidate_id BIGINT UNSIGNED NOT NULL,
  reviewer_id BIGINT UNSIGNED NULL,
  status VARCHAR(60) NOT NULL,
  reason TEXT NULL,
  similarity DECIMAL(10,8) NULL,
  threshold DECIMAL(10,8) NULL,
  threshold_status VARCHAR(40) NULL,
  model_version VARCHAR(120) NULL,
  checked_at DATETIME NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_identity_review_session FOREIGN KEY (session_id) REFERENCES interview_sessions(id) ON DELETE CASCADE,
  CONSTRAINT fk_identity_review_candidate FOREIGN KEY (candidate_id) REFERENCES users(id),
  CONSTRAINT fk_identity_review_reviewer FOREIGN KEY (reviewer_id) REFERENCES users(id),
  UNIQUE KEY uq_identity_review_session (session_id),
  INDEX idx_identity_review_candidate (candidate_id)
);
