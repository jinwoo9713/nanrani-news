-- 나란히 뉴스 — 비공개 의견함 테이블 만들기 (방문자는 보내기만, 읽기는 운영자만)
-- Supabase 대시보드 → SQL Editor → 이 파일 내용을 전부 붙여넣고 Run 을 누르세요. (한 번만)

-- 1) 테이블
create table if not exists public.comments (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  nickname    text check (nickname is null or char_length(nickname) <= 20),
  kind        text not null check (kind in ('좋은 점', '아쉬운 점', '고칠 점', '기타')),
  body        text not null check (char_length(btrim(body)) between 2 and 500)
);

-- 2) 보안 규칙: 방문자는 '쓰기'만 가능 (읽기·수정·삭제는 대시보드에서 운영자만)
alter table public.comments enable row level security;

drop policy if exists "누구나 읽기" on public.comments;

drop policy if exists "누구나 쓰기" on public.comments;
create policy "누구나 쓰기" on public.comments for insert to anon with check (true);

-- 방문자는 닉네임·종류·내용 세 칸만 쓸 수 있음 (작성 시각 조작 방지)
revoke all on public.comments from anon;
grant insert (nickname, kind, body) on public.comments to anon;

-- 3) 도배 방지: 사이트 전체에서 1분에 10개를 넘으면 잠시 거부
create or replace function public.comments_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (select count(*) from public.comments where created_at > now() - interval '1 minute') >= 10 then
    raise exception '잠시 후 다시 시도해 주세요';
  end if;
  return new;
end;
$$;

drop trigger if exists comments_rate_limit on public.comments;
create trigger comments_rate_limit
  before insert on public.comments
  for each row execute function public.comments_rate_limit();

create index if not exists comments_created_at_idx on public.comments (created_at desc);

-- 4) 자동 실행이 DB를 깨우는 데 쓰는 함수 (아무 데이터도 돌려주지 않음)
create or replace function public.ping()
returns integer
language sql
security definer
set search_path = public
as $$ select 1 $$;
revoke all on function public.ping() from public;
grant execute on function public.ping() to anon;
