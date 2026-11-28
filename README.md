# Sketchpad 갤러리 — 내가 운영하는 작은 음악 사이트

Note Sketchpad(스튜디오)에 "사이트에 올리기 · 갤러리 · 좋아요 · 댓글 · 가져와서 고치기(fork)"를 붙인 시범 사이트예요.
Claude 계정 없이 링크만 있으면 누구나 열 수 있어요.

## 어떻게 돌아가나요

```
  친구 브라우저 ─┐                         ┌─ Netlify (파일 나눠 주는 곳)
  내 브라우저 ───┼── ① 페이지 파일 받기 ──→│   index.html, studio.html, *.js, 샘플 mp3/wav
                │                          └─ 서버 프로그램 없음. 파일만 그대로 전달
                │
                └── ② 곡·댓글·좋아요 읽고 쓰기 ──→ Supabase (데이터베이스 + 로그인)
                       api.js가 담당                  songs / comments / likes 표
                                                     누가 무엇을 할 수 있는지는 setup.sql의 규칙(RLS)이 정함
```

- **화면과 소리는 전부 방문자의 브라우저에서** 만들어져요. Netlify는 파일을 건네줄 뿐이에요.
- **데이터는 Supabase**의 Postgres 데이터베이스에 저장돼요. 브라우저가 api.js를 통해 직접 읽고 써요.
- **로그인은 익명**이에요. 처음 올리거나 좋아요·댓글을 누를 때 브라우저마다 보이지 않는 계정이 하나 생기고, 그 계정으로 "내 곡만 지우기" 같은 규칙이 지켜져요.
- config.js가 비어 있으면 **데모 모드**로 돌아가요. 모든 게 그 브라우저에만 저장돼서 혼자 눌러 보기에 좋아요.

## 폴더 구성

| 파일 | 하는 일 |
|---|---|
| `index.html` | 갤러리. 올라온 곡 목록(최신순·좋아요순), 카드마다 작은 piano roll 그림 |
| `studio.html` | 스튜디오(Note Sketchpad) + 사이트 기능 버튼 |
| `studio-site.js` | 스튜디오와 사이트를 잇는 부분: 올리기, 남의 곡 보기, 가져오기, 좋아요, 댓글, 지우기 |
| `api.js` | 서버와 이야기하는 유일한 통로. Supabase 모드 / 데모 모드 |
| `config.js` | **여기에 Supabase 주소와 키를 넣어요** (사이트 이름도 여기서 바꿔요) |
| `setup.sql` | 데이터베이스 표와 권한 규칙. Supabase에서 한 번 실행 |
| `vendor/supabase.js` | Supabase 공식 브라우저 라이브러리 (MIT 라이선스) |
| `salamander/`, `drums/`, `bass/` | 악기 샘플 |

## 1단계 — Supabase 만들기 (데이터베이스, 약 10분)

1. https://supabase.com 에 가입하고 **New project**를 만들어요. 이름은 아무거나, 지역은 Northeast Asia (Seoul)이 가까워요. 데이터베이스 비밀번호는 따로 적어 두세요(이 사이트에는 안 쓰여요).
2. 프로젝트가 준비되면 왼쪽 **SQL Editor → New query**에 `setup.sql` 내용 전체를 붙여넣고 **Run**. "Success"가 나오면 표 3개(songs, comments, likes)가 생긴 거예요. 여러 번 실행해도 괜찮아요.
3. 왼쪽 **Authentication → Sign In / Providers**에서 **Anonymous sign-ins**(익명 로그인)를 켜고 저장해요. 이걸 안 켜면 올리기에서 "익명 로그인이 꺼져 있어요" 오류가 나요.
4. **Project Settings → API Keys**에서 **Publishable key**(`sb_publishable_...`)를 복사하고, 프로젝트 주소(`https://xxxx.supabase.co`, 대시보드의 Connect 버튼이나 Settings에 있어요)도 복사해요.
5. `config.js`를 메모장으로 열어서 두 값을 넣고 저장해요.

```js
window.SITE_CONFIG = {
  siteName: 'Sketchpad 갤러리',
  supabaseUrl: 'https://xxxx.supabase.co',
  supabaseKey: 'sb_publishable_xxxxxxxx'
};
```

> Publishable key는 원래 브라우저에 공개되는 용도라 사이트 파일에 들어가도 괜찮아요. 무엇을 할 수 있는지는 setup.sql의 규칙이 막아요.
> **Secret key(`sb_secret_...`)는 절대 넣지 마세요.** 그건 규칙을 무시하는 관리자 열쇠예요.

## 2단계 — 인터넷에 올리기 (Netlify, 약 5분)

1. https://app.netlify.com 에 가입하고 로그인해요 (GitHub 계정 없어도 이메일로 돼요).
2. 로그인한 채로 https://app.netlify.com/drop 에 들어가거나 **Projects** 페이지 아래쪽의 끌어다 놓기 칸에, 이 폴더를 통째로 끌어다 놓아요. (ZIP으로 받았다면 먼저 압축을 풀고 폴더째로 놓아요.)
3. 몇 초 뒤 `https://무작위이름.netlify.app` 주소가 생겨요. 프로젝트 설정에서 이름을 바꾸면 주소 앞부분도 바뀌어요.

로그인하지 않고도 올라가긴 하지만 임시 사이트라 곧 사라질 수 있으니, 꼭 로그인한 상태에서 올리세요.

**파일을 고친 뒤 다시 올리기:** Netlify의 그 프로젝트 → **Deploys** 페이지 맨 아래 끌어다 놓기 칸에 폴더를 다시 놓으면 같은 주소로 바뀌어요. 데이터베이스(곡·댓글)는 Supabase에 있어서 그대로 남아요.

## 3단계 — 친구에게 보내기

- 갤러리 주소(`https://내이름.netlify.app`)를 보내거나,
- 특정 곡 링크(스튜디오에서 곡을 열고 **링크 복사**)를 보내면 그 곡이 바로 열려요.

친구는 가입 없이 들어보고, 닉네임만 적고 댓글·좋아요·올리기를 할 수 있어요.

## 운영자로서 할 수 있는 것

- **모든 데이터 보기·지우기:** Supabase → **Table Editor**에서 songs / comments / likes 표를 엑셀처럼 볼 수 있고, 줄을 지우면 사이트에서도 사라져요(관리자 화면이라 규칙과 상관없이 다 돼요).
- **곡 데이터를 Claude에게 보여 주기:** 스튜디오 아래 "노트 데이터 (JSON)"을 복사해서 붙여넣으면 피드백을 받을 수 있어요.
- **사이트 이름·문구 바꾸기:** `config.js`의 `siteName`, 나머지 문구는 `index.html` 안의 한글 문장을 고치면 돼요.

## 알아 둘 한계 (시범용)

- **익명 계정은 브라우저에 묶여 있어요.** 브라우저 데이터를 지우거나 다른 기기에서 열면 새 사람으로 취급돼서, 예전에 올린 곡을 그 기기에서는 지울 수 없어요. (운영자는 Table Editor에서 지울 수 있어요.)
- **올린 곡은 고치지 않고 새로 올려요.** 고친 버전을 올리면 새 곡이 하나 더 생겨요.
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
