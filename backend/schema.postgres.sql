-- Production PostgreSQL Schema for Right-Size Implant Kits
-- Mirrored locally by backend/src/db.js (SQLite WAL) for zero-setup hackathon execution.

CREATE TABLE IF NOT EXISTS cases (
    case_id TEXT PRIMARY KEY,
    anatomy TEXT NOT NULL DEFAULT 'hip_femur',
    modality TEXT NOT NULL CHECK (modality IN ('biplanar_xray', 'ct', 'mri', 'uploaded_stl')),
    model_name TEXT NOT NULL,
    stl_object_key TEXT NOT NULL,
    sha256 TEXT NOT NULL,
    measurements_json JSONB NOT NULL,
    is_synthetic BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS preop_simulations (
    id BIGSERIAL PRIMARY KEY,
    case_id TEXT NOT NULL REFERENCES cases(case_id) ON DELETE CASCADE,
    implant_size_id INTEGER NOT NULL,
    varus_valgus_deg DOUBLE PRECISION NOT NULL,
    anteversion_deg DOUBLE PRECISION NOT NULL,
    seating_offset_mm DOUBLE PRECISION NOT NULL,
    osteotomy_height_mm DOUBLE PRECISION NOT NULL,
    neck_offset_mode TEXT NOT NULL DEFAULT 'standard',
    min_outer_wall_mm DOUBLE PRECISION NOT NULL,
    min_endosteal_clearance_mm DOUBLE PRECISION NOT NULL,
    canal_fill_pct DOUBLE PRECISION NOT NULL,
    fit_status TEXT NOT NULL,
    surgeon_approved BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_simulations_case_time
    ON preop_simulations (case_id, created_at DESC);

CREATE TABLE IF NOT EXISTS implant_events (
    id BIGSERIAL PRIMARY KEY,
    timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    case_id TEXT NOT NULL,
    hospital TEXT NOT NULL,
    implant_size INTEGER NOT NULL,
    event_type TEXT NOT NULL CHECK (event_type IN ('issued', 'used', 'returned')),
    serial_rfid TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_events_hospital_time
    ON implant_events (hospital, timestamp DESC);

CREATE INDEX IF NOT EXISTS idx_events_case
    ON implant_events (case_id);

