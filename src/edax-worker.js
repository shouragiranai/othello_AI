/* Edax(WebAssembly) を動かす Web Worker。
   受信: {type:'analyze', id, board(64要素: 1黒,-1白,0空), player, level}
   送信: {type:'ready'} / {type:'error', message} / {type:'result', id, moves:[{sq,score,depth,selectivity}], empties} */
'use strict';
let M = null, out = 0;

// 評価データの置き方: eval.dat.gz（通常）か、.gz を base64 にした eval.dat.gz.b64.txt（.gzを配信できない場所向け）
async function fetchEvalBytes(base) {
  let res = await fetch(base + 'eval.dat.gz').catch(() => null);
  if (res && res.ok) return new Uint8Array(await res.arrayBuffer());
  res = await fetch(base + 'eval.dat.gz.b64.txt').catch(() => null);
  if (res && res.ok) {
    const bin = atob((await res.text()).replace(/\s+/g, ''));
    const buf = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    return buf;
  }
  throw new Error('評価データを取得できません');
}

async function loadEval(base) {
  // .gz を展開（DecompressionStream 対応ブラウザ）。サーバ側で展開済みの場合もあるので先頭を見て判定
  const buf = await fetchEvalBytes(base);
  if (buf[0] === 0x1f && buf[1] === 0x8b) {
    if (typeof DecompressionStream === 'undefined') throw new Error('このブラウザは圧縮データの展開に対応していません');
    const ds = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(ds).arrayBuffer());
  }
  return buf;
}

async function init(base) {
  importScripts(base + 'edax.js');
  M = await self.createEdax({ locateFile: (f) => base + f, print: () => {}, printErr: () => {} });
  const data = await loadEval(base);
  M.FS.writeFile('/eval.dat', data);
  M.ccall('ew_init', 'number', ['string', 'number'], ['/eval.dat', 19]);
  out = M._malloc(4 * 4 * 64);
}

function analyze(board, player, level) {
  const s = board.map((v) => (v === 1 ? 'X' : v === -1 ? 'O' : '-')).join('') + (player === 1 ? 'X' : 'O');
  const n = M.ccall('ew_analyze', 'number', ['string', 'number', 'number'], [s, level, out]);
  const h = M.HEAP32, base = out >> 2, moves = [];
  for (let i = 0; i < n; i++) {
    moves.push({ sq: h[base + 4 * i], score: h[base + 4 * i + 1], depth: h[base + 4 * i + 2], selectivity: h[base + 4 * i + 3] });
  }
  return moves;
}

let ready = null;
self.onmessage = async (e) => {
  const msg = e.data;
  if (msg.type === 'init') {
    ready = init(msg.base).then(() => self.postMessage({ type: 'ready' }),
      (err) => self.postMessage({ type: 'error', message: String(err && err.message || err) }));
    return;
  }
  if (msg.type === 'analyze') {
    try {
      await ready;
      const t = Date.now();
      const moves = analyze(msg.board, msg.player, msg.level);
      self.postMessage({ type: 'result', id: msg.id, moves, ms: Date.now() - t });
    } catch (err) {
      self.postMessage({ type: 'result', id: msg.id, error: String(err && err.message || err) });
    }
  }
};
