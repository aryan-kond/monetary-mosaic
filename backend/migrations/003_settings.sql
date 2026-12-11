-- A row here means the person has set their own budget. No row means the app's starting values.
create table budget_settings (
  user_id uuid primary key references users (id) on delete cascade,
  monthly_budget_paise bigint not null check (monthly_budget_paise > 0 and monthly_budget_paise <= 9999999999),
  updated_at timestamptz not null default now()
);

-- A limit for one spending category. A category with no row has no limit.
create table category_limits (
  user_id uuid not null references users (id) on delete cascade,
  category_id text not null check (
    category_id in ('housing', 'groceries', 'dining', 'shopping', 'transport', 'bills', 'health', 'other')
  ),
  limit_paise bigint not null check (limit_paise > 0 and limit_paise <= 9999999999),
  primary key (user_id, category_id)
);

-- Things a person chose to hide, such as a payment that is not really recurring.
create table hidden_items (
  user_id uuid not null references users (id) on delete cascade,
  list text not null check (list in ('recurring', 'unusual')),
  key text not null check (char_length(key) between 1 and 300),
  created_at timestamptz not null default now(),
  primary key (user_id, list, key)
);
