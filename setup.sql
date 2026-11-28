-- Sketchpad 갤러리 데이터베이스 설정 (v2: 곡 잠금 + 버전 기록)
-- Supabase 대시보드 → SQL Editor → New query 에 이 파일 전체를 붙여넣고 Run.
-- 처음 설치용이에요. 여러 번 실행해도 되지만, 이미 쌓인 곡이 있는 상태에서 표 구조를 바꾸지는 않아요.
--
-- 구조 한눈에 보기
--   songs          곡(= 저장소). 제목, 만든 사람, 잠금 여부
--   versions       곡의 버전(= commit). parent 로 이어져서 나무(갈래) 모양이 돼요. 한 번 저장된 버전은 고치거나 지울 수 없어요
--   song_secrets   잠긴 곡의 비밀번호(bcrypt 해시). 아무도 직접 읽을 수 없고 unlock_song 함수만 비교해요
--   song_members   비밀번호를 맞혀서 들어온 사람 목록
--   comments/likes 댓글과 좋아요
-- 누가 무엇을 할 수 있는지는 맨 아래 Row Level Security 규칙과 함수 안의 검사가 정해요.

create extension if not exists pgcrypto with schema extensions;

-- ---------- 표 ----------
create table if not exists public.songs (
  id         uuid primary key default gen_random_uuid(),
  owner      uuid not null default auth.uid(),
  author     text not null check (char_length(author) between 1 and 30),
  title      text not null check (char_length(title) between 1 and 80),
  locked     boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists songs_updated_idx on public.songs (updated_at desc);

create table if not exists public.versions (
  id         uuid primary key default gen_random_uuid(),
  song_id    uuid not null references public.songs(id) on delete cascade,
  parent     uuid references public.versions(id) on delete set null,      -- 이 버전이 어느 버전에서 출발했는지
  owner      uuid not null default auth.uid(),
  author     text not null check (char_length(author) between 1 and 30),
  message    text not null default '' check (char_length(message) <= 200),  -- 저장할 때 남긴 메모
  summary    text not null default '' check (char_length(summary) <= 300),  -- 자동으로 만든 변경 요약
  data       jsonb not null check (pg_column_size(data) < 300000),          -- 곡 전체 스냅샷
  created_at timestamptz not null default now()
);
create index if not exists versions_song_idx on public.versions (song_id, created_at);
create index if not exists versions_parent_idx on public.versions (parent);

create table if not exists public.song_secrets (
  song_id   uuid primary key references public.songs(id) on delete cascade,
  pass_hash text not null
);

create table if not exists public.song_members (
  song_id   uuid not null references public.songs(id) on delete cascade,
  member    uuid not null,
  joined_at timestamptz not null default now(),
  primary key (song_id, member)
);

create table if not exists public.unlock_attempts (           -- 틀린 비밀번호 기록(마구 대입 막기)
  song_id uuid not null references public.songs(id) on delete cascade,
  member  uuid not null,
  at      timestamptz not null default now()
);
create index if not exists unlock_attempts_idx on public.unlock_attempts (song_id, member, at);

create table if not exists public.comments (
  id         bigint generated always as identity primary key,
  song_id    uuid not null references public.songs(id) on delete cascade,
  owner      uuid not null default auth.uid(),
  author     text not null check (char_length(author) between 1 and 30),
  body       text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists comments_song_idx on public.comments (song_id, created_at);

create table if not exists public.likes (
  song_id    uuid not null references public.songs(id) on delete cascade,
  owner      uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (song_id, owner)
);

-- ---------- 도우미 함수 ----------
-- 지금 요청한 사람이 이 곡의 내용을 볼 수 있나? (잠기지 않았거나, 주인이거나, 비밀번호로 들어온 사람)
create or replace function public.can_access(p_song uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.songs s where s.id = p_song and (not s.locked or s.owner = (select auth.uid())))
      or exists (select 1 from public.song_members m where m.song_id = p_song and m.member = (select auth.uid()));
$$;

-- 버전이 어느 곡의 것인지 (새 버전의 parent 가 같은 곡인지 확인할 때 씀)
create or replace function public.version_song(p_version uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select song_id from public.versions where id = p_version;
$$;

-- 새 곡 만들기: 곡 + 첫 버전 (+ 비밀번호) 를 한 번에
create or replace function public.create_song(p_title text, p_author text, p_data jsonb, p_message text default '', p_password text default null)
returns json language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); sid uuid; vid uuid; pw text := nullif(p_password, '');
begin
  if uid is null then raise exception 'login required'; end if;
  if pw is not null and char_length(pw) not between 4 and 64 then raise exception 'password must be 4-64 characters'; end if;
  insert into public.songs (owner, author, title, locked) values (uid, p_author, p_title, pw is not null) returning id into sid;
  if pw is not null then
    insert into public.song_secrets (song_id, pass_hash) values (sid, extensions.crypt(pw, extensions.gen_salt('bf')));
  end if;
  insert into public.versions (song_id, parent, owner, author, message, summary, data)
    values (sid, null, uid, p_author, coalesce(p_message, ''), '처음 올림', p_data) returning id into vid;
  return json_build_object('song', sid, 'version', vid);
end $$;

-- 비밀번호로 곡 열기: 맞으면 멤버로 등록. 10분에 5번 넘게 틀리면 잠시 막아요
create or replace function public.unlock_song(p_song uuid, p_password text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); h text; fails int;
begin
  if uid is null then raise exception 'login required'; end if;
  if not exists (select 1 from public.songs where id = p_song) then raise exception 'song not found'; end if;
  select pass_hash into h from public.song_secrets where song_id = p_song;
  if h is null then return true; end if;
  select count(*) into fails from public.unlock_attempts where song_id = p_song and member = uid and at > now() - interval '10 minutes';
  if fails >= 5 then raise exception 'too many attempts'; end if;
  if extensions.crypt(coalesce(p_password, ''), h) = h then
    insert into public.song_members (song_id, member) values (p_song, uid) on conflict do nothing;
    return true;
  end if;
  insert into public.unlock_attempts (song_id, member) values (p_song, uid);
  return false;
end $$;

-- 곡 주인이 비밀번호를 걸거나 바꾸거나 풀기 (빈 값 = 잠금 해제). 이미 들어온 사람은 계속 볼 수 있어요
create or replace function public.set_song_password(p_song uuid, p_password text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); pw text := nullif(p_password, '');
begin
  if uid is null or not exists (select 1 from public.songs where id = p_song and owner = uid) then raise exception 'only the owner can change the lock'; end if;
  if pw is null then
    delete from public.song_secrets where song_id = p_song;
    update public.songs set locked = false where id = p_song;
  else
    if char_length(pw) not between 4 and 64 then raise exception 'password must be 4-64 characters'; end if;
    insert into public.song_secrets (song_id, pass_hash) values (p_song, extensions.crypt(pw, extensions.gen_salt('bf')))
      on conflict (song_id) do update set pass_hash = excluded.pass_hash;
    update public.songs set locked = true where id = p_song;
  end if;
end $$;

-- 새 버전이 생기면 곡의 updated_at 을 갱신 (갤러리 최신순 정렬용)
create or replace function public.touch_song() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.songs set updated_at = now() where id = new.song_id;
  return new;
end $$;
drop trigger if exists versions_touch_song on public.versions;
create trigger versions_touch_song after insert on public.versions for each row execute function public.touch_song();

-- ---------- 갤러리 목록 ----------
-- 제목·잠금·숫자(버전, 갈래, 참여자, 좋아요, 댓글)는 누구에게나 보이고,
-- 썸네일용 최신 곡 데이터(latest_data)는 볼 권한이 있는 사람에게만 채워져요.
drop view if exists public.song_list;
create view public.song_list as
select s.id, s.title, s.author, s.owner, s.locked, s.created_at, s.updated_at,
       (select count(*) from public.versions v where v.song_id = s.id)::int                       as versions,
       (select count(*) from public.versions v where v.song_id = s.id
          and not exists (select 1 from public.versions c where c.parent = v.id))::int            as branches,
       (select count(distinct v.owner) from public.versions v where v.song_id = s.id)::int        as contributors,
       (select count(*) from public.likes l where l.song_id = s.id)::int                          as likes,
       (select count(*) from public.comments c where c.song_id = s.id)::int                       as comments,
       public.can_access(s.id)                                                                    as access,
       case when public.can_access(s.id) then
         (select v.data from public.versions v where v.song_id = s.id order by v.created_at desc limit 1)
       end                                                                                        as latest_data
from public.songs s;

-- ---------- 권한 (Row Level Security) ----------
alter table public.songs           enable row level security;
alter table public.versions        enable row level security;
alter table public.song_secrets    enable row level security;   -- 정책 없음 = 아무도 직접 못 읽음
alter table public.song_members    enable row level security;
alter table public.unlock_attempts enable row level security;   -- 정책 없음
alter table public.comments        enable row level security;
alter table public.likes           enable row level security;

drop policy if exists "songs: anyone reads"  on public.songs;
drop policy if exists "songs: owner renames" on public.songs;
drop policy if exists "songs: owner deletes" on public.songs;
create policy "songs: anyone reads"  on public.songs for select using (true);
create policy "songs: owner renames" on public.songs for update to authenticated using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
create policy "songs: owner deletes" on public.songs for delete to authenticated using (owner = (select auth.uid()));

drop policy if exists "versions: readers"     on public.versions;
drop policy if exists "versions: add version" on public.versions;
create policy "versions: readers" on public.versions for select using (public.can_access(song_id));
create policy "versions: add version" on public.versions for insert to authenticated
  with check (owner = (select auth.uid()) and public.can_access(song_id) and parent is not null and public.version_song(parent) = song_id);

drop policy if exists "members: see own" on public.song_members;
create policy "members: see own" on public.song_members for select to authenticated using (member = (select auth.uid()));

drop policy if exists "comments: readers"   on public.comments;
drop policy if exists "comments: add"       on public.comments;
drop policy if exists "comments: own delete" on public.comments;
create policy "comments: readers"    on public.comments for select using (public.can_access(song_id));
create policy "comments: add"        on public.comments for insert to authenticated with check (owner = (select auth.uid()) and public.can_access(song_id));
create policy "comments: own delete" on public.comments for delete to authenticated using (owner = (select auth.uid()));

drop policy if exists "likes: anyone reads" on public.likes;
drop policy if exists "likes: add"          on public.likes;
drop policy if exists "likes: own delete"   on public.likes;
create policy "likes: anyone reads" on public.likes for select using (true);
create policy "likes: add"          on public.likes for insert to authenticated with check (owner = (select auth.uid()) and public.can_access(song_id));
create policy "likes: own delete"   on public.likes for delete to authenticated using (owner = (select auth.uid()));

-- ---------- 웹에서 접근 허용 범위 ----------
grant usage on schema public to anon, authenticated;
revoke all on public.song_secrets, public.unlock_attempts from anon, authenticated;
revoke all on public.songs, public.versions, public.song_members, public.comments, public.likes from anon, authenticated;
grant select on public.songs, public.versions, public.comments, public.likes, public.song_list to anon, authenticated;
grant select on public.song_members to authenticated;
grant update (title) on public.songs to authenticated;            -- 잠금은 함수로만 바꿀 수 있게 제목만 허용
grant delete on public.songs to authenticated;
grant insert on public.versions, public.comments, public.likes to authenticated;
grant delete on public.comments, public.likes to authenticated;

revoke execute on function public.create_song(text, text, jsonb, text, text), public.unlock_song(uuid, text),
                           public.set_song_password(uuid, text), public.touch_song(), public.version_song(uuid) from public, anon;
grant execute on function public.create_song(text, text, jsonb, text, text), public.unlock_song(uuid, text),
                          public.set_song_password(uuid, text), public.version_song(uuid) to authenticated;
grant execute on function public.can_access(uuid) to anon, authenticated;
