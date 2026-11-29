CREATE DATABASE IF NOT EXISTS interviewshield CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE interviewshield;

CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('recruiter','candidate') NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS question_categories (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS questions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  category_id BIGINT UNSIGNED NOT NULL,
  question_text TEXT NOT NULL,
  question_type ENUM('text','spoken') NOT NULL DEFAULT 'text',
  difficulty ENUM('easy','medium','hard') NOT NULL DEFAULT 'medium',
  expected_answer TEXT NOT NULL,
  marks INT NOT NULL DEFAULT 5,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  CONSTRAINT fk_questions_category FOREIGN KEY (category_id) REFERENCES question_categories(id)
);

CREATE TABLE IF NOT EXISTS question_keywords (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  question_id BIGINT UNSIGNED NOT NULL,
  keyword VARCHAR(120) NOT NULL,
  weight DECIMAL(5,2) NOT NULL DEFAULT 1.00,
  CONSTRAINT fk_keywords_question FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE,
  UNIQUE KEY uq_question_keyword (question_id, keyword)
);

CREATE TABLE IF NOT EXISTS interview_sessions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  session_code VARCHAR(20) NOT NULL UNIQUE,
  title VARCHAR(180) NOT NULL,
  recruiter_id BIGINT UNSIGNED NOT NULL,
  candidate_id BIGINT UNSIGNED NULL,
  duration_minutes SMALLINT UNSIGNED NOT NULL DEFAULT 30,
  status ENUM('waiting','active','completed','cancelled') NOT NULL DEFAULT 'waiting',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  started_at DATETIME NULL,
  ended_at DATETIME NULL,
  CONSTRAINT fk_sessions_recruiter FOREIGN KEY (recruiter_id) REFERENCES users(id),
  CONSTRAINT fk_sessions_candidate FOREIGN KEY (candidate_id) REFERENCES users(id),
  INDEX idx_sessions_recruiter (recruiter_id, created_at),
  INDEX idx_sessions_candidate (candidate_id)
);

CREATE TABLE IF NOT EXISTS interview_invitation_tokens (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  session_id BIGINT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  created_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at DATETIME NULL,
  revoked_at DATETIME NULL,
  CONSTRAINT fk_invitation_session FOREIGN KEY (session_id) REFERENCES interview_sessions(id) ON DELETE CASCADE,
  CONSTRAINT fk_invitation_creator FOREIGN KEY (created_by) REFERENCES users(id),
  INDEX idx_invitation_session_active (session_id, revoked_at, expires_at)
);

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

CREATE TABLE IF NOT EXISTS session_questions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  session_id BIGINT UNSIGNED NOT NULL,
  question_id BIGINT UNSIGNED NOT NULL,
  question_order SMALLINT UNSIGNED NOT NULL,
  marks INT NOT NULL DEFAULT 5,
  CONSTRAINT fk_sq_session FOREIGN KEY (session_id) REFERENCES interview_sessions(id) ON DELETE CASCADE,
  CONSTRAINT fk_sq_question FOREIGN KEY (question_id) REFERENCES questions(id),
  UNIQUE KEY uq_session_order (session_id, question_order),
  UNIQUE KEY uq_session_question (session_id, question_id)
);

CREATE TABLE IF NOT EXISTS answers (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  session_id BIGINT UNSIGNED NOT NULL,
  session_question_id BIGINT UNSIGNED NOT NULL,
  candidate_id BIGINT UNSIGNED NOT NULL,
  answer_text MEDIUMTEXT NOT NULL,
  recording_ref VARCHAR(500) NULL,
  transcript MEDIUMTEXT NULL,
  submitted_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_answers_session FOREIGN KEY (session_id) REFERENCES interview_sessions(id) ON DELETE CASCADE,
  CONSTRAINT fk_answers_sq FOREIGN KEY (session_question_id) REFERENCES session_questions(id) ON DELETE CASCADE,
  CONSTRAINT fk_answers_candidate FOREIGN KEY (candidate_id) REFERENCES users(id),
  UNIQUE KEY uq_candidate_session_question (candidate_id, session_question_id)
);

CREATE TABLE IF NOT EXISTS answer_evaluations (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  answer_id BIGINT UNSIGNED NOT NULL UNIQUE,
  matched_keywords JSON NULL,
  score DECIMAL(6,2) NOT NULL DEFAULT 0,
  max_score DECIMAL(6,2) NOT NULL DEFAULT 5,
  explanation TEXT NULL,
  evaluated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_evaluations_answer FOREIGN KEY (answer_id) REFERENCES answers(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS monitoring_events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  session_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  event_type VARCHAR(80) NOT NULL,
  severity ENUM('low','medium','high') NOT NULL DEFAULT 'low',
  details JSON NULL,
  occurred_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_events_session FOREIGN KEY (session_id) REFERENCES interview_sessions(id) ON DELETE CASCADE,
  CONSTRAINT fk_events_user FOREIGN KEY (user_id) REFERENCES users(id),
  INDEX idx_events_session_time (session_id, occurred_at),
  INDEX idx_events_type (event_type)
);
