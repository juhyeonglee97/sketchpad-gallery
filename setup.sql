-- Sketchpad 갤러리 데이터베이스 설정
-- Supabase 대시보드 → SQL Editor → New query 에 이 파일 전체를 붙여넣고 Run.
-- 여러 번 실행해도 안전하도록 if not exists / or replace 를 썼어요.

-- 1) 곡: 스튜디오에서 '사이트에 올리기'를 누르면 한 줄 생겨요.
create table if not exists public.songs (
  id         uuid primary key default gen_random_uuid(),
  owner      uuid not null default auth.uid(),          -- 올린 사람(익명 로그인 id)
  author     text not null check (char_length(author) between 1 and 30),   -- 닉네임
  title      text not null check (char_length(title) between 1 and 80),
  data       jsonb not null check (pg_column_size(data) < 300000),          -- 곡 JSON (노트·악기·드럼)
  parent     uuid references public.songs(id) on delete set null,           -- 어느 곡에서 가져와(fork) 만들었는지
  created_at timestamptz not null default now()
);
create index if not exists songs_created_idx on public.songs (created_at desc);
create index if not exists songs_parent_idx  on public.songs (parent);

-- 2) 댓글
create table if not exists public.comments (
  id         bigint generated always as identity primary key,
  song_id    uuid not null references public.songs(id) on delete cascade,
  owner      uuid not null default auth.uid(),
  author     text not null check (char_length(author) between 1 and 30),
  body       text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists comments_song_idx on public.comments (song_id, created_at);

-- 3) 좋아요: 한 사람이 한 곡에 한 번
create table if not exists public.likes (
  song_id    uuid not null references public.songs(id) on delete cascade,
  owner      uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (song_id, owner)
);

-- 4) 갤러리 목록용 뷰: 곡 + 좋아요 수 + 댓글 수 + 원곡 제목
create or replace view public.song_list with (security_invoker = true) as
select s.id, s.title, s.author, s.parent, s.created_at, s.data,
       (select count(*) from public.likes l    where l.song_id = s.id)::int as likes,
       (select count(*) from public.comments c where c.song_id = s.id)::int as comments,
       (select p.title from public.songs p where p.id = s.parent)            as parent_title,
       s.owner                                                               -- 내 곡인지(지우기 버튼) 확인용
from public.songs s;

-- 5) 권한(Row Level Security): 누구나 읽기, 로그인한 사람(익명 포함)은 쓰기, 고치기·지우기는 자기 것만
alter table public.songs    enable row level security;
alter table public.comments enable row level security;
alter table public.likes    enable row level security;

drop policy if exists "songs: anyone reads"   on public.songs;
drop policy if exists "songs: insert own"     on public.songs;
drop policy if exists "songs: update own"     on public.songs;
drop policy if exists "songs: delete own"     on public.songs;
create policy "songs: anyone reads" on public.songs for select using (true);
create policy "songs: insert own"   on public.songs for insert to authenticated with check (owner = (select auth.uid()));
create policy "songs: update own"   on public.songs for update to authenticated using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
create policy "songs: delete own"   on public.songs for delete to authenticated using (owner = (select auth.uid()));

drop policy if exists "comments: anyone reads" on public.comments;
drop policy if exists "comments: insert own"   on public.comments;
drop policy if exists "comments: delete own"   on public.comments;
create policy "comments: anyone reads" on public.comments for select using (true);
create policy "comments: insert own"   on public.comments for insert to authenticated with check (owner = (select auth.uid()));
create policy "comments: delete own"   on public.comments for delete to authenticated using (owner = (select auth.uid()));

drop policy if exists "likes: anyone reads" on public.likes;
drop policy if exists "likes: insert own"   on public.likes;
drop policy if exists "likes: delete own"   on public.likes;
create policy "likes: anyone reads" on public.likes for select using (true);
create policy "likes: insert own"   on public.likes for insert to authenticated with check (owner = (select auth.uid()));
create policy "likes: delete own"   on public.likes for delete to authenticated using (owner = (select auth.uid()));

-- 6) 웹에서 이 표들에 접근하도록 허용 (실제로 무엇을 할 수 있는지는 위 권한 규칙이 정해요)
grant select on public.songs, public.comments, public.likes, public.song_list to anon, authenticated;
grant insert, update, delete on public.songs to authenticated;
grant insert, delete on public.comments, public.likes to authenticated;
