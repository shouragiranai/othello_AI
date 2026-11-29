// node test/test.js
const assert = require('assert');
const O = require('../src/othello.js');
const AI = require('../src/ai.js');
const E = require('../src/explain.js');

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('ok -', name); }

test('初期局面の合法手', () => {
  const b = O.initialBoard();
  assert.deepStrictEqual(O.legalMoves(b, O.BLACK).map(O.sqName).sort(), ['c4', 'd3', 'e6', 'f5']);
  const f = O.play(b, O.parseSq('f5'), O.BLACK);
  assert.deepStrictEqual(f.map(O.sqName), ['e5']);
  assert.deepStrictEqual(O.count(b), { black: 4, white: 1, empty: 59 });
});

// 枝刈りなしの全探索
function brute(b, p, passed) {
  const ms = O.legalMoves(b, p);
  if (!ms.length) return passed ? AI.discDiff(b, p) : -brute(b, -p, true);
  let best = -Infinity;
  for (const m of ms) { const f = O.play(b, m, p); best = Math.max(best, -brute(b, -p, false)); O.undo(b, m, p, f); }
  return best;
}
function rnd(seed) { return () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }; }
function randomPosition(seed, empties) {
  const r = rnd(seed); let b = O.initialBoard(), p = 1;
  while (O.count(b).empty > empties) {
    const ms = O.legalMoves(b, p);
    if (!ms.length) { p = -p; if (!O.legalMoves(b, p).length) return null; continue; }
    O.play(b, ms[Math.floor(r() * ms.length)], p); p = -p;
  }
  if (!O.legalMoves(b, p).length) p = -p;
  if (!O.legalMoves(b, p).length) return null;
  return { b, p };
}

test('完全読みが全探索と一致（各手の石差）', () => {
  let checked = 0;
  for (let seed = 1; checked < 15; seed++) {
    const pos = randomPosition(seed, 8); if (!pos) continue;
    const a = AI.analyze(pos.b, pos.p, { exactAt: 10 });
    assert.ok(a.exact);
    for (const m of a.moves) {
      const b = pos.b.slice(); O.play(b, m.sq, pos.p);
      assert.strictEqual(m.score, -brute(b, -pos.p, false), `seed ${seed} ${O.sqName(m.sq)}`);
    }
    checked++;
  }
});

test('X打ちは悪手として説明される', () => {
  // 黒がb2(X)に打てる局面を作る: a1空き
  const b = new Array(64).fill(0);
  const set = (s, v) => { b[O.parseSq(s)] = v; };
  set('c3', -1); set('d4', 1); set('d5', 1); set('e4', -1); set('e5', 1); set('c4', 1);
  const f = E.features(b, 1, O.parseSq('b2'));
  assert.ok(f.isX);
  const rs = E.reasons(f, { n: 1, minOppMob: 0, maxOppMob: 0, minOpen: 0, maxOpen: 0 });
  assert.ok(rs.some((r) => r.theory === 'X打ち' && r.tone === 'bad'));
});

test('中割り（開放度0）を検出', () => {
  const b = new Array(64).fill(1); // 黒で埋め、一部を白に
  b[O.parseSq('d4')] = -1; b[O.parseSq('h8')] = 0; b[O.parseSq('a1')] = 0;
  // d4の白をc3から挟む: c3を空けて黒d4..e5
  b[O.parseSq('c3')] = 0; b[O.parseSq('e5')] = 1;
  // 白番: c3に打つと… ここでは黒番でc3: c3-d4(白)-e5(黒)
  const f = E.features(b, 1, O.parseSq('c3'));
  assert.strictEqual(f.flips, 1);
  assert.ok(f.openness <= 1);
});

test('全合法手に解説が付く（序盤・中盤・終盤）', () => {
  for (const [seed, emp] of [[3, 56], [5, 36], [9, 16]]) {
    const pos = randomPosition(seed, emp); if (!pos) continue;
    const r = E.explainAll(pos.b, pos.p, null, { timeMs: 200 });
    assert.strictEqual(r.moves.length, O.legalMoves(pos.b, pos.p).length);
    for (const m of r.moves) { assert.ok(m.summary.length > 0); assert.ok(m.reasons.length > 0); }
    assert.strictEqual(r.moves[0].rating.key, 'best');
  }
});

console.log(`\n${passed} tests passed`);
