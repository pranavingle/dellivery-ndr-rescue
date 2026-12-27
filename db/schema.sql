-- Database for NDR Rescue (Postgres / Supabase). Run once.
-- After running, register your APP_SECRET (only its SHA-256 hash is stored):
--   insert into ndr_secret(hash) values ('<sha256 hex of APP_SECRET>');

create table if not exists ndr_docs (
  kind text not null,
  id text not null,
  data jsonb not null,
  created_at timestamptz not null default now(),
  primary key (kind, id)
);
create table if not exists ndr_locks (key text primary key, expires_at timestamptz not null);
create table if not exists ndr_hits (key text not null, at timestamptz not null default clock_timestamp());
create index if not exists ndr_hits_key_at on ndr_hits (key, at);
create table if not exists ndr_secret (hash text primary key);

-- Row level security on, with no policies: nobody can read the tables directly.
alter table ndr_docs enable row level security;
alter table ndr_locks enable row level security;
alter table ndr_hits enable row level security;
alter table ndr_secret enable row level security;

create or replace function ndr_check(p_secret text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from ndr_secret where hash = encode(sha256(convert_to(p_secret, 'UTF8')), 'hex')) then
    raise exception 'not allowed';
  end if;
end $$;

create or replace function ndr_get(p_secret text, p_kind text, p_id text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform ndr_check(p_secret);
  return (select data from ndr_docs where kind = p_kind and id = p_id);
end $$;

create or replace function ndr_put(p_secret text, p_kind text, p_id text, p_data jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform ndr_check(p_secret);
  insert into ndr_docs (kind, id, data) values (p_kind, p_id, p_data)
  on conflict (kind, id) do update set data = excluded.data;
end $$;

create or replace function ndr_list(p_secret text, p_kind text, p_limit int) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform ndr_check(p_secret);
  return (select coalesce(jsonb_agg(data order by created_at desc), '[]'::jsonb)
          from (select data, created_at from ndr_docs where kind = p_kind
                order by created_at desc limit p_limit) t);
end $$;

-- A lock with an expiry, so two requests cannot act on one conversation at the same time.
create or replace function ndr_lock(p_secret text, p_key text, p_ttl_ms int) returns boolean
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform ndr_check(p_secret);
  delete from ndr_locks where key = p_key and expires_at < now();
  insert into ndr_locks (key, expires_at) values (p_key, now() + make_interval(secs => p_ttl_ms / 1000.0))
  on conflict (key) do nothing;
  get diagnostics n = row_count;
  return n = 1;
end $$;

create or replace function ndr_unlock(p_secret text, p_key text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform ndr_check(p_secret);
  delete from ndr_locks where key = p_key;
end $$;

-- Sliding-window rate limiter shared by all server instances. Returns ms to wait (0 = go).
create or replace function ndr_rate_take(p_secret text, p_key text, p_limit int, p_window_ms int) returns int
language plpgsql security definer set search_path = public as $$
declare w interval := make_interval(secs => p_window_ms / 1000.0); n int; oldest timestamptz;
begin
  perform ndr_check(p_secret);
  perform pg_advisory_xact_lock(hashtext(p_key));
  delete from ndr_hits where key = p_key and at < clock_timestamp() - w;
  select count(*), min(at) into n, oldest from ndr_hits where key = p_key;
  if n < p_limit then
    insert into ndr_hits (key) values (p_key);
    return 0;
  end if;
  return greatest(50, (extract(epoch from (oldest + w - clock_timestamp())) * 1000)::int + 50);
end $$;

revoke all on function ndr_check(text) from public, anon, authenticated;

-- The server calls these with the public (anon) key; each one still checks APP_SECRET.
grant usage on schema public to anon;
grant execute on function ndr_get(text, text, text), ndr_put(text, text, text, jsonb), ndr_list(text, text, int),
  ndr_lock(text, text, int), ndr_unlock(text, text), ndr_rate_take(text, text, int, int) to anon;
