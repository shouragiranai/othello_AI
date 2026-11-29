// Edax(WebAssembly) の動作確認: node test/edax.test.js
// engine/edax.js, edax.wasm, eval.dat.gz が必要（engine/build.sh で作成）
const assert = require('assert'), fs = require('fs'), path = require('path'), zlib = require('zlib');
const O = require('../src/othello.js'), AI = require('../src/ai.js');
const dir = path.join(__dirname, '..', 'engine');

(async () => {
  const createEdax = require(path.join(dir, 'edax.js'));
  const M = await createEdax({ locateFile: (f) => path.join(dir, f), print: () => {}, printErr: () => {} });
  M.FS.writeFile('/eval.dat', zlib.gunzipSync(fs.readFileSync(path.join(dir, 'eval.dat.gz'))));
  M.ccall('ew_init', 'number', ['string', 'number'], ['/eval.dat', 18]);
  const out = M._malloc(4 * 4 * 64);
  const analyze = (b, p, level) => {
    const s = b.map((v) => (v === 1 ? 'X' : v === -1 ? 'O' : '-')).join('') + (p === 1 ? 'X' : 'O');
    const n = M.ccall('ew_analyze', 'number', ['string', 'number', 'number'], [s, level, out]);
    const r = []; for (let i = 0; i < n; i++) r.push({ sq: M.HEAP32[(out >> 2) + 4 * i], score: M.HEAP32[(out >> 2) + 4 * i + 1], depth: M.HEAP32[(out >> 2) + 4 * i + 2], sel: M.HEAP32[(out >> 2) + 4 * i + 3] });
    return r;
  };

  // 初期局面: 4手とも同じ評価（対称）
  const init = analyze(O.initialBoard(), 1, 10);
  assert.strictEqual(init.length, 4);
  assert.ok(init.every((m) => m.score === init[0].score));
  console.log('ok - 初期局面の4手が同評価');

  // 虎定石: f5 d6 c3 の後、白の最善は d3
  const b = O.initialBoard();
  [['f5', 1], ['d6', -1], ['c3', 1]].forEach(([m, p]) => O.play(b, O.parseSq(m), p));
  assert.strictEqual(O.sqName(analyze(b, -1, 14)[0].sq), 'd3');
  console.log('ok - 虎定石で d3 を最善とする');

  // 終盤: 内蔵AIの完全読み（全探索と照合済み）と全手の石差が一致
  function rnd(seed) { return () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }; }
  let checked = 0;
  for (let seed = 1; checked < 10; seed++) {
    const r = rnd(seed); const bb = O.initialBoard(); let p = 1, dead = false;
    while (O.count(bb).empty > 12) {
      const ms = O.legalMoves(bb, p);
      if (!ms.length) { p = -p; if (!O.legalMoves(bb, p).length) { dead = true; break; } continue; }
      O.play(bb, ms[Math.floor(r() * ms.length)], p); p = -p;
    }
    if (dead) continue; if (!O.legalMoves(bb, p).length) p = -p; if (!O.legalMoves(bb, p).length) continue;
    const js = new Map(AI.analyze(bb, p, { exactAt: 14 }).moves.map((m) => [m.sq, m.score]));
    const ed = analyze(bb, p, 21);
    assert.strictEqual(ed.length, js.size);
    for (const m of ed) {
      assert.strictEqual(m.score, js.get(m.sq), `seed ${seed} ${O.sqName(m.sq)}`);
      assert.ok(m.depth >= 11 && m.sel === 5, `完全読みの判定 depth=${m.depth} sel=${m.sel}`);
    }
    checked++;
  }
  console.log('ok - 終盤10局面で完全読みの石差が一致');
})().catch((e) => { console.error(e); process.exit(1); });
