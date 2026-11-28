# Sketchpad 갤러리 — 내가 운영하는 작은 음악 사이트

Note Sketchpad(스튜디오)에 갤러리, 곡 잠금(비밀번호), 버전 기록(git처럼 갈래가 나뉘는 편곡 히스토리), 좋아요·댓글을 붙인 사이트예요.
Claude 계정 없이 링크만 있으면 열 수 있고, 잠긴 곡은 비밀번호를 아는 사람만 듣고 편곡할 수 있어요.

## 어떻게 돌아가나요

```
  친구 브라우저 ─┐                         ┌─ GitHub Pages (또는 Netlify): 파일 나눠 주는 곳
  내 브라우저 ───┼── ① 페이지 파일 받기 ──→│   index.html, studio.html, *.js, 샘플 mp3/wav
                │                          └─ 서버 프로그램 없음. 파일만 그대로 전달
                │
                └── ② 곡·버전·댓글 읽고 쓰기 ──→ Supabase (데이터베이스 + 로그인)
                       api.js가 담당                  songs / versions / comments / likes 표
                                                     잠금 확인과 권한 규칙은 데이터베이스가 직접 지킴(setup.sql)
```

- **화면과 소리는 전부 방문자의 브라우저에서** 만들어져요. 호스팅은 파일을 건네줄 뿐이에요.
- **데이터는 Supabase**의 Postgres 데이터베이스에 저장돼요. 브라우저가 api.js를 통해 직접 읽고 써요.
- **로그인은 익명**이에요. 처음 올리거나 비밀번호를 넣을 때 브라우저마다 보이지 않는 계정이 하나 생겨요.
- config.js가 비어 있으면 **데모 모드**예요. 모든 게 그 브라우저에만 저장돼서 혼자 눌러 보기에 좋아요.

## 곡, 잠금, 버전

| 사이트에서 | git에 빗대면 | 하는 일 |
|---|---|---|
| 사이트에 올리기 | 저장소 만들기 + 첫 commit | 지금 스튜디오의 곡이 v1이 돼요. 비밀번호를 걸 수 있어요 |
| 비밀번호로 열기 | 저장소 접근 권한 받기 | 맞히면 그 브라우저에서는 계속 들어올 수 있어요. 10분에 5번 넘게 틀리면 잠시 막혀요 |
| 이 버전에서 편곡하기 | checkout | 고른 버전이 내 작업 사본이 돼요 (이전 작업은 백업) |
| 새 버전 저장 | commit | 출발한 버전의 다음 버전으로 기록돼요. 바뀐 내용(예: `Bass +3 −1, BPM 60→56`)이 자동으로 요약돼요 |
| (자동) 갈래 | branch | 같은 버전에서 두 사람이 각자 저장하면 갈래가 나뉘어요 |
| 버전 기록 | git log --graph | 곡을 열면 나무 모양으로 보여요. 아무 버전이나 눌러 들어 볼 수 있어요 |

- 잠긴 곡은 갤러리에 **제목, 잠금 표시, 버전·갈래·참여자 수**만 보이고, 노트 내용은 비밀번호를 맞힌 사람과 올린 사람에게만 내려가요.
- 비밀번호는 데이터베이스 안에 **bcrypt로 암호화**돼 저장되고, 맞는지 확인도 데이터베이스가 해요. 사이트 코드(공개 저장소)에는 비밀번호가 없어요.
- **한 번 저장된 버전은 아무도 고치거나 지울 수 없어요.** 곡을 통째로 지우는 건 올린 사람만 할 수 있어요.
- 곡 주인은 **잠금 설정**에서 비밀번호를 바꾸거나 잠금을 풀 수 있어요. 바꿔도 이미 들어온 사람은 계속 볼 수 있어요.

## 1단계 — Supabase 만들기 (데이터베이스, 약 10분)

1. https://supabase.com 에 가입하고 **New project**를 만들어요. 이름은 아무거나, 지역은 Northeast Asia (Seoul)이 가까워요. 데이터베이스 비밀번호는 따로 적어 두세요(이 사이트에는 안 쓰여요).
2. 프로젝트가 준비되면 왼쪽 **SQL Editor → New query**에 `setup.sql` 내용 전체를 붙여넣고 **Run**. "Success"가 나오면 표와 규칙이 다 만들어진 거예요.
3. 왼쪽 **Authentication → Sign In / Providers**에서 **Anonymous sign-ins**(익명 로그인)를 켜고 저장해요. 이걸 안 켜면 올리기에서 "익명 로그인이 꺼져 있어요" 오류가 나요.
4. **Project Settings → API Keys**에서 **Publishable key**(`sb_publishable_...`)를 복사하고, 프로젝트 주소(`https://xxxx.supabase.co`, 대시보드의 Connect 버튼이나 Settings에 있어요)도 복사해요.
5. `config.js`에 두 값을 넣고 저장해요. GitHub에 올려 둔 상태라면 저장소에서 `config.js`를 열고 연필 아이콘(Edit)으로 고친 뒤 **Commit changes**를 누르면 돼요.

```js
window.SITE_CONFIG = {
  siteName: 'Sketchpad 갤러리',
  supabaseUrl: 'https://xxxx.supabase.co',
  supabaseKey: 'sb_publishable_xxxxxxxx'
};
```

> Publishable key는 원래 브라우저에 공개되는 용도라 사이트 파일에 들어가도 괜찮아요. 무엇을 할 수 있는지는 setup.sql의 규칙이 막아요.
> **Secret key(`sb_secret_...`)는 절대 넣지 마세요.** 그건 규칙을 무시하는 관리자 열쇠예요.

## 2단계 — 인터넷에 올리기

**GitHub Pages (지금 쓰는 방식):** 저장소 첫 화면 → **Add file → Upload files**에 이 폴더 안의 내용물을 끌어다 놓고 **Commit changes**. 같은 이름의 파일은 새 것으로 바뀌어요. 1~2분 뒤 사이트에 반영돼요.

**Netlify:** 로그인한 채로 https://app.netlify.com/drop 에 폴더를 끌어다 놓아요. 고친 뒤에는 그 프로젝트의 **Deploys** 페이지 맨 아래에 다시 놓으면 같은 주소로 바뀌어요.

어느 쪽이든 곡·버전·댓글은 Supabase에 있어서 파일을 다시 올려도 그대로 남아요.

## 3단계 — 친구에게 보내기

1. 스튜디오에서 곡을 만들고 **사이트에 올리기** → 비밀번호를 정해서 올려요.
2. **링크 복사**로 곡 링크를 받고, 링크와 비밀번호를 같이 알려 줘요.
3. 친구는 링크를 열고 비밀번호를 넣으면 버전 기록이 보이고, **이 버전에서 편곡하기**로 고쳐서 **새 버전 저장**을 할 수 있어요.

## 운영자로서 할 수 있는 것

- **모든 데이터 보기·지우기:** Supabase → **Table Editor**에서 songs / versions / comments 표를 볼 수 있고, 곡(songs의 줄)을 지우면 그 곡의 버전·댓글도 같이 지워져요.
- **곡 주인이 비밀번호를 잊었거나 브라우저를 바꿨을 때:** SQL Editor에서 아래를 실행하면 새 비밀번호로 바뀌어요 (`곡ID`는 Table Editor의 songs 표에서 복사).

```sql
insert into public.song_secrets (song_id, pass_hash)
values ('곡ID', extensions.crypt('새비밀번호', extensions.gen_salt('bf')))
on conflict (song_id) do update set pass_hash = excluded.pass_hash;
update public.songs set locked = true where id = '곡ID';
```

- **곡 데이터를 Claude에게 보여 주기:** 스튜디오 아래 "노트 데이터 (JSON)"을 복사해서 붙여넣으면 피드백을 받을 수 있어요.
- **사이트 이름·문구 바꾸기:** `config.js`의 `siteName`, 나머지 문구는 `index.html` 안의 한글 문장을 고치면 돼요.

## 알아 둘 한계 (시범용)

- **익명 계정은 브라우저에 묶여 있어요.** 브라우저 데이터를 지우거나 다른 기기에서 열면 새 사람으로 취급돼요. 잠긴 곡은 비밀번호를 한 번 더 넣으면 되고, 내가 올린 곡의 주인 권한(잠금 설정·지우기)은 원래 브라우저에만 있어요.
- **편곡을 합치는(merge) 기능은 없어요.** 갈래는 나뉘기만 하고, 마음에 드는 갈래의 버전에서 다시 편곡을 이어 가는 방식이에요.
- **Supabase 무료 프로젝트는 일주일 동안 아무도 안 쓰면 잠들어요(pause).** 대시보드에서 **Resume project**를 누르면 데이터 그대로 깨어나요.
- 진짜 공개 사이트로 키우려면: 익명 로그인 남용을 막는 CAPTCHA(Supabase가 권장), 신고·차단, 이메일 로그인 같은 걸 더해야 해요.

## 내 컴퓨터에서만 먼저 열어 보기

`index.html`을 더블클릭하면 브라우저 보안 때문에 샘플 소리가 안 불러와질 수 있어요. 이 폴더에서 터미널을 열고:

```
python -m http.server 8000
```

그다음 브라우저에서 http://localhost:8000 을 열면 돼요.

## 출처

- Grand piano: Salamander Grand Piano V3, Alexander Holm — CC BY 3.0
- 드럼: Versilian Community Sample Library — CC0
- 베이스: Karoryfer Black and Blue Basses — CC0
- vendor/supabase.js: supabase-js 2.119.0 — MIT (vendor/LICENSE-supabase-js.txt)
