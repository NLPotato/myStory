-- myStory backup schema (already applied to the Supabase project "mystory").
-- Kept here as the record of what the database looks like.
--
-- Design:
--   * Students can only APPEND snapshots through public.save_story(). They can't read anything.
--   * Every save is a new row (insert-only), so nothing a student wrote is ever overwritten.
--   * The name is never stored: student_key = HMAC-SHA256(name without spaces, vault secret).
--     The secret lives in Supabase Vault and never leaves the database.

create extension if not exists pgcrypto with schema extensions;
-- One-time: select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'story_name_key', 'HMAC key for student identity');

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table public.story_snapshots (
  id bigint generated always as identity primary key,
  student_key text not null,
  device_id uuid not null,
  answers jsonb not null,
  history jsonb not null,
  created_at timestamptz not null default now()
);
create index on public.story_snapshots (student_key, created_at desc);
alter table public.story_snapshots enable row level security;
revoke all on public.story_snapshots from anon, authenticated;

create or replace function private.story_key(p_name text)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  v_secret text;
  v_name text := regexp_replace(coalesce(p_name, ''), '\s', '', 'g');
begin
  if char_length(v_name) < 2 or char_length(v_name) > 30 then
    raise exception 'invalid name' using errcode = '22023';
  end if;
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'story_name_key';
  return encode(extensions.hmac(v_name, v_secret, 'sha256'), 'hex');
end;
$$;

create or replace function public.save_story(p_name text, p_device uuid, p_answers jsonb, p_history jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v_key text;
begin
  if p_device is null or jsonb_typeof(p_answers) <> 'object' or jsonb_typeof(p_history) <> 'array' then
    raise exception 'invalid payload' using errcode = '22023';
  end if;
  if pg_column_size(p_answers) + pg_column_size(p_history) > 200000 then
    raise exception 'too large' using errcode = '22023';
  end if;
  if (select count(*) from public.story_snapshots
      where device_id = p_device and created_at > now() - interval '1 minute') >= 30 then
    raise exception 'too many saves' using errcode = '54000';
  end if;
  v_key := private.story_key(p_name);
  insert into public.story_snapshots (student_key, device_id, answers, history)
  values (v_key, p_device, p_answers, p_history);
end;
$$;
revoke all on function public.save_story(text, uuid, jsonb, jsonb) from public;
grant execute on function public.save_story(text, uuid, jsonb, jsonb) to anon, authenticated;

create or replace view private.latest_stories as
  select distinct on (student_key, device_id)
    student_key, device_id, answers, history, created_at as saved_at
  from public.story_snapshots
  order by student_key, device_id, created_at desc;

create or replace function private.find_story(p_name text)
returns setof public.story_snapshots language sql stable security definer set search_path = '' as $$
  select * from public.story_snapshots
  where student_key = private.story_key(p_name)
  order by created_at desc;
$$;
revoke all on all functions in schema private from public, anon, authenticated;
