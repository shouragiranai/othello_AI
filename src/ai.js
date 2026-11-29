/* 探索AI: 評価関数 + αβ探索(反復深化) + 終盤完全読み。
   評価値の単位はおおよそ「石差」になるよう調整している。 */
(function (root) {
  'use strict';
  const O = root.Othello || (typeof require !== 'undefined' ? require('./othello.js') : null);
  const { EMPTY, NEIGHBORS, CORNERS, X_SQUARES, C_SQUARES } = O;

  // 辺(隅→隅)の並び。安定石(確定石)の簡易判定に使う
  const EDGES = [
    [0, 1, 2, 3, 4, 5, 6, 7], [56, 57, 58, 59, 60, 61, 62, 63],
    [0, 8, 16, 24, 32, 40, 48, 56], [7, 15, 23, 31, 39, 47, 55, 63],
  ];

  /** 辺上の確定石数（隅から連続する同色石・埋まった辺）の簡易計算 */
  function stableCount(b, p) {
    const stable = new Set();
    for (const e of EDGES) {
      let full = true;
      for (const s of e) if (b[s] === EMPTY) { full = false; break; }
      if (full) { for (const s of e) if (b[s] === p) stable.add(s); continue; }
      if (b[e[0]] === p) for (let i = 0; i < 8 && b[e[i]] === p; i++) stable.add(e[i]);
      if (b[e[7]] === p) for (let i = 7; i >= 0 && b[e[i]] === p; i--) stable.add(e[i]);
    }
    return stable.size;
  }

  /** p の石のうち空きマスに接している石（=外側の石, 壁になりうる石）の数 */
  function frontierCount(b, p) {
    let n = 0;
    for (let s = 0; s < 64; s++) {
      if (b[s] !== p) continue;
      const nb = NEIGHBORS[s];
      for (let i = 0; i < nb.length; i++) if (b[nb[i]] === EMPTY) { n++; break; }
    }
    return n;
  }

  function discDiff(b, p) {
    let d = 0, e = 0;
    for (let i = 0; i < 64; i++) { d += b[i] * p; if (b[i] === EMPTY) e++; }
    // 終局時の空きマスは勝者のものとする（日本ルール準拠）
    if (d > 0) d += e; else if (d < 0) d -= e;
    return d;
  }

  /** p から見た静的評価 */
  function evaluate(b, p) {
    let s = 0, empties = 0;
    for (let i = 0; i < 64; i++) if (b[i] === EMPTY) empties++;
    for (const c of CORNERS) s += 8 * b[c] * p;
    for (const x in X_SQUARES) if (b[X_SQUARES[x]] === EMPTY) s -= 4 * b[x] * p;
    for (const c in C_SQUARES) if (b[C_SQUARES[c]] === EMPTY) s -= 1.5 * b[c] * p;
    const m1 = O.countMoves(b, p), m2 = O.countMoves(b, -p);
    s += 1.0 * (m1 - m2);                                   // 手数理論
    s += 0.35 * (frontierCount(b, -p) - frontierCount(b, p)); // 開放度/壁（潜在的な手数）
    s += 1.0 * (stableCount(b, p) - stableCount(b, -p));      // 確定石
    if (empties <= 14) {
      let d = 0; for (let i = 0; i < 64; i++) d += b[i] * p;
      s += 0.3 * d;
    }
    return s;
  }

  const ABORT = { abort: true };
  let nodes = 0, deadline = Infinity;

  function orderMoves(b, p, moves) {
    const scored = moves.map((m) => {
      if (CORNERS.includes(m)) return { m, k: -100 };
      const f = O.play(b, m, p);
      const k = O.countMoves(b, -p) + (X_SQUARES[m] !== undefined && b[X_SQUARES[m]] === EMPTY ? 5 : 0);
      O.undo(b, m, p, f);
      return { m, k };
    });
    scored.sort((a, c) => a.k - c.k);
    return scored.map((x) => x.m);
  }

  function negamax(b, p, depth, alpha, beta, passed, exact) {
    nodes++;
    if ((nodes & 2047) === 0 && Date.now() > deadline) throw ABORT;
    if (depth === 0 && !exact) return evaluate(b, p);
    let moves = O.legalMoves(b, p);
    if (moves.length === 0) {
      if (passed) return discDiff(b, p);
      return -negamax(b, -p, depth, -beta, -alpha, true, exact);
    }
    if (moves.length > 1 && (exact ? depth > 6 : depth >= 3)) moves = orderMoves(b, p, moves);
    let best = -Infinity;
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      const f = O.play(b, m, p);
      const v = -negamax(b, -p, depth - 1, -beta, -alpha, false, exact);
      O.undo(b, m, p, f);
      if (v > best) best = v;
      if (v > alpha) alpha = v;
      if (alpha >= beta) break;
    }
    return best;
  }

  /**
   * 全合法手それぞれの評価値を求める。
   * opts.timeMs: 中盤の思考時間, opts.exactAt: 空きマスがこれ以下なら完全読み, opts.maxDepth
   * 戻り値: { moves: [{sq, score}], depth, exact } (score は手番側から見た値, 降順)
   */
  function analyze(board, p, opts) {
    opts = opts || {};
    const timeMs = opts.timeMs != null ? opts.timeMs : 1000;
    const exactAt = opts.exactAt != null ? opts.exactAt : 14;
    const maxDepth = opts.maxDepth || 20;
    const b = board.slice();
    const moves = O.legalMoves(b, p);
    if (moves.length === 0) return { moves: [], depth: 0, exact: false, pass: true };
    let empties = 0; for (let i = 0; i < 64; i++) if (b[i] === EMPTY) empties++;
    nodes = 0;

    const searchAll = (depth, exact) => moves.map((sq) => {
      const f = O.play(b, sq, p);
      const v = -negamax(b, -p, depth - 1, -Infinity, Infinity, false, exact);
      O.undo(b, sq, p, f);
      return { sq, score: v };
    });

    const start = Date.now();
    if (empties <= exactAt) {
      // 完全読み。時間切れなら中盤探索にフォールバック
      deadline = empties <= 10 ? Infinity : start + (opts.exactTimeMs || 4000);
      try {
        const res = searchAll(64, true);
        res.sort((a, c) => c.score - a.score);
        return { moves: res, depth: empties, exact: true, nodes };
      } catch (e) {
        if (e !== ABORT) throw e;
      }
    }

    let result = null, done = 0;
    for (let d = 1; d <= Math.min(maxDepth, empties); d++) {
      deadline = d <= 2 ? Infinity : start + timeMs;
      try {
        result = searchAll(d, false);
        done = d;
      } catch (e) {
        if (e !== ABORT) throw e;
        break;
      }
      if (Date.now() - start > timeMs * 0.45) break; // 次の深さは間に合わない見込み
    }
    result.sort((a, c) => c.score - a.score);
    return { moves: result, depth: done, exact: false, nodes };
  }

  const api = { analyze, evaluate, stableCount, frontierCount, discDiff, EDGES };
  root.OthelloAI = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
