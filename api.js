// api.js — 사이트가 서버와 이야기하는 유일한 통로.
// 화면(index.html, studio.html)은 window.API 의 함수만 부르고, 그 뒤가 Supabase인지 데모(브라우저 저장)인지는 몰라요.
(function () {
  const cfg = window.SITE_CONFIG || {};
  const NICK = 'ms-nick';
  const nick = () => { try { return localStorage.getItem(NICK) || ''; } catch (e) { return ''; } };
  const setNick = n => { try { localStorage.setItem(NICK, String(n).slice(0, 30)); } catch (e) {} };

  // 사람이 읽을 수 있는 오류 문장으로 바꾸기
  function explain(err) {
    const m = String((err && (err.message || err.error_description || err.msg)) || err || '');
    if (/anonymous sign-ins are disabled/i.test(m)) return 'Supabase에서 익명 로그인이 꺼져 있어요. 대시보드 → Authentication → Sign In / Providers 에서 Anonymous sign-ins를 켜 주세요.';
    if (/relation .* does not exist|Could not find the table|schema cache/i.test(m)) return '데이터베이스 표가 없어요. setup.sql을 Supabase SQL Editor에서 실행했는지 확인해 주세요.';
    if (/Invalid API key|No API key|apikey/i.test(m)) return 'config.js의 Supabase 키가 맞지 않아요. Publishable key를 다시 복사해 넣어 주세요.';
    if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return '서버에 연결하지 못했어요. 인터넷 연결이나 config.js의 주소를 확인해 주세요.';
    if (/row-level security|permission denied/i.test(m)) return '권한이 없어서 저장하지 못했어요. (setup.sql의 권한 규칙을 확인해 주세요)';
    if (/check constraint/i.test(m)) return '입력 길이를 확인해 주세요. (제목 1~80자, 닉네임 1~30자, 댓글 1~1000자)';
    return m || '알 수 없는 오류가 났어요.';
  }
  const fail = e => { const x = new Error(explain(e)); x.raw = e; throw x; };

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
      async me() { return { id: await user(), nick: nick() }; },
      async myId() { const { data: { session } } = await sb.auth.getSession(); return session ? session.user.id : null; },
      async remove(id) { await user(); const r = await sb.from('songs').delete().eq('id', id).select('id'); if (r.error) fail(r.error); if (!r.data.length) fail('내가 올린 곡만 지울 수 있어요.'); },
      async list(sort) {
        let q = sb.from('song_list').select('*').limit(100);
        q = sort === 'likes' ? q.order('likes', { ascending: false }).order('created_at', { ascending: false }) : q.order('created_at', { ascending: false });
        return ok(await q);
      },
      async get(id) { return ok(await sb.from('song_list').select('*').eq('id', id).single()); },
      async publish({ title, data, parent }) {
        await user();
        return ok(await sb.from('songs').insert({ title, author: nick() || '이름 없음', data, parent: parent || null }).select('id').single());
      },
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
      async comment(id, body) { await user(); return ok(await sb.from('comments').insert({ song_id: id, author: nick() || '이름 없음', body }).select('id,author,body,created_at').single()); },
      async forks(id) { return ok(await sb.from('song_list').select('id,title,author,created_at').eq('parent', id).order('created_at')); }
    };
  }

  // ---------------- 데모 모드: 이 브라우저에만 저장 ----------------
  function demo() {
    const K = 'ms-demo-db', UID = 'ms-demo-uid';
    const load = () => { try { return JSON.parse(localStorage.getItem(K)) || { songs: [], comments: [], likes: [] }; } catch (e) { return { songs: [], comments: [], likes: [] }; } };
    const store = d => { try { localStorage.setItem(K, JSON.stringify(d)); } catch (e) { fail('브라우저 저장 공간이 가득 찼어요.'); } };
    const uid = () => { let u = null; try { u = localStorage.getItem(UID); if (!u) { u = 'demo-' + Math.random().toString(36).slice(2); localStorage.setItem(UID, u); } } catch (e) { u = 'demo'; } return u; };
    const rid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now() + '-' + Math.random().toString(36).slice(2));
    const row = (d, s) => ({
      id: s.id, title: s.title, author: s.author, parent: s.parent, created_at: s.created_at, data: s.data,
      owner: s.owner,
      likes: d.likes.filter(l => l.song_id === s.id).length,
      comments: d.comments.filter(c => c.song_id === s.id).length,
      parent_title: (d.songs.find(p => p.id === s.parent) || {}).title || null
    });
    const len = (v, a, b, what) => { v = String(v || '').trim(); if (v.length < a || v.length > b) fail(`${what}은(는) ${a}~${b}자로 적어 주세요.`); return v; };
    return {
      mode: 'demo', nick, setNick, explain,
      async me() { return { id: uid(), nick: nick() }; },
      async myId() { return uid(); },
      async remove(id) {
        const d = load(), s = d.songs.find(x => x.id === id); if (!s || s.owner !== uid()) fail('내가 올린 곡만 지울 수 있어요.');
        d.songs = d.songs.filter(x => x.id !== id); d.comments = d.comments.filter(c => c.song_id !== id); d.likes = d.likes.filter(l => l.song_id !== id);
        d.songs.forEach(x => { if (x.parent === id) x.parent = null; }); store(d);
      },
      async list(sort) {
        const d = load(); let r = d.songs.map(s => row(d, s));
        r.sort((a, b) => sort === 'likes' ? (b.likes - a.likes) || (b.created_at < a.created_at ? -1 : 1) : (b.created_at < a.created_at ? -1 : 1));
        return r.slice(0, 100);
      },
      async get(id) { const d = load(), s = d.songs.find(x => x.id === id); if (!s) fail('이 곡을 찾을 수 없어요. (데모 모드에서는 다른 브라우저의 곡을 볼 수 없어요)'); return row(d, s); },
      async publish({ title, data, parent }) {
        const d = load(), s = { id: rid(), owner: uid(), author: len(nick() || '이름 없음', 1, 30, '닉네임'), title: len(title, 1, 80, '제목'), data, parent: parent || null, created_at: new Date().toISOString() };
        d.songs.push(s); store(d); return { id: s.id };
      },
      async liked(id) { return load().likes.some(l => l.song_id === id && l.owner === uid()); },
      async setLike(id, on) { const d = load(); d.likes = d.likes.filter(l => !(l.song_id === id && l.owner === uid())); if (on) d.likes.push({ song_id: id, owner: uid() }); store(d); },
      async likeCount(id) { return load().likes.filter(l => l.song_id === id).length; },
      async comments(id) { return load().comments.filter(c => c.song_id === id).sort((a, b) => a.created_at < b.created_at ? -1 : 1); },
      async comment(id, body) { const d = load(), c = { id: Date.now(), song_id: id, owner: uid(), author: nick() || '이름 없음', body: len(body, 1, 1000, '댓글'), created_at: new Date().toISOString() }; d.comments.push(c); store(d); return c; },
      async forks(id) { const d = load(); return d.songs.filter(s => s.parent === id).map(s => ({ id: s.id, title: s.title, author: s.author, created_at: s.created_at })); }
    };
  }

  // 설정이 있으면 서버, 없으면 데모. 설정은 있는데 라이브러리를 못 불러오면 모든 호출이 이유를 알려 줘요.
  if (cfg.supabaseUrl && cfg.supabaseKey) {
    if (window.supabase && window.supabase.createClient) window.API = server();
    else { const e = () => Promise.reject(new Error('서버 라이브러리(vendor/supabase.js)를 불러오지 못했어요.')); window.API = { mode: 'error', nick, setNick, explain, me: e, myId: e, remove: e, list: e, get: e, publish: e, liked: e, setLike: e, likeCount: e, comments: e, comment: e, forks: e }; }
  } else window.API = demo();
})();
