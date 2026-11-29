USE interviewshield;

CREATE TABLE IF NOT EXISTS identity_reference_photos (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  session_id BIGINT UNSIGNED NOT NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  storage_ref VARCHAR(255) NOT NULL,
  mime_type VARCHAR(40) NOT NULL,
  byte_size INT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_identity_photo_session FOREIGN KEY (session_id) REFERENCES interview_sessions(id) ON DELETE CASCADE,
  CONSTRAINT fk_identity_photo_creator FOREIGN KEY (created_by) REFERENCES users(id),
  UNIQUE KEY uq_identity_photo_session (session_id),
  INDEX idx_identity_photo_creator (created_by)
);
