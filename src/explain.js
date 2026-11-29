/* 各合法手について「なぜ良い/悪いか」を人間向けに説明する。
   探索の評価値（どれだけ損か）＋ オセロ理論に基づく特徴量（手数・開放度・中央志向・隅・X/C・偶数理論・確定石）
   を組み合わせて文章を作る。 */
(function (root) {
  'use strict';
  const O = root.Othello || (typeof require !== 'undefined' ? require('./othello.js') : null);
  const AI = root.OthelloAI || (typeof require !== 'undefined' ? require('./ai.js') : null);
  const { EMPTY, NEIGHBORS, CORNERS, X_SQUARES, C_SQUARES, sqName } = O;

  const RATINGS = [
    { key: 'best', label: '最善', max: 0.5 },
    { key: 'good', label: '好手', max: 2.5 },
    { key: 'ok', label: '普通', max: 5 },
    { key: 'dubious', label: '疑問手', max: 10 },
    { key: 'bad', label: '悪手', max: Infinity },
  ];
  function rate(diff) {
    for (const r of RATINGS) if (diff <= r.max) return r;
    return RATINGS[RATINGS.length - 1];
  }

  function countEmpty(b) { let n = 0; for (let i = 0; i < 64; i++) if (b[i] === EMPTY) n++; return n; }

  /** 空きマスの連結領域（8近傍）。偶数理論用 */
  function emptyRegions(b) {
    const id = new Array(64).fill(-1), regions = [];
    for (let s = 0; s < 64; s++) {
      if (b[s] !== EMPTY || id[s] >= 0) continue;
      const cells = [], stack = [s]; id[s] = regions.length;
      while (stack.length) {
        const x = stack.pop(); cells.push(x);
        for (const y of NEIGHBORS[x]) if (b[y] === EMPTY && id[y] < 0) { id[y] = regions.length; stack.push(y); }
      }
      regions.push(cells);
    }
    return { id, regions };
  }

  function legalCorners(b, p) { return CORNERS.filter((c) => O.canPlay(b, c, p)); }

  /** 1手の特徴量を計算 */
  function features(board, p, sq) {
    const b = board.slice();
    const empBefore = countEmpty(b);
    const oppMobBefore = O.countMoves(b, -p);
    const myFrontBefore = AI.frontierCount(b, p);
    const myStableBefore = AI.stableCount(b, p);
    const oppCornersBefore = legalCorners(b, -p);
    const regionInfo = emptyRegions(b);
    const region = regionInfo.regions[regionInfo.id[sq]];

    const flips = O.play(b, sq, p);
    // 開放度: 返した石に隣接する空きマス（重複なし）
    const openSet = new Set();
    for (const f of flips) for (const n of NEIGHBORS[f]) if (b[n] === EMPTY) openSet.add(n);
    let placedOpen = 0;
    for (const n of NEIGHBORS[sq]) if (b[n] === EMPTY) placedOpen++;

    const oppMoves = O.legalMoves(b, -p);
    const myMovesNext = O.legalMoves(b, p); // 次に自分の番が来たときの手
    const oppCornersAfter = legalCorners(b, -p);
    const newOppCorners = oppCornersAfter.filter((c) => !oppCornersBefore.includes(c));
    const myCornersNext = legalCorners(b, p);

    const r = sq >> 3, c = sq & 7;
    const ring = Math.max(Math.abs(r - 3.5), Math.abs(c - 3.5)); // 0.5=中央4マス … 3.5=辺
    const xCorner = X_SQUARES[sq];
    const cCorner = C_SQUARES[sq];

    return {
      sq, flips: flips.length, flipList: flips,
      openness: openSet.size, openSquares: [...openSet], placedOpen,
      oppMobBefore, oppMob: oppMoves.length, oppMoves,
      myMob: myMovesNext.length,
      frontierDelta: AI.frontierCount(b, p) - myFrontBefore,
      stableDelta: AI.stableCount(b, p) - myStableBefore,
      isCorner: CORNERS.includes(sq),
      isX: xCorner !== undefined && board[xCorner] === EMPTY, xCorner,
      isC: cCorner !== undefined && board[cCorner] === EMPTY, cCorner,
      isEdge: O.isEdge(sq),
      newOppCorners, myCornersNext,
      oppPass: oppMoves.length === 0,
      ring,
      empties: empBefore,
      regionSize: region ? region.length : 0,
      regionCount: regionInfo.regions.length,
      after: b,
    };
  }

  function phaseOf(empties) {
    if (empties > 44) return 'opening';
    if (empties > 20) return 'middle';
    return 'end';
  }

  /** 特徴量から理由のリストを作る。ctx は候補手全体の統計 */
  function reasons(f, ctx) {
    const R = [];
    const add = (tone, weight, theory, text) => R.push({ tone, weight, theory, text });
    const phase = phaseOf(f.empties);

    // --- 隅・X・C ---
    if (f.isCorner) add('good', 10, '隅', `隅を取る手。隅の石は二度と返されない確定石で、そこから辺の石も確定させていける。`);
    if (f.isX) {
      const danger = f.newOppCorners.includes(f.xCorner);
      add('bad', danger ? 10 : 7, 'X打ち',
        `隅${sqName(f.xCorner)}が空いているのにその斜め隣（Xマス）に打つ「X打ち」。` +
        (danger ? `実際にこの直後、相手は隅${sqName(f.xCorner)}を取れるようになる。` : `今すぐではなくても、後で隅を取られる足がかりを与えやすい。`));
    }
    if (f.isC) {
      add('bad', f.newOppCorners.includes(f.cCorner) ? 8 : 3, 'C打ち',
        `隅${sqName(f.cCorner)}の隣（Cマス）に打つ「C打ち」。辺の形しだいで隅を取られる危険がある。`);
    }
    const otherNewCorners = f.newOppCorners.filter((c) => c !== f.xCorner && c !== f.cCorner);
    if (otherNewCorners.length) {
      add('bad', 9, '隅', `この手で相手に隅${otherNewCorners.map(sqName).join('・')}を取られるようになってしまう。`);
    }
    if (f.myCornersNext.length && !f.isCorner && f.newOppCorners.length === 0) {
      add('good', 2, '隅', `次に自分が隅${f.myCornersNext.map(sqName).join('・')}を狙える形が残る。`);
    }

    // --- パス ---
    if (f.oppPass && f.empties > 1) {
      add('good', 8, '手数理論', `相手の打てる場所が0になり、相手はパス。自分が続けて打てる。`);
    }

    // --- 手数理論 ---
    if (!f.oppPass) {
      const rel = ctx.n >= 2 ? (f.oppMob <= ctx.minOppMob ? 'min' : f.oppMob >= ctx.maxOppMob && ctx.maxOppMob > ctx.minOppMob ? 'max' : 'mid') : 'mid';
      const base = `この手の後、相手の打てる場所は${f.oppMob}箇所（今の局面なら${f.oppMobBefore}箇所）、自分の次の打てる場所は${f.myMob}箇所。`;
      if (rel === 'min' && ctx.maxOppMob > ctx.minOppMob) {
        add('good', 5, '手数理論', base + `候補手の中で相手の手を最も少なくできる。相手の選択肢を減らすほど、相手は悪い所に打たざるを得なくなる。`);
      } else if (rel === 'max') {
        add('bad', 5, '手数理論', base + `候補手の中で相手に最も多くの打ち場所を与えてしまう。`);
      } else if (f.oppMob - f.oppMobBefore >= 3) {
        add('bad', 3, '手数理論', base + `相手の打てる場所が増えてしまう。`);
      } else {
        add('info', 1, '手数理論', base);
      }
      if (f.myMob <= 2 && f.empties > 12) {
        add('bad', 4, '手数理論', `自分の次の打てる場所が${f.myMob}箇所しかなく、次の手番で打ちたくない所に打たされる危険がある。`);
      }
    }

    // --- 開放度理論 / 中割り ---
    if (phase !== 'end' || f.empties > 8) {
      if (f.openness === 0) {
        add('good', 6, '開放度理論', `返す石がすべて空きマスに接していない「中割り」（開放度0）。相手に新しい打ち場所をほとんど与えない理想的な手。`);
      } else if (f.openness <= ctx.minOpen && ctx.maxOpen > ctx.minOpen) {
        add('good', 4, '開放度理論', `開放度${f.openness}（返す石に接する空きマスの数）。候補手の中で最も低く、相手に新しい打ち場所を与えにくい。`);
      } else if (f.openness >= ctx.maxOpen && ctx.maxOpen > ctx.minOpen && f.openness >= 4) {
        add('bad', 4, '開放度理論', `開放度${f.openness}と高い（候補手で最大）。返した石の周りの空きマス${f.openSquares.map(sqName).join('・')}が、相手の新しい打ち場所になりやすい。`);
      } else {
        add('info', 1, '開放度理論', `開放度${f.openness}（候補手の範囲は${ctx.minOpen}〜${ctx.maxOpen}）。`);
      }
    }

    // --- 中央志向 / 壁 ---
    if (phase !== 'end') {
      if (f.frontierDelta >= 3) {
        add('bad', 4, '中央志向', `外側（空きマスに接する所）の自分の石が${f.frontierDelta}個増え、「壁」ができる。壁は相手の打ち場所を増やし、自分の打ち場所を減らす。石は内側（中央寄り）に置きたい。`);
      } else if (f.frontierDelta <= 0 && !f.isEdge) {
        add('good', 3, '中央志向', `外側に自分の石を増やさない（外側の自分の石 ${f.frontierDelta >= 0 ? '+' : ''}${f.frontierDelta}）。石を内側にまとめる中央志向に沿った手。`);
      }
      if (f.placedOpen >= 6 && !f.isEdge) {
        add('bad', 2, '中央志向', `打った石自体が周り${f.placedOpen}マスの空きに面しており、外側へ飛び出す形になる。`);
      }
      if (phase === 'opening' && f.ring <= 1.5 && f.openness <= ctx.minOpen + 1 && f.frontierDelta < 3) {
        add('good', 1, '中央志向', `序盤に中央付近で静かに打つ手。序盤は中央で争い、外側に出ていかないのが基本。`);
      }
    }

    // --- 取りすぎ ---
    if (phase !== 'end' && f.flips >= 5 && !f.isCorner) {
      add('bad', 3, '手数理論', `一度に${f.flips}枚も返す。序中盤は自分の石が多いほど相手の打ち場所が増え、自分の打ち場所は減る（石は少ない方が有利なことが多い）。`);
    } else if (phase !== 'end' && f.flips === 1 && f.openness <= 2) {
      add('good', 1, '開放度理論', `1枚だけ返す静かな手。盤面を荒らさず相手に手を与えない。`);
    }

    // --- 確定石 ---
    if (f.stableDelta >= 2) add('good', Math.min(6, 1 + f.stableDelta / 2), '確定石', `確定石（もう返されない石）が${f.stableDelta}個増える。`);

    // --- 辺 ---
    if (f.isEdge && !f.isCorner && !f.isC && f.newOppCorners.length === 0 && phase !== 'end') {
      add('info', 1, '辺', `辺に打つ手。辺の石は返されにくいが、辺の形（ウイング・山など）しだいで後に隅を狙われることがある。`);
    }

    // --- 偶数理論（終盤） ---
    if (f.empties <= 20 && f.empties > 1) {
      if (f.regionSize % 2 === 1) {
        add('good', 3, '偶数理論', `空きマス${f.regionSize}個（奇数）の領域に打つ。偶数理論では奇数の空き領域に先着すると、その領域の最後の1手を自分が打てやすく有利。`);
      } else {
        add('bad', 2, '偶数理論', `空きマス${f.regionSize}個（偶数）の領域に打つ。偶数理論ではこの領域の最後の1手を相手に打たれやすい（自分から偶数領域に手を付けるのは原則不利）。`);
      }
    }
    return R;
  }

  /**
   * 盤面の全合法手を解説する。
   * analysis: OthelloAI.analyze の結果（省略時はここで計算）
   */
  function explainAll(board, p, analysis, opts) {
    analysis = analysis || AI.analyze(board, p, opts);
    if (analysis.pass) return { pass: true, moves: [] };
    const best = analysis.moves[0].score;
    const feats = analysis.moves.map((m) => features(board, p, m.sq));
    const ctx = {
      n: feats.length,
      minOppMob: Math.min(...feats.map((f) => f.oppMob)),
      maxOppMob: Math.max(...feats.map((f) => f.oppMob)),
      minOpen: Math.min(...feats.map((f) => f.openness)),
      maxOpen: Math.max(...feats.map((f) => f.openness)),
    };
    const moves = analysis.moves.map((m, i) => {
      const f = feats[i];
      const diff = best - m.score;
      const rating = i === 0 ? RATINGS[0] : rate(diff);
      const rs = reasons(f, ctx);
      if (m.book) rs.unshift({ tone: 'info', weight: 2, theory: '定石', text: '定石ブックに載っている手。評価値はブックの深い読み（Edaxレベル32）による。' });
      const good = rs.filter((r) => r.tone === 'good').sort((a, b) => b.weight - a.weight);
      const bad = rs.filter((r) => r.tone === 'bad').sort((a, b) => b.weight - a.weight);
      const info = rs.filter((r) => r.tone === 'info');
      return {
        sq: m.sq, name: sqName(m.sq), score: m.score, diff, rating, book: !!m.book,
        features: f, reasons: rs, good, bad, info,
        summary: summarize(sqName(m.sq), rating, diff, good, bad, analysis.exact, i === 0, analysis.moves[0], analysis.engine),
      };
    });
    return { pass: false, exact: analysis.exact, depth: analysis.depth, moves };
  }

  function fmtScore(v, exact) {
    if (exact || Number.isInteger(v)) return (v > 0 ? '+' : '') + Math.round(v) + (exact ? '石' : '');
    return (v > 0 ? '+' : '') + v.toFixed(1);
  }

  function summarize(name, rating, diff, good, bad, exact, isBest, bestMove, engine) {
    const topGood = good.slice(0, 2).map((r) => r.theory);
    const topBad = bad.slice(0, 2).map((r) => r.theory);
    let s = `${name}は【${rating.label}】。`;
    if (isBest) {
      s += exact ? `完全読みで最善の手。` : bestMove.book ? `定石ブックで最も評価が高い手。` : `${engine || 'AI'}の読みで最も評価が高い手。`;
      if (topGood.length) s += `主な理由：${uniq(topGood).join('・')}。`;
      if (bad.length && bad[0].weight >= 4) s += bestMove.book ? `（${bad[0].theory}の面では欠点もあるが、定石ブックの評価ではこれが一番良い）` : `（${bad[0].theory}の面では欠点もあるが、読んだ結果これが一番良い）`;
    } else {
      const lose = exact ? `${Math.round(diff)}石` : Number.isInteger(diff) ? `約${diff}石` : `評価値${diff.toFixed(1)}`;
      s += `最善手${sqName(bestMove.sq)}より${lose}損。`;
      if (topBad.length) s += `主な問題：${uniq(topBad).join('・')}。`;
      else if (topGood.length) s += `理論上は悪くない（${uniq(topGood).join('・')}）が、先を読むと最善手に及ばない。`;
    }
    return s;
  }
  function uniq(a) { return [...new Set(a)]; }

  /** その手を打った後の相手の最善応手（短時間の読み） */
  function bestReply(board, p, sq, opts) {
    const b = board.slice();
    if (!O.play(b, sq, p)) return null;
    const a = AI.analyze(b, -p, Object.assign({ timeMs: 200, exactAt: 10 }, opts || {}));
    if (a.pass) return { pass: true };
    return { pass: false, sq: a.moves[0].sq, name: sqName(a.moves[0].sq), score: a.moves[0].score, exact: a.exact };
  }

  const api = { explainAll, features, reasons, bestReply, emptyRegions, RATINGS, fmtScore };
  root.OthelloExplain = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
