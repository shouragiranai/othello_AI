/* 画面制御 */
(function () {
  'use strict';
  const O = window.Othello, E = window.OthelloExplain, ENG = window.OthelloEngine;
  const $ = (id) => document.getElementById(id);
  // edax: Edaxのレベル（深さの目安）, builtin: Edaxが使えないときの内蔵AI設定, slack: この石差以内の手からランダムに選ぶ
  const LEVELS = {
    weak: { forceBuiltin: true, builtin: { timeMs: 80, maxDepth: 2, exactAt: 8 }, slack: 5 },
    normal: { edax: 4, builtin: { timeMs: 500, exactAt: 12 }, slack: 1 },
    strong: { edax: 10, builtin: { timeMs: 1500, exactAt: 14 }, slack: 0 },
    max: { edax: 16, builtin: { timeMs: 3000, exactAt: 16 }, slack: 0 },
  };
  const HINT_OPTS = { edax: 14, builtin: { timeMs: 900, exactAt: 14 } };

  const st = {
    board: O.initialBoard(), turn: O.BLACK, history: [], moves: [],
    mode: 'black', level: 'normal', selected: -1, open: -1,
    analysis: null, review: { you: null, ai: null }, busy: false, over: false, note: '', gen: 0, evals: [], kifuId: 0,
  };
  const cache = new Map();
  const key = (b, p) => b.join(',') + '|' + p;

  function loadPrefs() {
    try {
      const s = JSON.parse(localStorage.getItem('othello-coach-prefs') || '{}');
      if (s.mode) $('mode').value = s.mode;
      if (s.level) $('level').value = s.level;
      if (s.hintMode) $('hintMode').value = s.hintMode;
      if (typeof s.confirm === 'boolean') $('confirm').checked = s.confirm;
    } catch (e) { /* 保存できない環境では既定値 */ }
  }
  function savePrefs() {
    try {
      localStorage.setItem('othello-coach-prefs', JSON.stringify({
        mode: $('mode').value, level: $('level').value, hintMode: $('hintMode').value, confirm: $('confirm').checked,
      }));
    } catch (e) { /* noop */ }
  }

  const colorName = (p) => (p === O.BLACK ? '黒' : '白');
  const isHuman = (p) => st.mode === 'review' || (st.mode === 'black' ? p === O.BLACK : p === O.WHITE);

  /** 解析（エンジン＋解説）。同じ局面・設定はキャッシュ */
  async function getExplain(b, p, lv) {
    const k = key(b, p) + '|' + ENG.status + '|' + ENG.book + '|' + (lv.forceBuiltin ? 'b' : lv.edax);
    if (cache.has(k)) return cache.get(k);
    const a = await ENG.analyze(b, p, { edaxLevel: lv.edax, builtin: lv.builtin, forceBuiltin: lv.forceBuiltin });
    const ex = E.explainAll(b, p, a);
    ex.engine = a.engine; ex.selectivity = a.selectivity; ex.bookCount = a.bookCount || 0;
    cache.set(k, ex);
    return ex;
  }

  // ---------- 進行 ----------
  function newGame() {
    st.gen++; st.busy = false;
    st.mode = $('mode').value; st.level = $('level').value;
    st.board = O.initialBoard(); st.turn = O.BLACK; st.history = []; st.moves = [];
    st.selected = -1; st.open = -1; st.review = { you: null, ai: null }; st.over = false; st.note = '';
    st.evals = []; st.kifuId++;
    step();
  }

  function doMove(sq) {
    if (st.busy || st.over) return;
    const ex = st.analysis && !st.analysis.pass ? st.analysis : null;
    const human = isHuman(st.turn);
    st.history.push({ board: st.board.slice(), turn: st.turn, moves: st.moves.length, review: st.review });
    const mover = st.turn;
    const before = st.board.slice();
    if (!O.play(st.board, sq, mover)) { st.history.pop(); return; }
    st.moves.push(O.sqName(sq));
    const pm = ex ? ex.moves.find((m) => m.sq === sq) : null;
    st.evals.push({ board: before, turn: mover, sq, val: pm ? pm.score * mover : null, rating: pm ? pm.rating : null, diff: pm ? pm.diff : 0 });
    if (ex) {
      const mv = ex.moves.find((m) => m.sq === sq);
      const rv = { who: human ? 'you' : 'ai', color: mover, move: mv, best: ex.moves[0], exact: ex.exact };
      // 検討モードは直前の1手だけ、対AIは「あなたの手」と「AIの応手」を並べて表示
      if (st.mode === 'review') st.review = { you: rv, ai: null };
      else if (human) st.review = { you: rv, ai: null };
      else st.review = { you: st.review.you, ai: rv };
    }
    st.turn = -mover; st.selected = -1; st.open = -1; st.note = '';
    st.gen++;
    step();
  }

  /** 手番処理（パス・終局・AI手番） */
  function step() {
    st.analysis = null;
    if (O.legalMoves(st.board, st.turn).length === 0) {
      if (O.legalMoves(st.board, -st.turn).length === 0) {
        st.over = true; render(); return;
      }
      st.note = `${colorName(st.turn)}は打てる場所がないのでパス。`;
      st.moves.push('pass'); st.evals.push({ pass: true });
      st.turn = -st.turn;
    }
    const gen = st.gen;
    st.busy = true;
    render();
    setTimeout(async () => {
      const human = isHuman(st.turn);
      const lv = human ? HINT_OPTS : LEVELS[st.level];
      let ex;
      try {
        ex = await getExplain(st.board, st.turn, lv);
      } catch (err) {
        ex = await getExplain(st.board, st.turn, Object.assign({}, lv, { forceBuiltin: true }));
      }
      if (gen !== st.gen) return; // 解析中に局面が変わった
      st.analysis = ex; st.busy = false;
      if (human) { render(); return; }
      let pick = ex.moves[0];
      if (lv.slack) {
        const pool = ex.moves.filter((m) => m.diff <= lv.slack);
        pick = pool[Math.floor(Math.random() * pool.length)];
      }
      doMove(pick.sq);
    }, 30);
  }

  function undo() {
    if (st.busy || !st.history.length) return;
    let h = st.history.pop();
    if (st.mode !== 'review') {
      while (h && !isHuman(h.turn) && st.history.length) h = st.history.pop();
    }
    st.board = h.board; st.turn = h.turn; st.moves = st.moves.slice(0, h.moves); st.review = h.review;
    st.evals = st.evals.slice(0, h.moves);
    st.over = false; st.selected = -1; st.open = -1; st.note = '';
    st.gen++;
    step(); // 人の手番なら解析、最初の局面がAIの手番なら打たせる
  }

  function loadKifu(text) {
    const tokens = (text.toLowerCase().match(/[a-h][1-8]/g) || []);
    if (!tokens.length) { st.note = '棋譜を読み取れませんでした。f5d6c3 のように入力してください。'; render(); return; }
    $('mode').value = 'review'; st.mode = 'review';
    let b = O.initialBoard(), p = O.BLACK; const hist = [], moves = [], evals = [];
    for (const t of tokens) {
      if (!O.legalMoves(b, p).length) { p = -p; moves.push('pass'); evals.push({ pass: true }); }
      const sq = O.parseSq(t);
      hist.push({ board: b.slice(), turn: p, moves: moves.length, review: { you: null, ai: null } });
      const before = b.slice();
      if (!O.play(b, sq, p)) { st.note = `${moves.length + 1}手目 ${t} は打てない手です。そこまで読み込みました。`; hist.pop(); break; }
      moves.push(t); evals.push({ board: before, turn: p, sq, val: null, rating: null, diff: 0 }); p = -p;
    }
    st.board = b; st.turn = p; st.history = hist; st.moves = moves; st.review = { you: null, ai: null }; st.over = false;
    st.evals = evals; st.kifuId++;
    fillEvals(st.kifuId);
    st.selected = -1; st.open = -1; st.gen++; st.busy = false;
    const note = st.note; step(); if (note) { st.note = note; render(); }
  }

  /** 棋譜を読み込んだとき、各手の評価値を裏で順に計算してグラフを埋める */
  async function fillEvals(id) {
    await ENG.whenSettled();
    for (let i = 0; i < st.evals.length; i++) {
      if (id !== st.kifuId) return;
      const e = st.evals[i];
      if (!e || e.pass || e.val != null) continue;
      let ex;
      try { ex = await getExplain(e.board, e.turn, { edax: 10, builtin: { timeMs: 150, exactAt: 12 } }); } catch (err) { continue; }
      if (id !== st.kifuId || st.evals[i] !== e) return;
      const pm = ex.moves.find((m) => m.sq === e.sq);
      if (pm) { e.val = pm.score * e.turn; e.rating = pm.rating; e.diff = pm.diff; }
      renderChart();
    }
  }

  function chartPoints() {
    let ply = 0;
    return st.evals.map((e, i) => {
      if (e.pass) return { pass: true };
      ply++;
      return { ply, name: st.moves[i], color: e.turn, val: e.val, rating: e.rating, diff: e.diff };
    });
  }
  function renderChart() {
    const pts = chartPoints();
    window.OthelloChart.render($('chart'), pts);
    if ($('chartTableBox').open) window.OthelloChart.table($('chartTable'), pts);
    const filling = st.evals.some((e) => !e.pass && e.val == null);
    $('chartMeta').textContent = filling ? '評価値を計算中…' : '黒から見た評価値（＋黒有利／−白有利）';
  }

  // ---------- 描画 ----------
  function render() {
    renderBoard(); renderStatus(); renderReview(); renderCands(); renderChart();
    $('kifu').textContent = st.moves.length ? st.moves.join(' ') : '—';
  }

  function renderBoard() {
    const el = $('board');
    const ex = st.analysis && !st.analysis.pass ? st.analysis : null;
    const byMove = new Map(ex ? ex.moves.map((m) => [m.sq, m]) : []);
    const human = isHuman(st.turn) && !st.busy && !st.over;
    const last = st.moves.length && st.moves[st.moves.length - 1] !== 'pass' ? O.parseSq(st.moves[st.moves.length - 1]) : -1;
    const sel = st.selected >= 0 ? st.selected : st.open;
    const flipSet = new Set(sel >= 0 && byMove.get(sel) ? byMove.get(sel).features.flipList : []);
    const parts = ['<div></div>'];
    for (let c = 0; c < 8; c++) parts.push(`<div class="lbl">${'abcdefgh'[c]}</div>`);
    for (let r = 0; r < 8; r++) {
      parts.push(`<div class="lbl">${r + 1}</div>`);
      for (let c = 0; c < 8; c++) {
        const sq = r * 8 + c, v = st.board[sq], m = byMove.get(sq);
        const cls = ['cell'];
        if ((r === 2 || r === 6) && (c === 2 || c === 6)) cls.push('dot');
        if (m && human) cls.push('legal');
        if (sq === last) cls.push('last');
        if (sq === sel) cls.push('selected');
        if (flipSet.has(sq)) cls.push('willflip');
        let inner = '';
        if (v) inner = `<div class="disc ${v === O.BLACK ? 'b' : 'w'}"></div>`;
        else if (m && human) {
          const mode = $('hintMode').value;
          inner = mode === 'score' ? `<span class="hint ${m.rating.key}${m.book ? ' book' : ''}">${signed(m.score)}</span>`
            : mode === 'label' ? `<span class="hint ${m.rating.key}">${m.rating.label}</span>` : '<span class="ghost"></span>';
        }
        const label = O.sqName(sq) + (v ? (v === O.BLACK ? ' 黒' : ' 白') : m && human ? ' 打てる' : '');
        parts.push(`<button class="${cls.join(' ')}" data-sq="${sq}" aria-label="${label}" ${m && human ? '' : 'tabindex="-1"'}>${inner}</button>`);
      }
    }
    el.innerHTML = parts.join('');
  }

  function renderStatus() {
    const c = O.count(st.board);
    const turnB = !st.over && st.turn === O.BLACK, turnW = !st.over && st.turn === O.WHITE;
    $('score').innerHTML =
      `<span class="${turnB ? 'turn' : ''}"><i class="mini b"></i>${c.black}</span>` +
      `<span class="${turnW ? 'turn' : ''}"><i class="mini w"></i>${c.white}</span>`;
    let msg;
    if (st.over) {
      msg = c.black === c.white ? '引き分け' : `終局：${c.black > c.white ? '黒' : '白'}の${Math.abs(c.black - c.white)}石勝ち`;
    } else if (st.busy) {
      msg = isHuman(st.turn) ? '<span class="thinking">解析中…</span>' : '<span class="thinking">AIが考えています…</span>';
    } else {
      msg = `${colorName(st.turn)}の番` + (st.mode !== 'review' ? (isHuman(st.turn) ? '（あなた）' : '（AI）') : '');
    }
    const ex = st.analysis && !st.analysis.pass && !st.busy ? st.analysis : null;
    if (ex && !st.over) {
      const v = ex.moves[0].score * st.turn; // 黒から見た値
      const who = Math.round(v) === 0 ? '互角' : (v > 0 ? '黒' : '白') + 'が' + Math.abs(Math.round(v)) + '石有利';
      msg += ` ／ 形勢 <b class="evalnum">${signed(v)}</b>（黒から見て・${who}${ex.exact ? '・確定' : ''}）`;
    }
    $('msg').innerHTML = msg + (st.note ? ` ／ ${esc(st.note)}` : '');
  }

  function reasonsHtml(m, limit) {
    const order = { bad: 0, good: 1, info: 2 };
    let rs = m.reasons.slice();
    const goodFirst = m.rating.key === 'best' || m.rating.key === 'good';
    rs.sort((a, b) => {
      const oa = goodFirst && a.tone === 'good' ? -1 : order[a.tone];
      const ob = goodFirst && b.tone === 'good' ? -1 : order[b.tone];
      return oa - ob || b.weight - a.weight;
    });
    if (limit) rs = rs.slice(0, limit);
    const mark = { good: '＋', bad: '－', info: '・' };
    return '<ul class="reasons">' + rs.map((r) =>
      `<li class="${r.tone}"><span class="mark">${mark[r.tone]}</span><span class="theory">${r.theory}</span><span>${esc(r.text)}</span></li>`
    ).join('') + '</ul>';
  }

  function scoreText(m, exact) { return E.fmtScore(m.score, exact); }

  function renderReview() {
    const el = $('reviewPanel');
    const list = [st.review.you, st.review.ai].filter((r) => r && r.move);
    el.hidden = list.length === 0;
    el.innerHTML = list.map((rv) => `<div class="panel review">${reviewHtml(rv)}</div>`).join('');
  }

  function reviewHtml(rv) {
    const m = rv.move, who = rv.who === 'you' ? 'あなたの手' : 'AIの手';
    let html = `<div class="panel-head"><h2>${who}（${colorName(rv.color)}）<span class="coord">${m.name}</span> の講評</h2>` +
      `<span class="evalbox"><b class="evalnum">${signed(m.score)}</b><span class="badge ${m.rating.key}">${m.rating.label}</span></span></div>` +
      `<p class="summary">${esc(m.summary)}</p>` + reasonsHtml(m, 5);
    if (rv.best && rv.best.sq !== m.sq) {
      const b = rv.best;
      const head = `<p class="summary" style="margin-top:4px"><b>最善手は <span class="coord">${b.name}</span></b>（評価 ${scoreText(b, rv.exact)}）。`;
      if (b.good.length) {
        html += head + `その理由：</p>` + reasonsHtml(Object.assign({}, b, { reasons: b.good }), 3);
      } else {
        html += head + `目安の上では目立つ長所がなく欠点もあるが、先を読むと他の手より損が少ない。</p>` +
          reasonsHtml(Object.assign({}, b, { reasons: b.bad.concat(b.info) }), 3);
      }
    }
    return html;
  }

  function renderCands() {
    const el = $('cands');
    const ex = st.analysis;
    if (st.over) { $('candMeta').textContent = ''; el.innerHTML = '<p class="meta">対局は終わりました。「1手戻す」で検討を続けられます。</p>'; return; }
    if (!ex) { $('candMeta').textContent = ''; el.innerHTML = '<p class="meta">解析中…</p>'; return; }
    if (ex.pass) { el.innerHTML = ''; return; }
    const human = isHuman(st.turn);
    $('candTitle').textContent = `${colorName(st.turn)}の候補手と解説`;
    $('candMeta').textContent = ex.engine === '定石ブック' ? '定石ブックの評価値'
      : `${ex.engine || ''}：` + (ex.bookCount ? `ブック${ex.bookCount}手／他は` : '') +
        (ex.exact ? `完全読み（残り${ex.depth}マス）` : `${ex.depth}手先まで読んだ評価`);
    el.innerHTML = ex.moves.map((m) => {
      const open = st.open === m.sq;
      const first = (m.bad[0] && m.rating.key !== 'best' && m.rating.key !== 'good' ? m.bad[0] : m.good[0] || m.bad[0] || m.info[0]);
      return `<div class="cand ${open ? 'open' : ''}">` +
        `<button class="cand-head" data-open="${m.sq}" aria-expanded="${open}">` +
        `<span class="coord">${m.name}</span><b class="evalnum">${signed(m.score)}</b>` +
        `<span class="line1">${first ? esc(first.theory + '：' + first.text) : ''}</span>` +
        `<span class="tags">${m.book ? '<span class="booktag">定石</span>' : ''}<span class="badge ${m.rating.key}">${m.rating.label}</span></span></button>` +
        (open ? `<div class="cand-body"><p class="summary">${esc(m.summary)}</p>${reasonsHtml(m)}` +
          `<div class="cand-actions">` +
          (human ? `<button class="primary" data-play="${m.sq}">${m.name} に打つ</button>` : '') +
          `<button data-reply="${m.sq}">相手の応手を見る</button><span class="reply" id="reply-${m.sq}"></span></div></div>` : '') +
        `</div>`;
    }).join('');
  }

  /** 盤・一覧用の評価値表記（整数・符号付き） */
  function signed(v) { const r = Math.round(v); return (r > 0 ? '+' : r < 0 ? '−' : '±') + Math.abs(r); }

  function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  // ---------- イベント ----------
  $('board').addEventListener('click', (e) => {
    const cell = e.target.closest('.cell'); if (!cell) return;
    const sq = +cell.dataset.sq;
    if (!cell.classList.contains('legal')) return;
    if ($('confirm').checked && st.selected !== sq) {
      st.selected = sq; st.open = sq; render();
      const card = document.querySelector('.cand.open'); if (card) card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      return;
    }
    doMove(sq);
  });
  $('cands').addEventListener('click', (e) => {
    const op = e.target.closest('[data-open]'), pl = e.target.closest('[data-play]'), rp = e.target.closest('[data-reply]');
    if (pl) { doMove(+pl.dataset.play); return; }
    if (rp) {
      const sq = +rp.dataset.reply, out = $('reply-' + sq);
      out.textContent = '読んでいます…';
      (async () => {
        const b = st.board.slice(), p = st.turn;
        if (!O.play(b, sq, p)) return;
        let a;
        try { a = await ENG.analyze(b, -p, { edaxLevel: 10, builtin: { timeMs: 250, exactAt: 10 } }); }
        catch (err) { a = await ENG.analyze(b, -p, { forceBuiltin: true, builtin: { timeMs: 250, exactAt: 10 } }); }
        const el = $('reply-' + sq); if (!el) return;
        if (a.pass) { el.textContent = '相手は打てる場所がなくパスになります。'; return; }
        const r = a.moves[0];
        el.innerHTML = `相手の最善応手は <span class="coord">${O.sqName(r.sq)}</span>。その後の評価（自分から見て）${E.fmtScore(-r.score, a.exact)}`;
      })();
      return;
    }
    if (op) { const sq = +op.dataset.open; st.open = st.open === sq ? -1 : sq; st.selected = -1; render(); }
  });
  $('newgame').addEventListener('click', () => { savePrefs(); newGame(); });
  $('mode').addEventListener('change', () => { savePrefs(); newGame(); });
  $('level').addEventListener('change', () => { savePrefs(); st.level = $('level').value; });
  $('hintMode').addEventListener('change', () => { savePrefs(); render(); });
  $('confirm').addEventListener('change', () => { savePrefs(); st.selected = -1; render(); });
  $('undo').addEventListener('click', undo);
  $('chartTableBox').addEventListener('toggle', renderChart);
  let rz = 0;
  window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(renderChart, 150); });
  $('loadKifu').addEventListener('click', () => loadKifu($('kifuInput').value));
  $('copyKifu').addEventListener('click', () => {
    const text = st.moves.filter((m) => m !== 'pass').join('');
    const done = () => { st.note = '棋譜をコピーしました'; render(); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, () => { $('kifuInput').value = text; $('kifuInput').select(); });
    } else { $('kifuInput').value = text; $('kifuInput').select(); }
  });

  function engineLine() {
    const bk = ENG.book === 'ready' ? `＋定石ブック（${Math.round(window.OthelloBook.n / 10000)}万局面）` : ENG.book === 'loading' ? '（定石ブック読み込み中…）' : '';
    return '読み: ' + ENG.message + bk;
  }
  ENG.onBook = () => {
    $('engine').textContent = engineLine();
    cache.clear();
    if (ENG.book === 'ready' && isHuman(st.turn) && !st.over && !st.busy) { st.gen++; step(); }
  };
  ENG.onStatus = (status, message) => {
    const el = $('engine');
    el.textContent = engineLine();
    el.dataset.status = status;
    cache.clear();
    if (status !== 'loading' && isHuman(st.turn) && !st.over) { st.gen++; st.busy = false; step(); } // 新しいエンジンで解析し直す
  };
  loadPrefs();
  ENG.start('engine/');
  ENG.loadBook('engine/');
  newGame();
})();
