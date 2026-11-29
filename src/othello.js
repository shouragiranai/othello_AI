/* オセロの盤面ルール。盤は長さ64の配列: 0=空, 1=黒, -1=白。index = row*8 + col */
(function (root) {
  'use strict';
  const BLACK = 1, WHITE = -1, EMPTY = 0;
  const DR = [-1, -1, -1, 0, 0, 1, 1, 1];
  const DC = [-1, 0, 1, -1, 1, -1, 0, 1];

  // RAYS[sq] = 8方向それぞれのマス列
  const RAYS = [];
  const NEIGHBORS = [];
  for (let sq = 0; sq < 64; sq++) {
    const r = sq >> 3, c = sq & 7, rays = [], nb = [];
    for (let d = 0; d < 8; d++) {
      const ray = [];
      let rr = r + DR[d], cc = c + DC[d];
      if (rr >= 0 && rr < 8 && cc >= 0 && cc < 8) nb.push(rr * 8 + cc);
      while (rr >= 0 && rr < 8 && cc >= 0 && cc < 8) {
        ray.push(rr * 8 + cc);
        rr += DR[d]; cc += DC[d];
      }
      if (ray.length >= 2) rays.push(ray);
    }
    RAYS.push(rays);
    NEIGHBORS.push(nb);
  }

  function initialBoard() {
    const b = new Array(64).fill(EMPTY);
    b[27] = WHITE; b[28] = BLACK; b[35] = BLACK; b[36] = WHITE; // d4 e4 d5 e5
    return b;
  }

  /** sq に p が打ったとき返る石の一覧 */
  function getFlips(b, sq, p) {
    if (b[sq] !== EMPTY) return [];
    const out = [];
    const rays = RAYS[sq];
    for (let i = 0; i < rays.length; i++) {
      const ray = rays[i];
      let k = 0;
      while (k < ray.length && b[ray[k]] === -p) k++;
      if (k > 0 && k < ray.length && b[ray[k]] === p) {
        for (let j = 0; j < k; j++) out.push(ray[j]);
      }
    }
    return out;
  }

  function canPlay(b, sq, p) {
    if (b[sq] !== EMPTY) return false;
    const rays = RAYS[sq];
    for (let i = 0; i < rays.length; i++) {
      const ray = rays[i];
      let k = 0;
      while (k < ray.length && b[ray[k]] === -p) k++;
      if (k > 0 && k < ray.length && b[ray[k]] === p) return true;
    }
    return false;
  }

  function legalMoves(b, p) {
    const out = [];
    for (let sq = 0; sq < 64; sq++) if (b[sq] === EMPTY && canPlay(b, sq, p)) out.push(sq);
    return out;
  }

  function countMoves(b, p) {
    let n = 0;
    for (let sq = 0; sq < 64; sq++) if (b[sq] === EMPTY && canPlay(b, sq, p)) n++;
    return n;
  }

  /** 盤を直接書き換えて着手。返した石を返す（undo用） */
  function play(b, sq, p) {
    const flips = getFlips(b, sq, p);
    if (flips.length === 0) return null;
    b[sq] = p;
    for (let i = 0; i < flips.length; i++) b[flips[i]] = p;
    return flips;
  }

  function undo(b, sq, p, flips) {
    b[sq] = EMPTY;
    for (let i = 0; i < flips.length; i++) b[flips[i]] = -p;
  }

  function count(b) {
    let black = 0, white = 0, empty = 0;
    for (let i = 0; i < 64; i++) {
      if (b[i] === BLACK) black++; else if (b[i] === WHITE) white++; else empty++;
    }
    return { black, white, empty };
  }

  function sqName(sq) { return 'abcdefgh'[sq & 7] + ((sq >> 3) + 1); }
  function parseSq(s) {
    const m = /^([a-h])([1-8])$/i.exec(s.trim());
    if (!m) return -1;
    return (parseInt(m[2], 10) - 1) * 8 + 'abcdefgh'.indexOf(m[1].toLowerCase());
  }

  // 盤の特別なマス
  const CORNERS = [0, 7, 56, 63];
  const X_SQUARES = { 9: 0, 14: 7, 49: 56, 54: 63 };              // X → 対応する隅
  const C_SQUARES = { 1: 0, 8: 0, 6: 7, 15: 7, 48: 56, 57: 56, 55: 63, 62: 63 };
  function isEdge(sq) { const r = sq >> 3, c = sq & 7; return r === 0 || r === 7 || c === 0 || c === 7; }

  const api = {
    BLACK, WHITE, EMPTY, RAYS, NEIGHBORS, CORNERS, X_SQUARES, C_SQUARES,
    initialBoard, getFlips, canPlay, legalMoves, countMoves, play, undo, count,
    sqName, parseSq, isEdge,
  };
  root.Othello = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
