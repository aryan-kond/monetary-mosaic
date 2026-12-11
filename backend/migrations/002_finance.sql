-- One row for each statement a person has imported. It is the "import history" on the Settings screen.
create table imports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users (id) on delete cascade,
  file_name text not null check (char_length(file_name) between 1 and 255),
  is_sample boolean not null default false,
  imported_count integer not null check (imported_count >= 0),
  skipped_duplicates integer not null default 0 check (skipped_duplicates >= 0),
  excluded_count integer not null default 0 check (excluded_count >= 0),
  imported_at timestamptz not null default now(),
  undone_at timestamptz
);

create index imports_user_idx on imports (user_id, imported_at);

create table transactions (
  id uuid primary key default gen_random_uuid(),
  -- Counts up in the order rows are saved, so lists come back in the order they were imported.
  seq bigint generated always as identity,
  user_id uuid not null references users (id) on delete cascade,
  import_id uuid references imports (id) on delete cascade,
  merchant text not null check (char_length(merchant) between 1 and 120),
  date date not null check (date between date '2000-01-01' and date '2100-12-31'),
  category_id text not null check (
    category_id in ('housing', 'groceries', 'dining', 'shopping', 'transport', 'bills', 'health', 'other', 'income')
  ),
  -- Money is kept as a whole number of paise, so it is always exact. 100 paise = 1 rupee.
  amount_paise bigint not null check (amount_paise > 0 and amount_paise <= 9999999999),
  direction text not null check (direction in ('out', 'in')),
  needs_review boolean not null default false,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- A deleted transaction is hidden first, so Undo works. It is removed for good after 30 days.
  deleted_at timestamptz,
  -- Money in is income, and income is money in.
  check ((direction = 'in') = (category_id = 'income'))
);

create index transactions_user_idx on transactions (user_id, seq) where deleted_at is null;
create index transactions_import_idx on transactions (import_id);
create index transactions_deleted_idx on transactions (deleted_at) where deleted_at is not null;

-- "Always put this merchant in this category", remembered after a person corrects one.
create table category_rules (
  user_id uuid not null references users (id) on delete cascade,
  key text not null check (char_length(key) between 1 and 120),
  merchant text not null check (char_length(merchant) between 1 and 120),
  category_id text not null check (
    category_id in ('housing', 'groceries', 'dining', 'shopping', 'transport', 'bills', 'health', 'other')
  ),
  primary key (user_id, key)
);
