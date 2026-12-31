-- UCC Desk — MySQL initialization script.
-- Runs only once, when the MySQL data directory is empty (first container start).
-- Existing data is preserved across container recreations; nothing is dropped.
-- Tables are created with IF NOT EXISTS so re-running is harmless.

CREATE DATABASE IF NOT EXISTS uccdesk
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

USE uccdesk;

CREATE TABLE IF NOT EXISTS tbl_user (
  id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(100) NOT NULL UNIQUE,
  login_password VARCHAR(255) NOT NULL,
  role VARCHAR(50) NOT NULL DEFAULT 'super_admin',
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS tbl_ucc_data (
  id INT AUTO_INCREMENT PRIMARY KEY,
  ucc_name VARCHAR(200) NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  file_path VARCHAR(500) NOT NULL,
  status VARCHAR(50) NOT NULL DEFAULT 'processing',
  uploaded_count INT NOT NULL DEFAULT 0,
  uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS tbl_ucc_number (
  id INT AUTO_INCREMENT PRIMARY KEY,
  ucc_file_id INT NOT NULL,
  did_number VARCHAR(20),
  mobile_number VARCHAR(100),
  start_date VARCHAR(100),
  unique_ref_no VARCHAR(100),
  complaint_date VARCHAR(100),
  complaint_id VARCHAR(100),
  ucc_date VARCHAR(100),
  action_date VARCHAR(100),
  dnd_status VARCHAR(100),
  dnd_activation_time VARCHAR(100),
  voc TEXT,
  status VARCHAR(50) NOT NULL DEFAULT 'not_updated',
  FOREIGN KEY (ucc_file_id) REFERENCES tbl_ucc_data(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS tbl_ucc_report (
  id INT AUTO_INCREMENT PRIMARY KEY,
  ucc_file_id INT NOT NULL,
  ucc_id INT NOT NULL,
  mobile_number VARCHAR(100),
  dnid VARCHAR(20) NULL,
  ucc_date VARCHAR(100),
  username VARCHAR(100),
  email_id VARCHAR(100),
  user_id VARCHAR(100),
  server_name VARCHAR(100),
  status VARCHAR(50) NOT NULL DEFAULT 'not_resolved',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (ucc_file_id) REFERENCES tbl_ucc_data(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS tbl_ucc_webhook (
  id INT AUTO_INCREMENT PRIMARY KEY,
  webhook_url VARCHAR(2048) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  -- utf8mb4 = 4 bytes/char; prefix index (700 chars = 2800 bytes) stays
  -- within InnoDB's 3072-byte key limit while preventing duplicates.
  UNIQUE KEY uq_ucc_webhook_url (webhook_url(700))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
