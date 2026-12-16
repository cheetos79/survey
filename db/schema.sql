-- 설문 저장소 정의. Supabase 프로젝트 hr-survey 에 migration 이름 survey_core 로 넣었다(2026-12-15).
-- 표는 API 로 열지 않은 app 스키마에 두고, 바깥에서는 public 함수만 부를 수 있다.

create extension if not exists pgcrypto with schema extensions;

create schema if not exists app;
revoke all on schema app from public;
revoke all on schema app from anon, authenticated;

create table app.surveys (
  id text primary key,
  title text not null,
  intro text not null default '',
  questions jsonb not null default '[]'::jsonb,
  identity text not null default 'named' check (identity in ('named', 'anonymous')),
  ask_dept boolean not null default true,
  deadline timestamptz,
  status text not null default 'open' check (status in ('open', 'closed')),
  targets jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table app.responses (
  id bigint generated always as identity primary key,
  survey_id text not null references app.surveys(id) on delete cascade,
  client_key text not null,
  name text not null default '',
  dept text not null default '',
  answers jsonb not null default '{}'::jsonb,
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (survey_id, client_key)
);
create index responses_survey_time on app.responses (survey_id, submitted_at);

create table app.admin_secret (
  id int primary key default 1 check (id = 1),
  pw_hash text not null,
  updated_at timestamptz not null default now()
);

create table app.admin_fail (
  at timestamptz not null default now()
);

alter table app.surveys enable row level security;
alter table app.responses enable row level security;
alter table app.admin_secret enable row level security;
alter table app.admin_fail enable row level security;

-- 설문 주소에 쓰는 10자리 임의 글자
create or replace function app.new_id() returns text
language sql volatile set search_path = '' as $$
  select string_agg(substr('abcdefghjkmnpqrstuvwxyz23456789', 1 + (get_byte(t.b, i) % 31), 1), '')
  from (select extensions.gen_random_bytes(10) as b) t, generate_series(0, 9) as i
$$;

-- 관리 비밀번호 확인. 통과하면 null, 아니면 오류 이름을 돌려준다.
-- 틀린 횟수를 남겨야 하므로 예외를 던지지 않는다(예외는 기록까지 되돌린다).
create or replace function app.admin_gate(p_pw text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_hash text;
  v_fails int;
begin
  select pw_hash into v_hash from app.admin_secret where id = 1;
  if v_hash is null then return 'not_set'; end if;
  delete from app.admin_fail where at < now() - interval '1 day';
  select count(*) into v_fails from app.admin_fail where at > now() - interval '10 minutes';
  if v_fails >= 20 then return 'locked'; end if;
  if p_pw is null or p_pw = '' or extensions.crypt(p_pw, v_hash) <> v_hash then
    insert into app.admin_fail default values;
    return 'bad_password';
  end if;
  return null;
end $$;

create or replace function app.fail(p_error text) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('ok', false, 'error', p_error)
$$;

create or replace function app.is_open(s app.surveys) returns boolean
language sql stable set search_path = '' as $$
  select s.status = 'open' and (s.deadline is null or s.deadline > now())
$$;

-- 응답 화면: 설문 내용 읽기. 내 응답 열쇠를 주면 전에 낸 답도 같이 준다.
create or replace function public.survey_get(p_id text, p_client_key text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  s app.surveys;
  v_mine jsonb;
begin
  select * into s from app.surveys where id = p_id;
  if not found then return app.fail('not_found'); end if;
  if p_client_key is not null then
    select jsonb_build_object('name', r.name, 'dept', r.dept, 'answers', r.answers, 'submitted_at', r.updated_at)
      into v_mine
      from app.responses r where r.survey_id = s.id and r.client_key = p_client_key;
  end if;
  if not app.is_open(s) then
    return jsonb_build_object('ok', true, 'survey', jsonb_build_object(
      'id', s.id, 'title', s.title, 'state', 'closed', 'deadline', s.deadline), 'mine', v_mine is not null);
  end if;
  return jsonb_build_object('ok', true, 'survey', jsonb_build_object(
    'id', s.id, 'title', s.title, 'intro', s.intro, 'questions', s.questions,
    'identity', s.identity, 'ask_dept', s.ask_dept, 'deadline', s.deadline, 'state', 'open'),
    'mine', v_mine);
end $$;

-- 응답 화면: 제출. 같은 열쇠로 다시 내면 전에 낸 답을 바꾼다.
create or replace function public.survey_submit(
  p_id text, p_client_key text, p_name text, p_dept text, p_answers jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s app.surveys;
  q jsonb;
  v jsonb;
  v_clean jsonb := '{}'::jsonb;
  v_name text := left(btrim(coalesce(p_name, '')), 50);
  v_dept text := left(btrim(coalesce(p_dept, '')), 50);
  v_qid text;
  v_type text;
  v_count int;
  v_id bigint;
  v_at timestamptz;
begin
  select * into s from app.surveys where id = p_id;
  if not found then return app.fail('not_found'); end if;
  if not app.is_open(s) then return app.fail('closed'); end if;
  if p_client_key is null or length(p_client_key) < 16 or length(p_client_key) > 64 then
    return app.fail('bad_request');
  end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' or length(p_answers::text) > 100000 then
    return app.fail('bad_request');
  end if;

  if s.identity = 'anonymous' then
    v_name := '';
  elsif v_name = '' then
    return app.fail('name_required');
  end if;
  if not s.ask_dept then
    v_dept := '';
  elsif v_dept = '' then
    return app.fail('dept_required');
  end if;

  for q in select * from jsonb_array_elements(s.questions) loop
    v_qid := q ->> 'id';
    v_type := q ->> 'type';
    v := p_answers -> v_qid;
    if v is null or jsonb_typeof(v) = 'null'
       or (jsonb_typeof(v) = 'string' and btrim(v #>> '{}') = '')
       or (jsonb_typeof(v) = 'array' and jsonb_array_length(v) = 0) then
      if coalesce((q ->> 'required')::boolean, false) then
        return jsonb_build_object('ok', false, 'error', 'required_missing', 'question', v_qid);
      end if;
      continue;
    end if;
    if v_type = 'multi' then
      if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) > 100 then return app.fail('bad_request'); end if;
    elsif v_type = 'scale' then
      if jsonb_typeof(v) <> 'number' then return app.fail('bad_request'); end if;
    else
      if jsonb_typeof(v) <> 'string' then return app.fail('bad_request'); end if;
    end if;
    if length(v::text) > 6000 then return app.fail('too_long'); end if;
    v_clean := v_clean || jsonb_build_object(v_qid, v);
  end loop;

  select count(*) into v_count from app.responses where survey_id = s.id;
  if v_count >= 5000 and not exists (
    select 1 from app.responses where survey_id = s.id and client_key = p_client_key
  ) then
    return app.fail('full');
  end if;

  insert into app.responses (survey_id, client_key, name, dept, answers)
  values (s.id, p_client_key, v_name, v_dept, v_clean)
  on conflict (survey_id, client_key) do update
    set name = excluded.name, dept = excluded.dept, answers = excluded.answers, updated_at = now()
  returning id, updated_at into v_id, v_at;

  return jsonb_build_object('ok', true, 'submitted_at', v_at);
end $$;

-- 인사팀 화면: 비밀번호가 정해져 있는지
create or replace function public.admin_state() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('ok', true, 'password_set', exists (select 1 from app.admin_secret where id = 1))
$$;

-- 인사팀 화면: 비밀번호 정하기(처음 한 번은 그냥, 바꿀 때는 지금 비밀번호 필요)
create or replace function public.admin_set_password(p_new text, p_old text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_err text;
begin
  if p_new is null or length(p_new) < 8 or length(p_new) > 72 then return app.fail('weak_password'); end if;
  if exists (select 1 from app.admin_secret where id = 1) then
    v_err := app.admin_gate(p_old);
    if v_err is not null then return app.fail(v_err); end if;
  end if;
  insert into app.admin_secret (id, pw_hash) values (1, extensions.crypt(p_new, extensions.gen_salt('bf', 10)))
  on conflict (id) do update set pw_hash = excluded.pw_hash, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_login(p_pw text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_err text := app.admin_gate(p_pw);
begin
  if v_err is not null then return app.fail(v_err); end if;
  return jsonb_build_object('ok', true);
end $$;

-- 명단과 맞는 응답 수(2026-12-16, migration 이름 admin_list_matched_count). js/model.js 의 matchTargets 와 같은 값:
-- 이름(띄어쓰기, 대소문자 무시)마다 명단 인원과 응답 수 가운데 작은 쪽을 더한다.
create or replace function app.matched_count(p_targets jsonb, p_survey text) returns bigint
language sql stable set search_path = '' as $$
  select coalesce(sum(least(t.n, r.n)), 0)::bigint
  from (
    select lower(regexp_replace(x ->> 'name', '\s', '', 'g')) as name, count(*) as n
    from jsonb_array_elements(p_targets) x group by 1
  ) t
  join (
    select lower(regexp_replace(name, '\s', '', 'g')) as name, count(*) as n
    from app.responses where survey_id = p_survey and name <> '' group by 1
  ) r using (name)
$$;

create or replace function public.admin_list(p_pw text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_err text := app.admin_gate(p_pw);
  v_rows jsonb;
begin
  if v_err is not null then return app.fail(v_err); end if;
  select coalesce(jsonb_agg(x.row order by x.created_at desc), '[]'::jsonb) into v_rows
  from (
    select s.created_at, jsonb_build_object(
      'id', s.id, 'title', s.title, 'status', s.status, 'open', app.is_open(s),
      'deadline', s.deadline, 'identity', s.identity,
      'question_count', jsonb_array_length(s.questions),
      'target_count', jsonb_array_length(s.targets),
      'matched_count', app.matched_count(s.targets, s.id),
      'response_count', (select count(*) from app.responses r where r.survey_id = s.id),
      'last_response_at', (select max(r.updated_at) from app.responses r where r.survey_id = s.id),
      'created_at', s.created_at, 'updated_at', s.updated_at) as row
    from app.surveys s
  ) x;
  return jsonb_build_object('ok', true, 'surveys', v_rows);
end $$;

create or replace function public.admin_save(p_pw text, p_survey jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_err text := app.admin_gate(p_pw);
  v_id text := nullif(p_survey ->> 'id', '');
  v_title text := left(btrim(coalesce(p_survey ->> 'title', '')), 200);
  v_intro text := left(coalesce(p_survey ->> 'intro', ''), 5000);
  v_questions jsonb := coalesce(p_survey -> 'questions', '[]'::jsonb);
  v_targets jsonb := coalesce(p_survey -> 'targets', '[]'::jsonb);
  v_identity text := coalesce(p_survey ->> 'identity', 'named');
  v_ask_dept boolean := coalesce((p_survey ->> 'ask_dept')::boolean, true);
  v_deadline timestamptz := nullif(p_survey ->> 'deadline', '')::timestamptz;
  v_status text := coalesce(p_survey ->> 'status', 'open');
begin
  if v_err is not null then return app.fail(v_err); end if;
  if v_title = '' then return app.fail('title_required'); end if;
  if jsonb_typeof(v_questions) <> 'array' or jsonb_array_length(v_questions) > 200
     or length(v_questions::text) > 300000 then return app.fail('bad_request'); end if;
  if jsonb_typeof(v_targets) <> 'array' or jsonb_array_length(v_targets) > 5000
     or length(v_targets::text) > 300000 then return app.fail('bad_request'); end if;
  if v_identity not in ('named', 'anonymous') or v_status not in ('open', 'closed') then
    return app.fail('bad_request');
  end if;

  if v_id is null then
    v_id := app.new_id();
    insert into app.surveys (id, title, intro, questions, identity, ask_dept, deadline, status, targets)
    values (v_id, v_title, v_intro, v_questions, v_identity, v_ask_dept, v_deadline, v_status, v_targets);
  else
    update app.surveys set title = v_title, intro = v_intro, questions = v_questions,
      identity = v_identity, ask_dept = v_ask_dept, deadline = v_deadline, status = v_status,
      targets = v_targets, updated_at = now()
    where id = v_id;
    if not found then return app.fail('not_found'); end if;
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.admin_detail(p_pw text, p_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_err text := app.admin_gate(p_pw);
  s app.surveys;
  v_rows jsonb;
begin
  if v_err is not null then return app.fail(v_err); end if;
  select * into s from app.surveys where id = p_id;
  if not found then return app.fail('not_found'); end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'name', r.name, 'dept', r.dept, 'answers', r.answers,
      'submitted_at', r.submitted_at, 'updated_at', r.updated_at) order by r.submitted_at, r.id), '[]'::jsonb)
    into v_rows
    from app.responses r where r.survey_id = s.id;
  return jsonb_build_object('ok', true, 'survey', jsonb_build_object(
      'id', s.id, 'title', s.title, 'intro', s.intro, 'questions', s.questions,
      'identity', s.identity, 'ask_dept', s.ask_dept, 'deadline', s.deadline,
      'status', s.status, 'open', app.is_open(s), 'targets', s.targets,
      'created_at', s.created_at, 'updated_at', s.updated_at),
    'responses', v_rows);
end $$;

create or replace function public.admin_set_status(p_pw text, p_id text, p_status text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_err text := app.admin_gate(p_pw);
begin
  if v_err is not null then return app.fail(v_err); end if;
  if p_status not in ('open', 'closed') then return app.fail('bad_request'); end if;
  update app.surveys set status = p_status, updated_at = now() where id = p_id;
  if not found then return app.fail('not_found'); end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_delete_response(p_pw text, p_response_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_err text := app.admin_gate(p_pw);
begin
  if v_err is not null then return app.fail(v_err); end if;
  delete from app.responses where id = p_response_id;
  if not found then return app.fail('not_found'); end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_delete_survey(p_pw text, p_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_err text := app.admin_gate(p_pw);
begin
  if v_err is not null then return app.fail(v_err); end if;
  delete from app.surveys where id = p_id;
  if not found then return app.fail('not_found'); end if;
  return jsonb_build_object('ok', true);
end $$;

-- AI 보고서(2026-12-16, migration 이름 survey_reports)
create table app.reports (
  id bigint generated always as identity primary key,
  survey_id text not null references app.surveys(id) on delete cascade,
  model text not null default '',
  content jsonb not null,
  created_at timestamptz not null default now()
);
create index reports_survey_time on app.reports (survey_id, created_at desc);

-- AI 를 부른 때. 하루 횟수를 막는 데만 쓴다.
create table app.report_runs (
  at timestamptz not null default now()
);

alter table app.reports enable row level security;
alter table app.report_runs enable row level security;

-- AI 분석을 시작해도 되는지: 비밀번호, 설문, 하루 30번 한도를 본다. 서버 기능 survey-report 가 부른다.
create or replace function public.admin_report_begin(p_pw text, p_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_err text := app.admin_gate(p_pw);
  v_runs int;
begin
  if v_err is not null then return app.fail(v_err); end if;
  if not exists (select 1 from app.surveys where id = p_id) then return app.fail('not_found'); end if;
  delete from app.report_runs where at < now() - interval '2 days';
  select count(*) into v_runs from app.report_runs where at > now() - interval '1 day';
  if v_runs >= 30 then return app.fail('report_limit'); end if;
  insert into app.report_runs default values;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_report_save(p_pw text, p_id text, p_model text, p_content jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_err text := app.admin_gate(p_pw);
  v_row app.reports;
begin
  if v_err is not null then return app.fail(v_err); end if;
  if p_content is null or jsonb_typeof(p_content) <> 'object' or length(p_content::text) > 300000 then
    return app.fail('bad_request');
  end if;
  if not exists (select 1 from app.surveys where id = p_id) then return app.fail('not_found'); end if;
  insert into app.reports (survey_id, model, content) values (p_id, left(coalesce(p_model, ''), 100), p_content)
  returning * into v_row;
  return jsonb_build_object('ok', true, 'id', v_row.id, 'created_at', v_row.created_at);
end $$;

create or replace function public.admin_reports(p_pw text, p_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_err text := app.admin_gate(p_pw);
  v_rows jsonb;
begin
  if v_err is not null then return app.fail(v_err); end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'model', r.model, 'content', r.content,
      'created_at', r.created_at) order by r.created_at desc, r.id desc), '[]'::jsonb)
    into v_rows
    from (select * from app.reports where survey_id = p_id order by created_at desc, id desc limit 20) r;
  return jsonb_build_object('ok', true, 'reports', v_rows);
end $$;

create or replace function public.admin_report_delete(p_pw text, p_report_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_err text := app.admin_gate(p_pw);
begin
  if v_err is not null then return app.fail(v_err); end if;
  delete from app.reports where id = p_report_id;
  if not found then return app.fail('not_found'); end if;
  return jsonb_build_object('ok', true);
end $$;

-- 바깥에서 부를 수 있는 것은 위 public 함수뿐이다.
revoke all on all functions in schema app from public, anon, authenticated;
revoke all on all tables in schema app from public, anon, authenticated;
