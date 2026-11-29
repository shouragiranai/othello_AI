// AI同士で1局打ち、全局面で解説を生成できるか確認する: node test/selfplay.js
const O = require('../src/othello.js'), E = require('../src/explain.js');
let b = O.initialBoard(), p = 1, n = 0, t0 = Date.now(), maxMs = 0;
const kifu = [];
while (true) {
  if (!O.legalMoves(b, p).length) { p = -p; if (!O.legalMoves(b, p).length) break; kifu.push('pass'); }
  const t = Date.now();
  const ex = E.explainAll(b, p, null, { timeMs: 300, exactAt: 14 });
  maxMs = Math.max(maxMs, Date.now() - t);
  const m = ex.moves[0];
  if (O.count(b).empty === 13) console.log('例(終盤):', m.summary, '\n  ' + m.reasons.map((r) => `[${r.theory}] ${r.text}`).join('\n  '));
  O.play(b, m.sq, p); kifu.push(m.name); p = -p; n++;
}
const c = O.count(b);
console.log(`${n}手 黒${c.black} 白${c.white} 合計${Date.now() - t0}ms 最大${maxMs}ms\n${kifu.join(' ')}`);
