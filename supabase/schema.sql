-- OrthoPlan database schema for Supabase (Postgres).
-- How to use: Supabase dashboard -> SQL Editor -> New query -> paste this whole file -> Run. Safe to run again.
--
-- The backend (Render, or this Mac) writes these tables with the SECRET / service-role key, which bypasses
-- Row Level Security. RLS is switched ON for every table with no policies, so the public "anon" key can read
-- nothing. Never put the secret key in the frontend.
--
-- Column types mirror the backend's SQLite working copy exactly (see backend/src/supabaseSync.js):
-- timestamps are ISO-8601 text (e.g. 2026-12-18T09:30:00.000Z) and *_json columns hold JSON text.
-- All organisations, people, prices and usage seeded by the app are SYNTHETIC demo data.

-- ---------- organisations and people ----------
create table if not exists organizations (
  id         text primary key,
  name       text not null,
  type       text not null check (type in ('hospital','distributor','manufacturer')),
  city       text not null default '',
  region     text not null default '',
  synthetic  integer not null default 1
);

create table if not exists users (
  id            text primary key,
  org_id        text not null references organizations(id),
  name          text not null,
  email         text not null unique,
  role          text not null check (role in ('surgeon','hospital_ops','distributor_ops','manufacturer_ops')),
  title         text not null default '',
  password_hash text not null,            -- scrypt hash, never the password
  created_at    text not null,
  last_login_at text
);

-- ---------- implant catalogue and tracked units ----------
create table if not exists products (
  size_id        integer primary key,
  size_label     text not null,
  sku            text not null,
  system         text not null,
  unit_price_inr integer not null,
  supply         text not null default 'non_sterile',
  weight_g       integer not null
);

create table if not exists units (
  id              text primary key,         -- one physical implant (QR / UDI)
  size_id         integer not null references products(size_id),
  lot             text not null,
  serial          text not null,
  expiry          text not null,
  owner_org       text not null references organizations(id),
  location_org    text not null references organizations(id),
  status          text not null check (status in ('in_stock','in_kit','implanted','quarantined','missing')),
  reprocess_count integer not null default 0,
  last_moved_at   text not null
);
create index if not exists idx_units_owner on units(owner_org, status);
create index if not exists idx_units_lot on units(lot);

-- ---------- patient cases (history -> AI review -> X-rays -> 3D plan) ----------
create table if not exists patient_cases (
  id            text primary key,
  org_id        text not null,
  surgeon_id    text not null,
  patient_ref   text not null,             -- ID or initials, not a full name
  age           integer,
  sex           text not null default '',
  side          text not null default '',
  anatomy       text not null default 'unknown',
  procedure     text not null default '',
  status        text not null default 'intake',
  history_text  text not null default '',
  files_json    text not null default '[]',
  analysis_json text,
  imaging_json  text not null default '{}',
  plan_json     text,
  created_at    text not null,
  updated_at    text not null,
  kind          text not null default 'patient'   -- 'patient' = full case, 'study' = quick 3D study
);
create index if not exists idx_pc_org on patient_cases(org_id, updated_at);

-- 3D files built from a case's two X-rays. The file itself is in Storage bucket "case-files" at storage_path.
create table if not exists case_files (
  case_id      text not null,
  name         text not null,
  mime         text not null,
  size_bytes   bigint not null default 0,
  storage_path text not null,
  created_at   text not null,
  primary key (case_id, name)
);

-- ---------- kits: request -> accept -> pack -> dispatch -> receive -> use -> return -> reconcile ----------
create table if not exists kit_requests (
  id             text primary key,
  hospital_id    text not null references organizations(id),
  distributor_id text not null references organizations(id),
  surgeon_id     text not null references users(id),
  patient_ref    text not null,
  procedure      text not null,
  side           text not null,
  surgery_at     text not null,
  case_id        text,
  predicted_size integer not null,
  confidence     text not null,
  sizes_json     text not null,
  notes          text not null default '',
  status         text not null check (status in ('requested','accepted','packed','dispatched','received','used','returned','reconciled','cancelled')),
  created_at     text not null,
  accepted_at    text, packed_at text, dispatched_at text, received_at text, used_at text,
  returned_at    text, reconciled_at text, cancelled_at text
);
create index if not exists idx_kits_hospital on kit_requests(hospital_id, surgery_at);
create index if not exists idx_kits_distributor on kit_requests(distributor_id, surgery_at);

create table if not exists kit_items (
  id      bigint primary key,
  kit_id  text not null references kit_requests(id),
  unit_id text not null references units(id),
  size_id integer not null,
  state   text not null check (state in ('packed','received','missing_on_arrival','damaged','used','returned','missing_on_return'))
);
create index if not exists idx_items_kit on kit_items(kit_id);

create table if not exists invoices (
  id             text primary key,
  kit_id         text not null unique references kit_requests(id),
  distributor_id text not null,
  hospital_id    text not null,
  status         text not null check (status in ('issued','approved','disputed')),
  subtotal       integer not null,
  gst            integer not null,
  total          integer not null,
  lines_json     text not null,
  created_at     text not null,
  approved_at    text,
  dispute_note   text
);

create table if not exists recalls (
  id                text primary key,
  lot               text not null,
  reason            text not null,
  initiated_by      text not null,
  created_at        text not null,
  units_quarantined integer not null,
  units_implanted   integer not null
);

-- Audit trail of everything that happens to kits and units (QR scans etc.).
create table if not exists events (
  id      bigint primary key,
  ts      text not null,
  kit_id  text,
  unit_id text,
  org_id  text,
  user_id text,
  type    text not null,
  message text not null
);
create index if not exists idx_events_kit on events(kit_id, ts);

-- ---------- 3D templating simulations and simple implant tracking (older API) ----------
create table if not exists preop_simulations (
  id                         bigint primary key,
  case_id                    text not null,
  implant_size_id            integer not null,
  varus_valgus_deg           double precision not null,
  anteversion_deg            double precision not null,
  seating_offset_mm          double precision not null,
  osteotomy_height_mm        double precision not null,
  neck_offset_mode           text not null default 'standard',
  min_outer_wall_mm          double precision not null,
  min_endosteal_clearance_mm double precision not null,
  canal_fill_pct             double precision not null,
  fit_status                 text not null,
  surgeon_approved           integer not null default 0,
  created_at                 text not null
);
create index if not exists idx_sim_case_time on preop_simulations (case_id, created_at desc);

create table if not exists implant_events (
  id           bigint primary key,
  "timestamp"  text not null,
  case_id      text not null,
  hospital     text not null,
  implant_size integer not null,
  event_type   text not null check (event_type in ('issued','used','returned')),
  notes        text not null default ''
);
create index if not exists idx_events_hospital_time on implant_events (hospital, "timestamp" desc);
create index if not exists idx_events_case on implant_events (case_id);

-- ---------- app settings (e.g. the address of the Mac's X-ray -> 3D model service) ----------
create table if not exists app_config (
  key        text primary key,
  value      text not null,
  updated_at text not null
);

-- ---------- security: RLS on, no policies -> only the backend's secret key can read/write ----------
alter table organizations     enable row level security;
alter table users             enable row level security;
alter table products          enable row level security;
alter table units             enable row level security;
alter table patient_cases     enable row level security;
alter table case_files        enable row level security;
alter table kit_requests      enable row level security;
alter table kit_items         enable row level security;
alter table invoices          enable row level security;
alter table recalls           enable row level security;
alter table events            enable row level security;
alter table preop_simulations enable row level security;
alter table implant_events    enable row level security;
alter table app_config        enable row level security;

-- Private storage bucket for the 3D files (the backend also creates it if missing).
insert into storage.buckets (id, name, public) values ('case-files', 'case-files', false)
on conflict (id) do nothing;

-- Ask the Data API to pick up the new tables right away.
notify pgrst, 'reload schema';
