-- 나란히 뉴스 — 공개 댓글을 '비공개 의견함'으로 바꾸기
-- Supabase 대시보드 → SQL Editor → 이 내용을 전부 붙여넣고 Run (한 번만)
-- 실행 후: 방문자는 의견을 '보내기'만 할 수 있고, 읽기는 운영자만(Table Editor) 가능합니다.

-- 1) 방문자의 읽기 권한 회수
drop policy if exists "누구나 읽기" on public.comments;
revoke select on public.comments from anon;

-- 2) 자동 실행이 DB를 깨우는 데 쓰는 함수 (아무 데이터도 돌려주지 않음)
create or replace function public.ping()
returns integer
language sql
security definer
set search_path = public
as $$ select 1 $$;

revoke all on function public.ping() from public;
grant execute on function public.ping() to anon;

-- 3) 바뀐 권한을 바로 반영
notify pgrst, 'reload schema';
