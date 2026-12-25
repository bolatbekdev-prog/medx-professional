-- MedX v2 SQLite Database Schema
-- Compatible with SQLite 3.x and Node.js node:sqlite (DatabaseSync)

PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 3000;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('doctor','patient','lab','pharmacy','admin')),
  phone TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS patients (
  id TEXT PRIMARY KEY,
  user_id TEXT UNIQUE REFERENCES users(id),
  doctor_id TEXT REFERENCES users(id),
  name TEXT NOT NULL,
  age INTEGER NOT NULL CHECK(age BETWEEN 0 AND 120),
  phone TEXT NOT NULL,
  address TEXT,
  allergies TEXT DEFAULT '',
  history TEXT DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS lab_tests (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES patients(id),
  title TEXT NOT NULL,
  sample_type TEXT NOT NULL,
  organism TEXT DEFAULT '',
  laboratory TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending','completed')),
  notes TEXT DEFAULT '',
  collected_at TEXT NOT NULL,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sensitivities (
  id TEXT PRIMARY KEY,
  test_id TEXT NOT NULL REFERENCES lab_tests(id) ON DELETE CASCADE,
  drug TEXT NOT NULL,
  level TEXT NOT NULL CHECK(level IN ('S','I','R')),
  mic REAL
);

CREATE TABLE IF NOT EXISTS prescriptions (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES patients(id),
  doctor_id TEXT NOT NULL REFERENCES users(id),
  drug TEXT NOT NULL,
  dosage TEXT NOT NULL,
  frequency TEXT NOT NULL,
  duration_days INTEGER NOT NULL CHECK(duration_days BETWEEN 1 AND 365),
  instructions TEXT DEFAULT '',
  status TEXT NOT NULL CHECK(status IN ('active','dispensed','cancelled')),
  code TEXT UNIQUE NOT NULL,
  issued_at TEXT NOT NULL,
  dispensed_at TEXT
);

CREATE TABLE IF NOT EXISTS inventory (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK(quantity >= 0),
  min_qty INTEGER NOT NULL CHECK(min_qty >= 0),
  unit_price INTEGER NOT NULL CHECK(unit_price >= 0),
  expires_at TEXT,
  supplier TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS dispenses (
  id TEXT PRIMARY KEY,
  prescription_id TEXT UNIQUE NOT NULL REFERENCES prescriptions(id),
  inventory_id TEXT REFERENCES inventory(id),
  pharmacy_id TEXT NOT NULL REFERENCES users(id),
  quantity INTEGER NOT NULL,
  dispensed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS reminders (
  id TEXT PRIMARY KEY,
  prescription_id TEXT NOT NULL REFERENCES prescriptions(id),
  patient_id TEXT NOT NULL REFERENCES patients(id),
  scheduled_at TEXT NOT NULL,
  taken_at TEXT,
  skipped_at TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit (
  id TEXT PRIMARY KEY,
  actor_id TEXT REFERENCES users(id),
  action TEXT NOT NULL,
  resource TEXT NOT NULL,
  resource_id TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bot_users (
  chat_id TEXT PRIMARY KEY,
  first_name TEXT DEFAULT '',
  last_name TEXT DEFAULT '',
  username TEXT DEFAULT '',
  language_code TEXT DEFAULT '',
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  starts_count INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_patients_doctor ON patients(doctor_id);
CREATE INDEX IF NOT EXISTS idx_labs_patient ON lab_tests(patient_id);
CREATE INDEX IF NOT EXISTS idx_rx_patient ON prescriptions(patient_id);
CREATE INDEX IF NOT EXISTS idx_reminders_patient ON reminders(patient_id);
CREATE INDEX IF NOT EXISTS idx_audit_date ON audit(created_at);
CREATE INDEX IF NOT EXISTS idx_bot_users_seen ON bot_users(last_seen_at);
