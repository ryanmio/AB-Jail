-- Daily token usage per pipeline step and model (UTC days).

create table if not exists ai_usage (
  day date not null,
  step text not null,
  model text not null,
  requests integer not null default 0,
  tokens bigint not null default 0,
  primary key (day, step, model)
);

-- Server-side only: no policies, so only the service role can read or write.
alter table ai_usage enable row level security;

create or replace function record_ai_usage(p_step text, p_model text, p_tokens bigint)
returns void
language sql
set search_path = public
as $$
  insert into ai_usage (day, step, model, requests, tokens)
  values ((now() at time zone 'utc')::date, p_step, p_model, 1, p_tokens)
  on conflict (day, step, model)
  do update set requests = ai_usage.requests + 1, tokens = ai_usage.tokens + excluded.tokens;
$$;

revoke execute on function record_ai_usage(text, text, bigint) from public, anon, authenticated;
grant execute on function record_ai_usage(text, text, bigint) to service_role;
