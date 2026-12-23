-- Safe to run more than once.

create table if not exists domains (
  domain               text primary key,
  mx_state             text not null check (mx_state in ('ok', 'no_domain', 'no_mx')),
  mx_hosts             text[] not null default '{}',
  provider             text not null default 'other',
  is_catch_all         boolean,
  catch_all_checked_at timestamptz,
  pattern              text,
  checked_at           timestamptz not null default now()
);

create table if not exists checks (
  id            bigint generated always as identity primary key,
  email         text not null,
  domain        text,
  status        text not null,
  reason        text not null,
  score         smallint not null,
  smtp_code     smallint,
  smtp_message  text,
  pattern       text,
  pattern_match boolean not null default false,
  checked_at    timestamptz not null default now()
);
create index if not exists checks_email_idx on checks (email, checked_at desc);
create index if not exists checks_valid_domain_idx on checks (domain) where status = 'valid';

create table if not exists jobs (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('single', 'file')),
  file_name   text,
  headers     jsonb,
  total       integer not null,
  done        integer not null default 0,
  status      text not null default 'queued' check (status in ('queued', 'running', 'done')),
  created_at  timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists jobs_recent_idx on jobs (created_at desc) where kind = 'file';

-- One row per address. This table is also the work queue.
create table if not exists job_rows (
  id          bigint generated always as identity primary key,
  job_id      uuid not null references jobs (id) on delete cascade,
  row_no      integer not null,
  input_json  jsonb not null,
  email       text not null,
  person_name text,
  check_id    bigint references checks (id),
  state       text not null default 'queued' check (state in ('queued', 'running', 'done')),
  stage       text not null default 'offline' check (stage in ('offline', 'probe')),
  priority    smallint not null default 0,
  attempts    smallint not null default 0,
  domain      text,
  server_key  text,
  run_at      timestamptz not null default now(),
  claimed_at  timestamptz,
  unique (job_id, row_no)
);
create index if not exists job_rows_queue_idx on job_rows (priority desc, run_at, id) where state = 'queued';

-- The earliest time each domain or mail server may be contacted again.
create table if not exists throttles (
  key     text primary key,
  next_at timestamptz not null
);

create table if not exists worker_status (
  id        smallint primary key default 1 check (id = 1),
  last_seen timestamptz not null,
  port25    text not null
);
alter table worker_status add column if not exists helper text not null default 'off';
