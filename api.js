// api.js — 사이트가 서버와 이야기하는 유일한 통로 (v2: 곡 잠금 + 버전 기록).
// 화면(index.html, studio.html)은 window.API 의 함수만 부르고, 그 뒤가 Supabase인지 데모(브라우저 저장)인지는 몰라요.
//
// 곡(song) = 저장소, 버전(version) = commit. 버전마다 parent 가 있어서 나무 모양(갈래)이 돼요.
// 잠긴 곡은 비밀번호를 맞힌 사람(멤버)과 주인만 내용을 볼 수 있어요.
(function () {
  const cfg = window.SITE_CONFIG || {};
  const NICK = 'ms-nick';
  const nick = () => { try { return localStorage.getItem(NICK) || ''; } catch (e) { return ''; } };
  const setNick = n => { try { localStorage.setItem(NICK, String(n).slice(0, 30)); } catch (e) {} };

  // 사람이 읽을 수 있는 오류 문장으로 바꾸기
  function explain(err) {
    const m = String((err && (err.message || err.error_description || err.msg)) || err || '');
    if (/anonymous sign-ins are disabled/i.test(m)) return 'Supabase에서 익명 로그인이 꺼져 있어요. 대시보드 → Authentication → Sign In / Providers 에서 Anonymous sign-ins를 켜 주세요.';
    if (/too many attempts/i.test(m)) return '비밀번호를 여러 번 틀려서 잠시 막혔어요. 10분 뒤에 다시 해 주세요.';
    if (/only the owner/i.test(m)) return '곡을 올린 사람만 잠금을 바꿀 수 있어요.';
    if (/password must be/i.test(m)) return '비밀번호는 4~64자로 정해 주세요.';
    if (/song not found|JSON object requested, multiple \(or no\) rows/i.test(m)) return '이 곡을 찾을 수 없어요. 지워졌거나 주소가 잘못됐어요.';
    if (/relation .* does not exist|Could not find the (table|function)|schema cache/i.test(m)) return '데이터베이스가 준비되지 않았어요. 새 setup.sql을 Supabase SQL Editor에서 실행했는지 확인해 주세요.';
    if (/Invalid API key|No API key|apikey/i.test(m)) return 'config.js의 Supabase 키가 맞지 않아요. Publishable key를 다시 복사해 넣어 주세요.';
    if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return '서버에 연결하지 못했어요. 인터넷 연결이나 config.js의 주소를 확인해 주세요.';
    if (/row-level security|permission denied/i.test(m)) return '권한이 없어요. 잠긴 곡이면 비밀번호로 먼저 열어 주세요.';
    if (/check constraint/i.test(m)) return '입력 길이를 확인해 주세요. (제목 1~80자, 닉네임 1~30자, 메모 200자, 댓글 1~1000자)';
    return m || '알 수 없는 오류가 났어요.';
  }
  const fail = e => { const x = new Error(explain(e)); x.raw = e; throw x; };
  const VCOLS = 'id,parent,author,owner,message,summary,created_at';

  // ---------------- 서버 모드: Supabase ----------------
  function server() {
    const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey);
    let uid = null;
    async function user() {                      // 처음 쓰기 직전에 익명 로그인(이 브라우저에 기억됨)
      if (uid) return uid;
      let { data: { session } } = await sb.auth.getSession();
      if (!session) { const r = await sb.auth.signInAnonymously(); if (r.error) fail(r.error); session = r.data.session; }
      uid = session.user.id; return uid;
    }
    const ok = r => { if (r.error) fail(r.error); return r.data; };
    return {
      mode: 'server', nick, setNick, explain,
      async myId() { const { data: { session } } = await sb.auth.getSession(); return session ? session.user.id : null; },
      async list(sort) {
        let q = sb.from('song_list').select('*').limit(100);
        q = sort === 'likes' ? q.order('likes', { ascending: false }).order('updated_at', { ascending: false }) : q.order('updated_at', { ascending: false });
        return ok(await q);
      },
      async get(id) { return ok(await sb.from('song_list').select('*').eq('id', id).single()); },
      async versions(id) { return ok(await sb.from('versions').select(VCOLS).eq('song_id', id).order('created_at')); },
      async versionData(vid) { return ok(await sb.from('versions').select('data').eq('id', vid).single()).data; },
      async unlock(id, password) { await user(); return ok(await sb.rpc('unlock_song', { p_song: id, p_password: password })) === true; },
      async createSong({ title, data, message, password }) {
        await user();
        return ok(await sb.rpc('create_song', { p_title: title, p_author: nick() || '이름 없음', p_data: data, p_message: message || '', p_password: password || null }));
      },
      async commit({ song, parent, data, message, summary }) {
        await user();
        return ok(await sb.from('versions').insert({ song_id: song, parent, author: nick() || '이름 없음', message: message || '', summary: summary || '', data }).select(VCOLS).single());
      },
      async setPassword(id, password) { await user(); ok(await sb.rpc('set_song_password', { p_song: id, p_password: password || '' })); },
      async remove(id) { await user(); const r = await sb.from('songs').delete().eq('id', id).select('id'); if (r.error) fail(r.error); if (!r.data.length) fail('내가 올린 곡만 지울 수 있어요.'); },
      async liked(id) {                          // 아직 로그인 안 한 방문자는 좋아요를 누른 적이 없으니 계정을 만들지 않아요
        const { data: { session } } = await sb.auth.getSession(); if (!session) return false;
        return ok(await sb.from('likes').select('song_id').eq('song_id', id).eq('owner', session.user.id)).length > 0;
      },
      async setLike(id, on) {
        const u = await user();
        if (on) ok(await sb.from('likes').insert({ song_id: id }));
        else ok(await sb.from('likes').delete().eq('song_id', id).eq('owner', u));
      },
      async likeCount(id) { const r = await sb.from('likes').select('*', { count: 'exact', head: true }).eq('song_id', id); if (r.error) fail(r.error); return r.count || 0; },
      async comments(id) { return ok(await sb.from('comments').select('id,author,body,created_at').eq('song_id', id).order('created_at')); },
      async comment(id, body) { await user(); return ok(await sb.from('comments').insert({ song_id: id, author: nick() || '이름 없음', body }).select('id,author,body,created_at').single()); }
    };
  }

  // ---------------- 데모 모드: 이 브라우저에만 저장 ----------------
  // 서버와 같은 규칙(잠금, 멤버, 버전 나무)을 브라우저 안에서 흉내 내요. 다른 사람에게는 보이지 않아요.
  function demo() {
    const K = 'ms-demo-db', UID = 'ms-demo-uid';
    const empty = () => ({ v: 2, songs: [], versions: [], secrets: {}, members: [], attempts: [], comments: [], likes: [] });
    function load() {
      let d; try { d = JSON.parse(localStorage.getItem(K)); } catch (e) { d = null; }
      if (!d) return empty();
      if (d.v !== 2) {                            // v1(버전 없던 시절) 데이터를 옮겨 와요: 곡마다 첫 버전 하나
        const n = empty();
        for (const s of d.songs || []) {
          n.songs.push({ id: s.id, owner: s.owner, author: s.author, title: s.title, locked: false, created_at: s.created_at, updated_at: s.created_at });
          n.versions.push({ id: rid(), song_id: s.id, parent: null, owner: s.owner, author: s.author, message: '', summary: '처음 올림', data: s.data, created_at: s.created_at });
        }
        n.comments = (d.comments || []).filter(c => n.songs.some(s => s.id === c.song_id));
        n.likes = (d.likes || []).filter(l => n.songs.some(s => s.id === l.song_id));
        store(n); return n;
      }
      return Object.assign(empty(), d);
    }
    const store = d => { try { localStorage.setItem(K, JSON.stringify(d)); } catch (e) { fail('브라우저 저장 공간이 가득 찼어요.'); } };
    const uid = () => { let u = null; try { u = localStorage.getItem(UID); if (!u) { u = 'demo-' + Math.random().toString(36).slice(2); localStorage.setItem(UID, u); } } catch (e) { u = 'demo'; } return u; };
    function rid() { return crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now() + '-' + Math.random().toString(36).slice(2); }
    const now = () => new Date().toISOString();
    async function hash(salt, pw) {
      const txt = salt + '|' + pw;
      if (crypto.subtle) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(txt)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }
      return txt;
    }
    const len = (v, a, b, what) => { v = String(v == null ? '' : v).trim(); if (v.length < a || v.length > b) fail(`${what}은(는) ${a}~${b}자로 적어 주세요.`); return v; };
    const can = (d, id) => { const s = d.songs.find(x => x.id === id); return !!s && (!s.locked || s.owner === uid() || d.members.some(m => m.song_id === id && m.member === uid())); };
    function row(d, s) {
      const vs = d.versions.filter(v => v.song_id === s.id), access = can(d, s.id);
      const latest = vs.slice().sort((a, b) => a.created_at < b.created_at ? 1 : -1)[0];
      return {
        id: s.id, title: s.title, author: s.author, owner: s.owner, locked: s.locked, created_at: s.created_at, updated_at: s.updated_at,
        versions: vs.length, branches: vs.filter(v => !vs.some(c => c.parent === v.id)).length,
        contributors: new Set(vs.map(v => v.owner)).size,
        likes: d.likes.filter(l => l.song_id === s.id).length, comments: d.comments.filter(c => c.song_id === s.id).length,
        access, latest_data: access && latest ? latest.data : null
      };
    }
    const meta = v => ({ id: v.id, parent: v.parent, author: v.author, owner: v.owner, message: v.message, summary: v.summary, created_at: v.created_at });
    async function setSecret(d, id, pw) { const salt = Math.random().toString(36).slice(2); d.secrets[id] = { salt, hash: await hash(salt, pw) }; }
    return {
      mode: 'demo', nick, setNick, explain,
      async myId() { return uid(); },
      async list(sort) {
        const d = load(), r = d.songs.map(s => row(d, s));
        r.sort((a, b) => sort === 'likes' ? (b.likes - a.likes) || (b.updated_at < a.updated_at ? -1 : 1) : (b.updated_at < a.updated_at ? -1 : 1));
        return r.slice(0, 100);
      },
      async get(id) { const d = load(), s = d.songs.find(x => x.id === id); if (!s) fail('이 곡을 찾을 수 없어요. (데모 모드에서는 다른 브라우저의 곡을 볼 수 없어요)'); return row(d, s); },
      async versions(id) { const d = load(); if (!can(d, id)) return []; return d.versions.filter(v => v.song_id === id).sort((a, b) => a.created_at < b.created_at ? -1 : 1).map(meta); },
      async versionData(vid) { const d = load(), v = d.versions.find(x => x.id === vid); if (!v || !can(d, v.song_id)) fail('이 곡을 찾을 수 없어요.'); return v.data; },
      async unlock(id, pw) {
        const d = load(); if (!d.songs.some(s => s.id === id)) fail('song not found');
        const sec = d.secrets[id]; if (!sec) return true;
        const recent = d.attempts.filter(a => a.song_id === id && a.member === uid() && Date.now() - a.at < 600000).length;
        if (recent >= 5) fail('too many attempts');
        if (await hash(sec.salt, String(pw || '')) === sec.hash) { if (!d.members.some(m => m.song_id === id && m.member === uid())) d.members.push({ song_id: id, member: uid() }); store(d); return true; }
        d.attempts.push({ song_id: id, member: uid(), at: Date.now() }); store(d); return false;
      },
      async createSong({ title, data, message, password }) {
        const d = load(), pw = String(password || '');
        if (pw && (pw.length < 4 || pw.length > 64)) fail('password must be 4-64 characters');
        const t = now(), s = { id: rid(), owner: uid(), author: len(nick() || '이름 없음', 1, 30, '닉네임'), title: len(title, 1, 80, '제목'), locked: !!pw, created_at: t, updated_at: t };
        const v = { id: rid(), song_id: s.id, parent: null, owner: uid(), author: s.author, message: String(message || '').slice(0, 200), summary: '처음 올림', data, created_at: t };
        if (pw) await setSecret(d, s.id, pw);
        d.songs.push(s); d.versions.push(v); store(d); return { song: s.id, version: v.id };
      },
      async commit({ song, parent, data, message, summary }) {
        const d = load(), s = d.songs.find(x => x.id === song);
        if (!s || !can(d, song)) fail('permission denied');
        const p = d.versions.find(v => v.id === parent); if (!p || p.song_id !== song) fail('permission denied');
        const v = { id: rid(), song_id: song, parent, owner: uid(), author: len(nick() || '이름 없음', 1, 30, '닉네임'), message: String(message || '').slice(0, 200), summary: String(summary || '').slice(0, 300), data, created_at: now() };
        d.versions.push(v); s.updated_at = v.created_at; store(d); return meta(v);
      },
      async setPassword(id, pw) {
        const d = load(), s = d.songs.find(x => x.id === id); if (!s || s.owner !== uid()) fail('only the owner can change the lock');
        pw = String(pw || '');
        if (!pw) { delete d.secrets[id]; s.locked = false; }
        else { if (pw.length < 4 || pw.length > 64) fail('password must be 4-64 characters'); await setSecret(d, id, pw); s.locked = true; }
        store(d);
      },
      async remove(id) {
        const d = load(), s = d.songs.find(x => x.id === id); if (!s || s.owner !== uid()) fail('내가 올린 곡만 지울 수 있어요.');
        d.songs = d.songs.filter(x => x.id !== id); d.versions = d.versions.filter(v => v.song_id !== id); d.comments = d.comments.filter(c => c.song_id !== id);
        d.likes = d.likes.filter(l => l.song_id !== id); d.members = d.members.filter(m => m.song_id !== id); delete d.secrets[id]; store(d);
      },
      async liked(id) { return load().likes.some(l => l.song_id === id && l.owner === uid()); },
      async setLike(id, on) { const d = load(); if (on && !can(d, id)) fail('permission denied'); d.likes = d.likes.filter(l => !(l.song_id === id && l.owner === uid())); if (on) d.likes.push({ song_id: id, owner: uid() }); store(d); },
      async likeCount(id) { return load().likes.filter(l => l.song_id === id).length; },
      async comments(id) { const d = load(); if (!can(d, id)) return []; return d.comments.filter(c => c.song_id === id).sort((a, b) => a.created_at < b.created_at ? -1 : 1); },
      async comment(id, body) { const d = load(); if (!can(d, id)) fail('permission denied'); const c = { id: Date.now(), song_id: id, owner: uid(), author: nick() || '이름 없음', body: len(body, 1, 1000, '댓글'), created_at: now() }; d.comments.push(c); store(d); return c; }
    };
  }

  // 설정이 있으면 서버, 없으면 데모. 설정은 있는데 라이브러리를 못 불러오면 모든 호출이 이유를 알려 줘요.
  if (cfg.supabaseUrl && cfg.supabaseKey) {
    if (window.supabase && window.supabase.createClient) window.API = server();
    else {
      const e = () => Promise.reject(new Error('서버 라이브러리(vendor/supabase.js)를 불러오지 못했어요.'));
      window.API = { mode: 'error', nick, setNick, explain };
      for (const k of ['myId', 'list', 'get', 'versions', 'versionData', 'unlock', 'createSong', 'commit', 'setPassword', 'remove', 'liked', 'setLike', 'likeCount', 'comments', 'comment']) window.API[k] = e;
    }
  } else window.API = demo();
})();
