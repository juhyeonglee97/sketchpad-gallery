// studio-site.js — 스튜디오(악기)와 사이트(갤러리·서버)를 잇는 부분 (v2: 잠금 + 버전 기록).
// 악기 쪽은 window.SKETCH, 서버 쪽은 window.API 만 써요.
//
// 흐름을 git 에 빗대면
//   곡 = 저장소, 버전 = commit, "이 버전에서 편곡하기" = checkout, "새 버전 저장" = commit(부모 = 내가 출발한 버전)
//   같은 버전에서 두 사람이 각자 저장하면 부모가 같은 버전이 둘 → 자동으로 갈래(branch)가 생겨요.
(function () {
  const $ = s => document.querySelector(s);
  const A = window.API, K = window.SKETCH, cfg = window.SITE_CONFIG || {};
  const SITE = cfg.siteName || 'Sketchpad 갤러리';
  const WORK = 'ms-work', LASTTITLE = 'ms-last-title';
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ago = t => { const s = (Date.now() - new Date(t)) / 1000; if (s < 60) return '방금'; if (s < 3600) return Math.floor(s / 60) + '분 전'; if (s < 86400) return Math.floor(s / 3600) + '시간 전'; if (s < 86400 * 7) return Math.floor(s / 86400) + '일 전'; return new Date(t).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' }); };
  const when = t => new Date(t).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const ls = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }, del(k) { try { localStorage.removeItem(k); } catch (e) {} } };
  const songUrl = (id, vid) => new URL('studio.html#song=' + id + (vid ? '&v=' + vid : ''), location.href).href;
  const LOCK = '<svg class="lk" viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.5"/><path d="M5.2 7V5a2.8 2.8 0 0 1 5.6 0v2"/></svg>';

  // ---- 위쪽 줄 알림 (악기 쪽 상태 줄과 따로)
  let msgT = 0;
  function say(m, bad) { const el = $('#siteMsg'); el.textContent = m; el.classList.toggle('bad', !!bad); clearTimeout(msgT); msgT = setTimeout(() => { el.textContent = ''; }, bad ? 12000 : 9000); }
  async function copy(text, done) {
    try { await navigator.clipboard.writeText(text); say(done || '링크를 복사했어요.'); }
    catch (e) { say('복사가 막혀 있어요. 이 주소를 직접 복사하세요: ' + text); }
  }
  const modals = ['#pubModal', '#cmModal', '#lkModal'];
  for (const m of modals) { const el = $(m); el.addEventListener('keydown', e => { if (e.key === 'Escape') el.hidden = true; e.stopPropagation(); }); }
  $('#drawer').addEventListener('keydown', e => e.stopPropagation());

  $('#siteName').textContent = SITE;
  const badge = $('#modeBadge');
  if (A.mode === 'server') { badge.textContent = '서버 연결됨'; badge.classList.add('on'); }
  else if (A.mode === 'demo') { badge.textContent = '데모 모드 · 이 브라우저에만 저장'; badge.title = 'config.js에 Supabase 주소와 키를 넣으면 친구와 같이 쓰는 서버 모드가 돼요.'; }
  else { badge.textContent = '설정 오류'; badge.classList.add('err'); }

  // ---- 지금 편곡 중인 곡(작업 사본이 어느 곡의 어느 버전에서 출발했는지) = git 의 HEAD
  const work = () => ls.get(WORK);
  function showWork() {
    const w = work(), on = !!w && !K.isViewing();
    $('#workInfo').hidden = !on;
    if (w) { $('#workTxt').textContent = `'${w.title}' ${w.vlabel} 이후`; $('#workHist').href = '#song=' + w.song + '&v=' + w.base; }
    $('#pubB').textContent = w ? '새 버전 저장' : '사이트에 올리기';
  }
  $('#workUnlink').addEventListener('click', () => { ls.del(WORK); showWork(); say('연결을 끊었어요. 다음에 올리면 새 곡으로 올라가요.'); });

  // ---- 바뀐 내용 자동 요약 (버전 기록의 회색 글씨)
  const INAME = { grand: '그랜드', piano: '피아노', epiano: 'e-피아노', guitar: '기타', ebass: '베이스', ebassks: 'KS 베이스', synth: '신스', bass: '신스 베이스' };
  function diffSummary(a, b) {
    a = a || {}; b = b || {}; const out = [];
    if (a.bpm !== b.bpm) out.push(`BPM ${a.bpm}→${b.bpm}`);
    if (a.bars !== b.bars) out.push(`${a.bars}→${b.bars}마디`);
    if ((a.swing || 0) !== (b.swing || 0)) out.push(`스윙 ${a.swing || 0}→${b.swing || 0}`);
    const key = n => n.p + '|' + n.s + '|' + n.l + '|' + (n.a || '');
    let soundChanged = false, vel = 0;
    for (let i = 0, nt = Math.max((a.tracks || []).length, (b.tracks || []).length); i < nt; i++) {
      const ta = (a.tracks || [])[i] || {}, tb = (b.tracks || [])[i] || {}, name = tb.name || ta.name || '트랙' + (i + 1);
      const ma = new Map((ta.notes || []).map(n => [key(n), n])), mb = new Map((tb.notes || []).map(n => [key(n), n]));
      let add = 0, del = 0; mb.forEach((n, k) => { if (!ma.has(k)) add++; else if (Math.abs((ma.get(k).v || 0) - (n.v || 0)) > 1e-6) vel++; }); ma.forEach((n, k) => { if (!mb.has(k)) del++; });
      const parts = []; if (add || del) parts.push(`+${add} −${del}`);
      if (ta.inst && tb.inst && ta.inst !== tb.inst) parts.push(`${INAME[ta.inst] || ta.inst}→${INAME[tb.inst] || tb.inst}`);
      if (parts.length) out.push(`${name} ${parts.join(' ')}`);
      if (JSON.stringify([ta.vol, ta.mute, ta.tone]) !== JSON.stringify([tb.vol, tb.mute, tb.tone])) soundChanged = true;
    }
    const da = (a.drums && a.drums.steps) || {}, db = (b.drums && b.drums.steps) || {};
    let dAdd = 0, dDel = 0;
    for (const id of new Set([...Object.keys(da), ...Object.keys(db)])) { const sa = new Set(da[id] || []), sb = new Set(db[id] || []); sb.forEach(s => { if (!sa.has(s)) dAdd++; }); sa.forEach(s => { if (!sb.has(s)) dDel++; }); }
    if (dAdd || dDel) out.push(`드럼 +${dAdd} −${dDel}`);
    const dr = d => JSON.stringify([d && d.vol, d && d.mute, d && d.kit, d && d.tone, d && d.atone]);
    if (dr(a.drums) !== dr(b.drums)) soundChanged = true;
    if (vel) out.push(`세기 ${vel}음`);
    if (soundChanged) out.push('음색·볼륨 조정');
    return (out.length ? out.join(', ') : '변경 없음').slice(0, 300);
  }

  // ================= 곡 보기: studio.html#song=<id>&v=<version> =================
  let cur = null;          // { row, vs:[...], num:{id:n}, sel }
  const dataCache = new Map();
  function parseHash() { const h = location.hash; const s = /[#&]song=([\w-]+)/.exec(h), v = /[#&]v=([\w-]+)/.exec(h); return { id: s ? s[1] : null, vid: v ? v[1] : null }; }
  function clearHash() { history.replaceState(null, '', location.pathname + location.search); }

  async function openFromHash() {
    if (/^#new\b/.test(location.hash)) { clearHash(); startNew(); return; }
    const { id, vid } = parseHash();
    if (!id) { if (cur || K.isViewing()) leaveView(); return; }
    K.setStatus('곡을 불러오는 중…');
    try {
      const row = await A.get(id);
      cur = { row, vs: [], num: {}, sel: null };
      renderHeader(); $('#viewP').hidden = false; showWork();
      document.title = row.title + ' · ' + SITE;
      if (!row.access) {
        K.view({}, '잠긴 곡 · 비밀번호를 넣으면 들어 볼 수 있어요'); showWork();
        $('#hist').hidden = true; $('#lockBox').hidden = false; $('#lockMsg').textContent = ''; $('#lockPw').value = '';
        $('#lockStats').textContent = `버전 ${row.versions}개 · 갈래 ${row.branches}개 · 참여 ${row.contributors}명 · ${ago(row.updated_at)} 업데이트`;
        $('#drawer').hidden = true; setTimeout(() => $('#lockPw').focus(), 50);
        return;
      }
      $('#lockBox').hidden = true; $('#hist').hidden = false;
      await loadHistory(vid);
      if (!$('#drawer').hidden) loadComments();
    } catch (e) {
      clearHash(); cur = null; $('#viewP').hidden = true;
      if (K.isViewing()) K.leave();
      showWork(); say(e.message, true);
    }
  }
  function renderHeader() {
    const r = cur.row;
    $('#vTitle').textContent = r.title;
    $('#vLockB').hidden = !r.locked; $('#vLockB').classList.toggle('open', !!r.access); $('#vLockT').textContent = r.access ? '잠김 · 열람 가능' : '잠김';
    $('#vWho').textContent = `${r.author} · ${ago(r.updated_at)} 업데이트`;
    $('#vLikeN').textContent = r.likes; $('#vCmtN').textContent = r.comments;
    for (const b of ['#vLike', '#vCmt']) $(b).disabled = !r.access;
    $('#vLockSet').hidden = true; $('#vDel').hidden = true; disarm();
    $('#vLockSet').textContent = r.locked ? '잠금 설정' : '비밀번호 걸기'; $('#vLockSet').classList.toggle('strong', !r.locked);
    $('#vLockB').querySelector('svg').style.display = r.locked ? '' : 'none';
    if (!r.locked) { $('#vLockB').hidden = false; $('#vLockB').classList.remove('open'); $('#vLockT').textContent = '공개 · 링크만 있으면 누구나'; }
    A.myId().then(me => { if (cur && cur.row.id === r.id && me && me === r.owner) { $('#vLockSet').hidden = false; $('#vDel').hidden = false; } }).catch(() => {});
    liked = false; setLiked(); if (r.access) A.liked(r.id).then(v => { if (cur && cur.row.id === r.id) { liked = v; setLiked(); } }).catch(() => {});
  }

  // ---- 버전 나무 (git log --graph 처럼: 위가 최신, 줄기마다 색이 달라요)
  const RH = 34, LW = 16, LANE = ['var(--k1)', 'var(--k2)', 'var(--k3)', 'var(--acc)', 'var(--bar)'];
  async function loadHistory(selectId) {
    const id = cur.row.id, vs = await A.versions(id);
    if (!cur || cur.row.id !== id) return;
    cur.vs = vs; vs.forEach((v, i) => { cur.num[v.id] = i + 1; });
    const kids = {}; vs.forEach(v => { if (v.parent) (kids[v.parent] = kids[v.parent] || []).push(v.id); });
    cur.kids = kids;
    const lane = {}, taken = {}; let next = 0;
    for (const v of vs) {
      if (!v.parent || !(v.parent in lane)) { lane[v.id] = next++; continue; }
      if (!taken[v.parent]) { taken[v.parent] = 1; lane[v.id] = lane[v.parent]; } else lane[v.id] = next++;
    }
    cur.lane = lane;
    const tips = vs.filter(v => !kids[v.id]).length;
    $('#histStats').textContent = `버전 ${vs.length}개 · 갈래 ${tips}개 · 참여 ${new Set(vs.map(v => v.owner)).size}명`;
    const w = work(), mine = w && w.song === id ? w.base : null;
    const rows = vs.slice().reverse(), gw = Math.max(1, next) * LW + 14, latest = rows[0] && rows[0].id;
    const x = v => 12 + lane[v.id] * LW, y = i => i * RH + RH / 2, rowOf = {}; rows.forEach((v, i) => { rowOf[v.id] = i; });
    let g = '';
    for (const v of rows) {
      if (!v.parent || !(v.parent in rowOf)) continue;
      const p = vs.find(z => z.id === v.parent), x1 = x(v), y1 = y(rowOf[v.id]), x2 = x(p), y2 = y(rowOf[p.id]), col = LANE[lane[v.id] % LANE.length];
      g += x1 === x2 ? `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" style="stroke:${col}" stroke-width="2"/>`
        : `<path d="M${x1} ${y1} L${x1} ${y2 - RH * .7} C${x1} ${y2 - RH * .25} ${x2} ${y2 - RH * .45} ${x2} ${y2}" fill="none" style="stroke:${col}" stroke-width="2"/>`;
    }
    rows.forEach((v, i) => { const col = LANE[lane[v.id] % LANE.length]; g += `<circle data-dot="${esc(v.id)}" cx="${x(v)}" cy="${y(i)}" r="5" style="fill:${col};stroke:var(--plate)" stroke-width="2"/>`; });
    const items = rows.map(v => {
      const tags = [];
      if (v.id === latest) tags.push('<span class="tag tip">최신</span>');
      else if (!kids[v.id]) tags.push('<span class="tag tip">갈래 끝</span>');
      if (v.id === mine) tags.push('<span class="tag me">내 편곡 기준</span>');
      return `<button class="vrow" role="listitem" data-id="${esc(v.id)}" style="padding-left:${gw}px;height:${RH}px">
        <span class="vn">v${cur.num[v.id]}</span>
        <span class="vm">${v.message ? esc(v.message) : (v.parent ? '<i>메모 없음</i>' : '<i>처음 올림</i>')}</span>
        ${tags.join('')}
        <span class="vs">${v.parent ? esc(v.summary || '') : ''}</span>
        <span class="va">${esc(v.author)} · ${ago(v.created_at)}</span></button>`;
    }).join('');
    $('#vtree').innerHTML = `<svg class="g" width="${gw}" height="${rows.length * RH}" aria-hidden="true">${g}</svg>${items}`;
    const pick = (selectId && cur.num[selectId]) ? selectId : (mine && cur.num[mine] ? mine : latest);
    if (pick) await selectVersion(pick);
  }
  async function selectVersion(vid) {
    if (!cur) return;
    document.querySelectorAll('.vrow').forEach(r => r.classList.toggle('sel', r.dataset.id === vid));
    document.querySelectorAll('[data-dot]').forEach(c => { const on = c.dataset.dot === vid; c.setAttribute('r', on ? 7 : 5); c.style.stroke = on ? 'var(--ink)' : 'var(--plate)'; });
    const v = cur.vs.find(z => z.id === vid); if (!v) return;
    cur.sel = vid;
    $('#selInfo').textContent = `v${cur.num[vid]} · ${v.author} · ${when(v.created_at)}`;
    history.replaceState(null, '', '#song=' + cur.row.id + '&v=' + vid);
    try {
      if (!dataCache.has(vid)) dataCache.set(vid, await A.versionData(vid));
      if (!cur || cur.sel !== vid) return;
      K.view(dataCache.get(vid), `v${cur.num[vid]} 보는 중 · 고쳐 봐도 저장되지 않아요. 편곡하려면 "이 버전에서 편곡하기"`); showWork();
    } catch (e) { say(e.message, true); }
  }
  $('#vtree').addEventListener('click', e => { const b = e.target.closest('.vrow'); if (b) selectVersion(b.dataset.id); });

  // ---- 새 스케치: 빈 곡으로 시작. 하던 작업은 Sketchpad 백업 칸에 남기고, 이 탭에서는 버튼 하나로 되살릴 수 있어요
  const PREV = 'ms-prev-work', BKEY = 'note-sketchpad-backup', LKEY = 'note-sketchpad-v1';
  const saveBackup = song => { try { localStorage.setItem(BKEY, JSON.stringify({ song, at: Date.now(), from: 'browser' })); } catch (e) {} };
  const hasNotes = s => !!s && ((s.tracks || []).some(t => (t.notes || []).length) || Object.values((s.drums || {}).steps || {}).some(a => a && a.length));
  function startNew() {
    if (cur || K.isViewing()) leaveView();
    // only the song saved in this browser counts as 'my work' (a first visit just shows the example song)
    let local = null; try { local = JSON.parse(localStorage.getItem(LKEY) || 'null'); } catch (e) {}
    const prevWork = ls.get(WORK), now = local && local.song, keep = hasNotes(now);
    if (keep) saveBackup(now);  // an empty sketch never overwrites the backup of real work
    K.view(K.norm({ bpm: 100, bars: 4, swing: 0 }), '');
    K.adopt(true);
    ls.del(WORK); ls.del(LASTTITLE);
    if (keep) try { sessionStorage.setItem(PREV, JSON.stringify({ work: prevWork || null })); } catch (e) {}
    $('#restoreB').hidden = !canRestore(); showWork(); document.title = '새 스케치 · ' + SITE;
    say(keep ? '새 스케치를 시작했어요. 하던 작업은 백업해 뒀어요.' : '새 스케치를 시작했어요. 노트를 찍고 "사이트에 올리기"를 누르면 갤러리에 올라가요.');
  }
  $('#restoreB').addEventListener('click', () => {
    let b = null, w = null;
    try { b = JSON.parse(localStorage.getItem(BKEY) || 'null'); w = JSON.parse(sessionStorage.getItem(PREV) || 'null'); } catch (e) {}
    if (!b || !b.song) { say('되살릴 백업이 없어요.', true); $('#restoreB').hidden = true; return; }
    if (cur || K.isViewing()) leaveView();
    const fresh = K.get(), keepNew = hasNotes(fresh);
    if (keepNew) saveBackup(fresh);
    K.view(b.song, ''); K.adopt(true);
    if (w && w.work) { ls.set(WORK, w.work); ls.set(LASTTITLE, w.work.title); }
    try { sessionStorage.removeItem(PREV); } catch (e) {}
    $('#restoreB').hidden = true; showWork(); document.title = '스튜디오 · ' + SITE;
    say(keepNew ? '하던 작업을 되살렸어요. 새 스케치에 찍은 건 백업 칸으로 옮겼어요.' : '하던 작업을 되살렸어요.');
  });
  function canRestore() { try { return sessionStorage.getItem(PREV) !== null && !!localStorage.getItem(BKEY); } catch (e) { return false; } }
  $('#restoreB').hidden = !canRestore();

  function leaveView() { cur = null; $('#viewP').hidden = true; $('#drawer').hidden = true; K.leave(); showWork(); document.title = '스튜디오 · ' + SITE; }
  window.addEventListener('hashchange', openFromHash);
  $('#vBack').addEventListener('click', () => { clearHash(); leaveView(); say('내 작업으로 돌아왔어요.'); });
  $('#vLink').addEventListener('click', () => { if (cur) copy(songUrl(cur.row.id), cur.row.locked ? '링크를 복사했어요. 잠긴 곡이라 비밀번호도 같이 알려 주세요.' : '링크를 복사했어요.'); });

  // ---- 잠긴 곡 열기
  $('#lockBox').addEventListener('submit', async e => {
    e.preventDefault(); if (!cur) return;
    const pw = $('#lockPw').value, msg = $('#lockMsg'), b = $('#lockGo');
    if (!pw) { msg.textContent = '비밀번호를 넣어 주세요.'; return; }
    b.disabled = true; msg.textContent = '';
    try {
      if (await A.unlock(cur.row.id, pw)) { say('열렸어요. 이제 이 브라우저에서는 비밀번호 없이 들어올 수 있어요.'); await openFromHash(); }
      else { msg.textContent = '비밀번호가 맞지 않아요.'; $('#lockPw').select(); }
    } catch (err) { msg.textContent = err.message; }
    b.disabled = false;
  });

  // ---- 이 버전에서 편곡하기 (= checkout)
  $('#vArr').addEventListener('click', () => {
    if (!cur || !cur.sel) return;
    const r = cur.row, n = cur.num[cur.sel];
    const had = K.adopt();
    ls.set(WORK, { song: r.id, base: cur.sel, title: r.title, vlabel: 'v' + n });
    cur = null; $('#viewP').hidden = true; $('#drawer').hidden = true; clearHash(); showWork(); document.title = '스튜디오 · ' + SITE;
    say(`v${n}에서 편곡을 시작했어요. 고친 뒤 위쪽 "새 버전 저장"을 누르면 v${n} 다음 버전으로 기록돼요.` + (had ? ' 이전 작업은 아래 JSON 패널의 "백업 불러오기"에 있어요.' : ''));
  });

  // ---- 좋아요
  let liked = false;
  function setLiked() { const b = $('#vLike'); b.setAttribute('aria-pressed', liked); b.firstChild.textContent = liked ? '♥ 좋아요 취소 ' : '♥ 좋아요 '; }
  $('#vLike').addEventListener('click', async () => {
    if (!cur) return; const id = cur.row.id, b = $('#vLike'); b.disabled = true;
    try { await A.setLike(id, !liked); liked = !liked; setLiked(); $('#vLikeN').textContent = await A.likeCount(id); }
    catch (e) { say(e.message, true); }
    b.disabled = false;
  });

  // ---- 댓글 서랍 (넓은 화면에서는 '보는 중' 영역 아래에서 시작)
  function placeDrawer() { const d = $('#drawer'); if (d.hidden) return; const v = $('#viewP'); d.style.top = (innerWidth > 700 && !v.hidden) ? Math.max(0, v.getBoundingClientRect().bottom + 6) + 'px' : '0px'; }
  window.addEventListener('resize', placeDrawer); window.addEventListener('scroll', placeDrawer, { passive: true });
  $('#vCmt').addEventListener('click', () => { const d = $('#drawer'); d.hidden = !d.hidden; if (!d.hidden) { placeDrawer(); loadComments(); $('#cBody').focus(); } });
  $('#dClose').addEventListener('click', () => { $('#drawer').hidden = true; });
  async function loadComments() {
    if (!cur) return; const id = cur.row.id, box = $('#clist');
    $('#cNick').hidden = !!A.nick(); box.innerHTML = '<p class="empty">불러오는 중…</p>';
    try {
      const cs = await A.comments(id); if (!cur || cur.row.id !== id) return;
      box.innerHTML = cs.length ? cs.map(c => `<div class="c"><b>${esc(c.author)}<time>${when(c.created_at)}</time></b><p>${esc(c.body)}</p></div>`).join('') : '<p class="empty">아직 댓글이 없어요. 첫 댓글을 남겨 보세요.</p>';
      $('#vCmtN').textContent = cs.length;
    } catch (e) { box.innerHTML = `<p class="empty">${esc(e.message)}</p>`; }
  }
  $('#cform').addEventListener('submit', async ev => {
    ev.preventDefault(); if (!cur) return;
    const body = $('#cBody').value.trim(), msg = $('#cMsg');
    if (!A.nick()) { const n = $('#cNick').value.trim(); if (!n) { msg.textContent = '닉네임을 먼저 적어 주세요.'; $('#cNick').focus(); return; } A.setNick(n); }
    if (!body) { msg.textContent = '내용을 적어 주세요.'; return; }
    $('#cGo').disabled = true; msg.textContent = '';
    try { await A.comment(cur.row.id, body); $('#cBody').value = ''; await loadComments(); }
    catch (e) { msg.textContent = e.message; }
    $('#cGo').disabled = false;
  });

  // ---- 곡 주인: 잠금 설정, 곡 지우기
  const lk = $('#lkModal');
  function syncLk() { $('#lkPwL').hidden = !$('#lkLock').checked; }
  $('#lkOpen').addEventListener('change', syncLk); $('#lkLock').addEventListener('change', syncLk);
  $('#vLockSet').addEventListener('click', () => {
    if (!cur) return;
    $(cur.row.locked ? '#lkLock' : '#lkOpen').checked = true; $('#lkPw').value = ''; $('#lkErr').textContent = '';
    $('#lkPwL').firstChild.textContent = cur.row.locked ? '새 비밀번호 (바꿀 때만 적어요, 4자 이상)' : '비밀번호 (4자 이상)';
    syncLk(); lk.hidden = false; $('#lkGo').focus();
  });
  $('#lkCancel').addEventListener('click', () => { lk.hidden = true; });
  $('#lkForm').addEventListener('submit', async e => {
    e.preventDefault(); if (!cur) return;
    const lock = $('#lkLock').checked, pw = $('#lkPw').value, err = $('#lkErr');
    if (lock && !pw && cur.row.locked) { lk.hidden = true; return; }          // 그대로 잠금 유지
    if (lock && pw.length < 4) { err.textContent = '비밀번호는 4자 이상으로 정해 주세요.'; return; }
    $('#lkGo').disabled = true; err.textContent = '';
    try {
      await A.setPassword(cur.row.id, lock ? pw : '');
      lk.hidden = true; say(lock ? '비밀번호를 걸었어요. 링크와 함께 비밀번호를 알려 주세요.' : '잠금을 풀었어요. 링크만 있으면 누구나 들을 수 있어요.');
      cur.row = await A.get(cur.row.id); renderHeader();
    } catch (x) { err.textContent = x.message; }
    $('#lkGo').disabled = false;
  });
  let armT = 0;
  function disarm() { const b = $('#vDel'); b.classList.remove('arm'); b.textContent = '곡 지우기'; clearTimeout(armT); }
  $('#vDel').addEventListener('click', async () => {
    const b = $('#vDel'); if (!cur) return;
    if (!b.classList.contains('arm')) { b.classList.add('arm'); b.textContent = '모든 버전이 지워져요. 한 번 더 누르세요'; armT = setTimeout(disarm, 4000); return; }
    disarm(); b.disabled = true;
    try {
      const id = cur.row.id, t = cur.row.title; await A.remove(id);
      const w = work(); if (w && w.song === id) ls.del(WORK);
      clearHash(); leaveView(); say(`'${t}'과(와) 모든 버전, 댓글을 지웠어요.`);
    } catch (e) { say(e.message, true); }
    b.disabled = false;
  });

  // ================= 올리기 =================
  $('#pubB').addEventListener('click', () => {
    if (K.isViewing()) { say(cur && cur.row.access ? '이 버전을 고쳐서 저장하려면 먼저 "이 버전에서 편곡하기"를 눌러 주세요.' : '먼저 "내 작업으로 돌아가기"를 누른 뒤 올려 주세요.', true); return; }
    if (work()) openCommit(); else openPub();
  });

  // ---- 새 곡으로 올리기
  const pm = $('#pubModal');
  function syncPw() { $('#pmPwL').hidden = !$('#pmLock').checked; }
  $('#pmLock').addEventListener('change', syncPw);
  function openPub() {
    $('#pmName').value = ls.get(LASTTITLE) || ''; $('#pmNick').value = A.nick(); $('#pmMemo').value = ''; $('#pmPw').value = '';
    $('#pmLock').checked = true; syncPw();
    $('#pmMsg').textContent = ''; $('#pmEdit').hidden = false; $('#pmOk').hidden = true; $('#pmGo').disabled = false;
    pm.hidden = false; ($('#pmName').value ? ($('#pmNick').value ? $('#pmPw') : $('#pmNick')) : $('#pmName')).focus();
  }
  $('#pmCancel').addEventListener('click', () => { pm.hidden = true; });
  $('#pmClose').addEventListener('click', () => { pm.hidden = true; });
  $('#pubForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    const title = $('#pmName').value.trim(), nick = $('#pmNick').value.trim(), lock = $('#pmLock').checked, pw = $('#pmPw').value, msg = $('#pmMsg');
    if (!title) { msg.textContent = '제목을 적어 주세요.'; return; }
    if (!nick) { msg.textContent = '닉네임을 적어 주세요.'; return; }
    if (lock && pw.length < 4) { msg.textContent = '비밀번호를 4자 이상으로 정해 주세요. 잠그지 않으려면 체크를 풀어 주세요.'; $('#pmPw').focus(); return; }
    $('#pmGo').disabled = true; msg.textContent = '올리는 중…';
    try {
      A.setNick(nick);
      const r = await A.createSong({ title, data: K.get(), message: $('#pmMemo').value.trim(), password: lock ? pw : '' });
      ls.set(LASTTITLE, title); ls.set(WORK, { song: r.song, base: r.version, title, vlabel: 'v1' }); showWork();
      const url = songUrl(r.song); $('#pmUrl').href = url; $('#pmUrl').textContent = url; pm._url = url;
      $('#pmOkT').textContent = lock ? '올렸어요. 이 링크와 비밀번호를 알려 주면 친구가 열어서 듣고 편곡할 수 있어요. 여기서 계속 고치고 "새 버전 저장"을 누르면 v2, v3…로 쌓여요.'
                                    : '올렸어요. 이 링크만 있으면 누구나 열어서 듣고 편곡할 수 있어요. 여기서 계속 고치고 "새 버전 저장"을 누르면 v2, v3…로 쌓여요.';
      $('#pmEdit').hidden = true; $('#pmOk').hidden = false; $('#pmCopy').focus();
    } catch (e) { msg.textContent = e.message; $('#pmGo').disabled = false; }
  });
  $('#pmCopy').addEventListener('click', () => copy(pm._url));

  // ---- 새 버전 저장 (= commit)
  const cm = $('#cmModal');
  async function openCommit() {
    const w = work(); if (!w) return openPub();
    $('#cmBase').textContent = `'${w.title}' ${w.vlabel}에서 이어서 저장해요. 그사이 다른 사람이 ${w.vlabel}에서 먼저 저장했다면 자동으로 새 갈래가 생겨요.`;
    cm._armed = false; $('#cmSum').textContent = '바뀐 내용을 계산하는 중…'; $('#cmMsgIn').value = ''; $('#cmNick').value = A.nick(); $('#cmErr').textContent = ''; $('#cmGo').disabled = false;
    cm.hidden = false; $('#cmMsgIn').focus();
    try { const base = dataCache.get(w.base) || await A.versionData(w.base); dataCache.set(w.base, base); cm._sum = diffSummary(K.norm(base), K.get()); $('#cmSum').textContent = `${w.vlabel}과(와) 비교: ${cm._sum}`; }
    catch (e) { cm._sum = ''; $('#cmSum').textContent = e.message; }
  }
  $('#cmCancel').addEventListener('click', () => { cm.hidden = true; });
  $('#cmAsNew').addEventListener('click', () => { cm.hidden = true; openPub(); });
  $('#cmForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    const w = work(), nick = $('#cmNick').value.trim(), err = $('#cmErr'); if (!w) return;
    if (!nick) { err.textContent = '닉네임을 적어 주세요.'; $('#cmNick').focus(); return; }
    if (cm._sum === '변경 없음' && !cm._armed) { cm._armed = true; err.textContent = `${w.vlabel}과(와) 달라진 게 없어요. 그래도 저장하려면 한 번 더 누르세요.`; return; }
    $('#cmGo').disabled = true; err.textContent = '저장하는 중…';
    try {
      A.setNick(nick);
      const before = await A.versions(w.song), branched = before.some(v => v.parent === w.base);
      const data = K.get(), summary = cm._sum || diffSummary(K.norm(dataCache.get(w.base) || await A.versionData(w.base)), data);
      const v = await A.commit({ song: w.song, parent: w.base, data, message: $('#cmMsgIn').value.trim(), summary });
      const n = before.length + 1, from = w.vlabel;
      ls.set(WORK, Object.assign(w, { base: v.id, vlabel: 'v' + n })); showWork(); dataCache.set(v.id, data);
      cm.hidden = true; err.textContent = '';
      say(`v${n}로 저장했어요.` + (branched ? ` ${from}에서 이미 다른 편곡이 이어져 있어서 새 갈래로 갈라졌어요.` : '') + ' "기록 보기"에서 나무 모양으로 볼 수 있어요.');
    } catch (e) { err.textContent = e.message; $('#cmGo').disabled = false; }
  });

  showWork();
  openFromHash();
})();
