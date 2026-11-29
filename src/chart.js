/* 形勢グラフ（黒から見た評価値の推移）。SVGで描き、ホバーで各手の詳細を出す。
   points: [{ ply(1始まり), name, color(1黒,-1白), val(黒から見た石差 or null), rating:{key,label}, diff, pass }] */
(function (root) {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs, parent) => {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  };
  const signed = (v) => { const r = Math.round(v); return (r > 0 ? '+' : r < 0 ? '−' : '±') + Math.abs(r); };

  function render(host, points, opts) {
    opts = opts || {};
    host.textContent = '';
    const W = Math.max(280, host.clientWidth || 480), H = 190;
    const m = { l: 40, r: 10, t: 12, b: 24 };
    const iw = W - m.l - m.r, ih = H - m.t - m.b;
    const data = points.filter((p) => !p.pass && p.val != null);
    const maxAbs = data.reduce((a, p) => Math.max(a, Math.abs(p.val)), 0);
    const yMax = Math.min(64, Math.max(16, Math.ceil((maxAbs + 2) / 8) * 8));
    const nPly = Math.max(60, points.length);
    const x = (ply) => m.l + (ply / nPly) * iw;
    const y = (v) => m.t + ih / 2 - (v / yMax) * (ih / 2);

    const svg = el('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': '形勢グラフ：黒から見た評価値の推移' }, host);
    const uid = 'c' + Math.random().toString(36).slice(2, 8);
    const defs = el('defs', {}, svg);
    const cpTop = el('clipPath', { id: uid + 't' }, defs); el('rect', { x: m.l, y: m.t, width: iw, height: ih / 2 }, cpTop);
    const cpBot = el('clipPath', { id: uid + 'b' }, defs); el('rect', { x: m.l, y: m.t + ih / 2, width: iw, height: ih / 2 }, cpBot);

    // グリッドと軸（控えめに）
    const g = el('g', { class: 'ch-grid' }, svg);
    const step = yMax / 2;
    for (let v = -yMax; v <= yMax; v += step) {
      el('line', { x1: m.l, x2: m.l + iw, y1: y(v), y2: y(v), class: v === 0 ? 'ch-zero' : 'ch-gridline' }, g);
      const t = el('text', { x: m.l - 6, y: y(v) + 4, 'text-anchor': 'end', class: 'ch-tick' }, g);
      t.textContent = v === 0 ? '0' : signed(v);
    }
    for (let ply = 0; ply <= nPly; ply += 10) {
      const t = el('text', { x: x(ply), y: H - 6, 'text-anchor': 'middle', class: 'ch-tick' }, g);
      t.textContent = ply === 0 ? '0手' : ply;
    }
    const lt = el('text', { x: m.l + 6, y: m.t + 12, class: 'ch-side ch-side-b' }, g); lt.textContent = '黒有利';
    const lb = el('text', { x: m.l + 6, y: m.t + ih - 4, class: 'ch-side ch-side-w' }, g); lb.textContent = '白有利';

    if (!data.length) {
      const t = el('text', { x: m.l + iw / 2, y: m.t + ih / 2 - 8, 'text-anchor': 'middle', class: 'ch-tick' }, svg);
      t.textContent = '打つと評価値の推移がここに表示されます';
      return;
    }

    // 連続区間ごとに面と線を描く（評価のない手はすき間）
    const segs = []; let cur = [];
    for (const p of points) {
      if (p.pass) continue;
      if (p.val == null) { if (cur.length) segs.push(cur); cur = []; } else cur.push(p);
    }
    if (cur.length) segs.push(cur);
    const areaG = el('g', {}, svg), lineG = el('g', {}, svg);
    for (const s of segs) {
      const pts = s.map((p) => `${x(p.ply)},${y(p.val)}`);
      const area = `M${x(s[0].ply)},${y(0)} L${pts.join(' L')} L${x(s[s.length - 1].ply)},${y(0)} Z`;
      el('path', { d: area, class: 'ch-area-b', 'clip-path': `url(#${uid}t)` }, areaG);
      el('path', { d: area, class: 'ch-area-w', 'clip-path': `url(#${uid}b)` }, areaG);
      if (s.length > 1) el('path', { d: 'M' + pts.join(' L'), class: 'ch-line' }, lineG);
    }
    // 疑問手・悪手と最新の手に印
    const dotG = el('g', {}, svg);
    for (const p of data) {
      if (p.rating && (p.rating.key === 'bad' || p.rating.key === 'dubious')) {
        el('circle', { cx: x(p.ply), cy: y(p.val), r: 4.5, class: 'ch-dot ch-dot-' + p.rating.key }, dotG);
      }
    }
    const last = data[data.length - 1];
    el('circle', { cx: x(last.ply), cy: y(last.val), r: 4.5, class: 'ch-dot ch-dot-last' }, dotG);

    // ホバー: 縦線＋ツールチップ（一番近い手に吸着）
    const hair = el('line', { y1: m.t, y2: m.t + ih, class: 'ch-hair', visibility: 'hidden' }, svg);
    const focus = el('circle', { r: 5, class: 'ch-dot ch-dot-focus', visibility: 'hidden' }, svg);
    const tip = document.createElement('div'); tip.className = 'ch-tip'; tip.hidden = true; host.appendChild(tip);
    const hit = el('rect', { x: m.l, y: 0, width: iw, height: H, fill: 'transparent', tabindex: 0, 'aria-label': 'グラフ上を動かすと各手の評価値を表示' }, svg);
    const show = (p) => {
      if (!p) return;
      hair.setAttribute('x1', x(p.ply)); hair.setAttribute('x2', x(p.ply)); hair.setAttribute('visibility', 'visible');
      focus.setAttribute('cx', x(p.ply)); focus.setAttribute('cy', y(p.val)); focus.setAttribute('visibility', 'visible');
      tip.textContent = '';
      const l1 = document.createElement('div'); l1.className = 'ch-tip-h';
      l1.textContent = `${p.ply}手目 ${p.color === 1 ? '黒' : '白'} ${p.name}`;
      const l2 = document.createElement('div');
      const adv = Math.round(p.val) === 0 ? '互角' : `${p.val > 0 ? '黒' : '白'}が${Math.abs(Math.round(p.val))}石有利`;
      l2.textContent = `評価 ${signed(p.val)}（${adv}）`;
      tip.append(l1, l2);
      if (p.rating) {
        const l3 = document.createElement('div');
        l3.textContent = p.rating.key === 'best' ? `${p.rating.label}` : `${p.rating.label}（最善より${Math.round(p.diff)}石損）`;
        tip.appendChild(l3);
      }
      tip.hidden = false;
      const px = x(p.ply), tw = tip.offsetWidth;
      tip.style.left = Math.min(Math.max(0, px - tw / 2), W - tw) + 'px';
      tip.style.top = (y(p.val) < m.t + ih / 2 ? y(p.val) + 12 : Math.max(0, y(p.val) - tip.offsetHeight - 12)) + 'px';
    };
    const nearest = (clientX) => {
      const r = svg.getBoundingClientRect();
      const ply = ((clientX - r.left) - m.l) / iw * nPly;
      let best = null, bd = Infinity;
      for (const p of data) { const d = Math.abs(p.ply - ply); if (d < bd) { bd = d; best = p; } }
      return best;
    };
    let kIdx = data.length - 1;
    hit.addEventListener('pointermove', (e) => { const p = nearest(e.clientX); kIdx = data.indexOf(p); show(p); });
    hit.addEventListener('pointerdown', (e) => { const p = nearest(e.clientX); kIdx = data.indexOf(p); show(p); });
    hit.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });
    hit.addEventListener('focus', () => show(data[kIdx]));
    hit.addEventListener('blur', hide);
    hit.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') { kIdx = Math.max(0, kIdx - 1); show(data[kIdx]); e.preventDefault(); }
      if (e.key === 'ArrowRight') { kIdx = Math.min(data.length - 1, kIdx + 1); show(data[kIdx]); e.preventDefault(); }
    });
    function hide() { hair.setAttribute('visibility', 'hidden'); focus.setAttribute('visibility', 'hidden'); tip.hidden = true; }
  }

  /** 表で見る（グラフと同じ数値） */
  function table(host, points) {
    host.textContent = '';
    const rows = points.filter((p) => !p.pass);
    if (!rows.length) return;
    const t = document.createElement('table'); t.className = 'ch-table';
    const head = t.createTHead().insertRow();
    for (const h of ['手', '着手', '評価（黒から）', '判定']) { const th = document.createElement('th'); th.textContent = h; head.appendChild(th); }
    const body = t.createTBody();
    for (const p of rows) {
      const r = body.insertRow();
      r.insertCell().textContent = p.ply;
      r.insertCell().textContent = `${p.color === 1 ? '黒' : '白'} ${p.name}`;
      r.insertCell().textContent = p.val == null ? '…' : signed(p.val);
      r.insertCell().textContent = p.rating ? p.rating.label + (p.rating.key === 'best' ? '' : `（−${Math.round(p.diff)}）`) : '';
    }
    host.appendChild(t);
  }

  root.OthelloChart = { render, table };
})(typeof globalThis !== 'undefined' ? globalThis : this);
