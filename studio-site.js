// studio-site.js — 스튜디오(악기)와 사이트(갤러리·서버)를 잇는 부분.
// 악기 쪽은 window.SKETCH, 서버 쪽은 window.API 만 써요.
(function () {
  const $ = s => document.querySelector(s);
  const A = window.API, K = window.SKETCH, cfg = window.SITE_CONFIG || {};
  const PARENT = 'ms-parent', LASTTITLE = 'ms-last-title';
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const day = t => new Date(t).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' });
  const when = t => new Date(t).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const ls = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }, del(k) { try { localStorage.removeItem(k); } catch (e) {} } };
  const songUrl = id => new URL('studio.html#song=' + id, location.href).href;
  // 사이트 쪽 알림은 위쪽 줄에 8초 동안 보여요 (악기 쪽 상태 줄과 따로)
  let msgT = 0;
  function say(m, bad) { const el = $('#siteMsg'); el.textContent = m; el.classList.toggle('bad', !!bad); clearTimeout(msgT); msgT = setTimeout(() => { el.textContent = ''; }, bad ? 12000 : 8000); }
  async function copy(text, done) {
    try { await navigator.clipboard.writeText(text); say(done || '링크를 복사했어요.'); }
    catch (e) { say('복사가 막혀 있어요. 이 주소를 직접 복사하세요: ' + text); }
  }

  // ---- 위쪽 줄: 사이트 이름, 모드 표시, 가져온 곡 표시
  $('#siteName').textContent = cfg.siteName || 'Sketchpad 갤러리';
  const badge = $('#modeBadge');
  if (A.mode === 'server') { badge.textContent = '서버 연결됨'; badge.classList.add('on'); }
  else if (A.mode === 'demo') { badge.textContent = '데모 모드 · 이 브라우저에만 저장'; badge.title = 'config.js에 Supabase 주소와 키를 넣으면 친구와 같이 쓰는 서버 모드가 돼요.'; }
  else { badge.textContent = '설정 오류'; badge.classList.add('err'); }
  function showFork() { const p = ls.get(PARENT); $('#forkInfo').textContent = p && !K.isViewing() ? `↳ ${p.author}님의 '${p.title}'에서 가져온 곡` : ''; }

  // ---- 남의 곡 보기: studio.html#song=<id>
  let cur = null, liked = false;
  const songId = () => { const m = /[#&]song=([\w-]+)/.exec(location.hash); return m ? m[1] : null; };
  function clearHash() { history.replaceState(null, '', location.pathname + location.search); }
  async function openFromHash() {
    const id = songId();
    if (!id) { if (K.isViewing()) leaveView(); return; }
    K.setStatus('곡을 불러오는 중…');
    try {
      const row = await A.get(id);
      cur = row; K.view(row.data);
      $('#vTitle').textContent = row.title;
      $('#vWho').innerHTML = `${esc(row.author)} · ${day(row.created_at)}` + (row.parent ? ` · ↳ <a href="#song=${esc(row.parent)}">${esc(row.parent_title || '원곡')}</a>에서 가져옴` : '');
      $('#vLikeN').textContent = row.likes; $('#vCmtN').textContent = row.comments;
      $('#viewP').hidden = false; showFork(); document.title = row.title + ' · ' + (cfg.siteName || 'Sketchpad 갤러리');
      say(`${row.author}님의 곡을 열었어요. 재생해 보고, 고치고 싶으면 "내 작업으로 가져오기"를 누르세요.`);
      liked = false; setLiked(); disarm(); $('#vDel').hidden = true;
      A.myId().then(me => { if (cur && cur.id === id) $('#vDel').hidden = !me || me !== row.owner; }).catch(() => {});
      A.liked(id).then(v => { if (cur && cur.id === id) { liked = v; setLiked(); } }).catch(() => {});
      if (!$('#drawer').hidden) loadComments();
    } catch (e) {
      clearHash(); K.setStatus(K.isViewing() ? '사이트의 곡을 보는 중 · 고쳐 봐도 내 작업에는 저장되지 않아요' : '이 브라우저에 자동 저장돼요'); say(e.message, true);
    }
  }
  function leaveView() { cur = null; $('#viewP').hidden = true; $('#drawer').hidden = true; K.leave(); showFork(); document.title = '스튜디오 · ' + (cfg.siteName || 'Sketchpad 갤러리'); }
  window.addEventListener('hashchange', openFromHash);

  $('#vBack').addEventListener('click', () => { clearHash(); leaveView(); say('내 작업으로 돌아왔어요.'); });
  $('#vFork').addEventListener('click', () => {
    if (!cur) return;
    ls.set(PARENT, { id: cur.id, title: cur.title, author: cur.author });
    ls.set(LASTTITLE, cur.title + ' 변주');
    const had = K.adopt(); cur = null; $('#viewP').hidden = true; $('#drawer').hidden = true; clearHash(); showFork();
    say('내 작업으로 가져왔어요. 이제 고친 내용이 저장되고, 올리면 원곡과 연결돼요.' + (had ? ' 이전 작업은 아래 JSON 패널의 "백업 불러오기"로 되찾을 수 있어요.' : ''));
  });
  $('#vLink').addEventListener('click', () => { if (cur) copy(songUrl(cur.id)); });

  // ---- 내 곡 지우기: 실수 방지로 두 번 눌러야 지워져요
  let armT = 0;
  function disarm() { const b = $('#vDel'); b.classList.remove('arm'); b.textContent = '내 곡 지우기'; clearTimeout(armT); }
  $('#vDel').addEventListener('click', async () => {
    const b = $('#vDel'); if (!cur) return;
    if (!b.classList.contains('arm')) { b.classList.add('arm'); b.textContent = '정말 지울까요? 한 번 더 누르세요'; armT = setTimeout(disarm, 4000); return; }
    disarm(); b.disabled = true;
    try { await A.remove(cur.id); const t = cur.title; clearHash(); leaveView(); say(`'${t}'을(를) 사이트에서 지웠어요. 댓글과 좋아요도 같이 지워졌어요.`); }
    catch (e) { say(e.message, true); }
    b.disabled = false;
  });

  // ---- 좋아요
  function setLiked() { const b = $('#vLike'); b.setAttribute('aria-pressed', liked); b.firstChild.textContent = liked ? '♥ 좋아요 취소 ' : '♥ 좋아요 '; }
  $('#vLike').addEventListener('click', async () => {
    if (!cur) return; const id = cur.id, b = $('#vLike'); b.disabled = true;
    try { await A.setLike(id, !liked); liked = !liked; setLiked(); $('#vLikeN').textContent = await A.likeCount(id); }
    catch (e) { say(e.message, true); }
    b.disabled = false;
  });

  // ---- 댓글 서랍
  // 넓은 화면에서는 서랍이 '보는 중' 줄 아래에서 시작해서 그 줄의 버튼을 가리지 않아요
  function placeDrawer() { const d = $('#drawer'); if (d.hidden) return; const v = $('#viewP'); d.style.top = (innerWidth > 700 && !v.hidden) ? Math.max(0, v.getBoundingClientRect().bottom + 6) + 'px' : '0px'; }
  window.addEventListener('resize', placeDrawer); window.addEventListener('scroll', placeDrawer, { passive: true });
  $('#vCmt').addEventListener('click', () => { const d = $('#drawer'); d.hidden = !d.hidden; if (!d.hidden) { placeDrawer(); loadComments(); $('#cBody').focus(); } });
  $('#dClose').addEventListener('click', () => { $('#drawer').hidden = true; });
  async function loadComments() {
    if (!cur) return; const id = cur.id, box = $('#clist');
    $('#cNick').hidden = !!A.nick(); box.innerHTML = '<p class="empty">불러오는 중…</p>';
    try {
      const [cs, fs] = await Promise.all([A.comments(id), A.forks(id)]);
      if (!cur || cur.id !== id) return;
      box.innerHTML = cs.length ? cs.map(c => `<div class="c"><b>${esc(c.author)}<time>${when(c.created_at)}</time></b><p>${esc(c.body)}</p></div>`).join('') : '<p class="empty">아직 댓글이 없어요. 첫 댓글을 남겨 보세요.</p>';
      $('#vCmtN').textContent = cs.length;
      const f = $('#forks'); f.hidden = !fs.length;
      f.innerHTML = fs.length ? '이 곡에서 가져온 곡: ' + fs.map(x => `<a href="#song=${esc(x.id)}">${esc(x.title)}</a> (${esc(x.author)})`).join(', ') : '';
    } catch (e) { box.innerHTML = `<p class="empty">${esc(e.message)}</p>`; }
  }
  $('#cform').addEventListener('submit', async ev => {
    ev.preventDefault(); if (!cur) return;
    const body = $('#cBody').value.trim(), msg = $('#cMsg');
    if (!A.nick()) { const n = $('#cNick').value.trim(); if (!n) { msg.textContent = '닉네임을 먼저 적어 주세요.'; $('#cNick').focus(); return; } A.setNick(n); }
    if (!body) { msg.textContent = '내용을 적어 주세요.'; return; }
    $('#cGo').disabled = true; msg.textContent = '';
    try { await A.comment(cur.id, body); $('#cBody').value = ''; await loadComments(); }
    catch (e) { msg.textContent = e.message; }
    $('#cGo').disabled = false;
  });

  // ---- 사이트에 올리기
  const pm = $('#pubModal');
  function openPub() {
    const viewing = K.isViewing() && cur;
    const p = viewing ? { id: cur.id, title: cur.title, author: cur.author } : ls.get(PARENT);
    $('#pmWhat').textContent = viewing
      ? `보고 있는 '${cur.title}'을(를) 내 작업으로 가져와서 올려요. 지금 화면의 노트가 그대로 올라가요.`
      : '지금 스튜디오에 있는 곡이 그대로 올라가요. 올린 뒤에도 여기서 계속 고칠 수 있고, 고친 걸 다시 올리면 새 곡으로 하나 더 올라가요.';
    $('#pmName').value = viewing ? cur.title + ' 변주' : (ls.get(LASTTITLE) || '');
    $('#pmNick').value = A.nick();
    $('#pmParentL').hidden = !p; $('#pmParent').checked = true;
    if (p) $('#pmParentT').textContent = `${p.author}님의 '${p.title}'에서 가져온 곡으로 표시`;
    pm._parent = p;
    $('#pmMsg').textContent = ''; $('#pmEdit').hidden = false; $('#pmOk').hidden = true; $('#pmGo').disabled = false;
    pm.hidden = false; ($('#pmName').value ? $('#pmNick').value ? $('#pmGo') : $('#pmNick') : $('#pmName')).focus();
  }
  $('#pubB').addEventListener('click', openPub);
  $('#pmCancel').addEventListener('click', () => { pm.hidden = true; });
  $('#pmClose').addEventListener('click', () => { pm.hidden = true; });
  pm.addEventListener('keydown', e => { if (e.key === 'Escape') pm.hidden = true; });
  $('#pubForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    const title = $('#pmName').value.trim(), nick = $('#pmNick').value.trim(), msg = $('#pmMsg');
    if (!title) { msg.textContent = '제목을 적어 주세요.'; return; }
    if (!nick) { msg.textContent = '닉네임을 적어 주세요.'; return; }
    const p = $('#pmParent').checked ? pm._parent : null;
    $('#pmGo').disabled = true; msg.textContent = '올리는 중…';
    try {
      A.setNick(nick);
      const data = K.get();
      const r = await A.publish({ title, data, parent: p && p.id });
      if (K.isViewing()) { if (p) ls.set(PARENT, p); K.adopt(); cur = null; $('#viewP').hidden = true; $('#drawer').hidden = true; clearHash(); }
      ls.set(LASTTITLE, title); showFork();
      const url = songUrl(r.id); $('#pmUrl').href = url; $('#pmUrl').textContent = url; pm._url = url;
      $('#pmEdit').hidden = true; $('#pmOk').hidden = false; $('#pmCopy').focus();
    } catch (e) { msg.textContent = e.message; $('#pmGo').disabled = false; }
  });
  $('#pmCopy').addEventListener('click', () => copy(pm._url));

  // 키보드 단축키(Space 등)가 입력칸에서 동작하지 않게
  for (const el of [pm, $('#drawer')]) el.addEventListener('keydown', e => e.stopPropagation());

  showFork();
  openFromHash();
})();
