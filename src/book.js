/* 定石ブック（tools/convert_book.py で作った book.bin）の読み込みと検索。
   各合法手について「打った後の局面」をブックで引き、評価値（石差）を返す。 */
(function (root) {
  'use strict';
  const O = root.Othello || (typeof require !== 'undefined' ? require('./othello.js') : null);
  const M = (1n << 64n) - 1n;

  function flipV(x) {
    let r = 0n;
    for (let i = 0n; i < 8n; i++) r |= ((x >> (8n * i)) & 0xFFn) << (8n * (7n - i));
    return r;
  }
  function mirrorH(x) {
    x = ((x >> 1n) & 0x5555555555555555n) | ((x & 0x5555555555555555n) << 1n);
    x = ((x >> 2n) & 0x3333333333333333n) | ((x & 0x3333333333333333n) << 2n);
    x = ((x >> 4n) & 0x0F0F0F0F0F0F0F0Fn) | ((x & 0x0F0F0F0F0F0F0F0Fn) << 4n);
    return x & M;
  }
  function transpose(x) {
    let t = (x ^ (x >> 7n)) & 0x00AA00AA00AA00AAn; x ^= t ^ (t << 7n);
    t = (x ^ (x >> 14n)) & 0x0000CCCC0000CCCCn; x ^= t ^ (t << 14n);
    t = (x ^ (x >> 28n)) & 0x00000000F0F0F0F0n; x ^= t ^ (t << 28n);
    return x & M;
  }
  function symmetries(x) {
    const out = [];
    for (const t of [x, transpose(x)]) { const v = flipV(t); out.push(t, v, mirrorH(t), mirrorH(v)); }
    return out;
  }
  function mix(x) {
    x = ((x ^ (x >> 30n)) * 0xBF58476D1CE4E5B9n) & M;
    x = ((x ^ (x >> 27n)) * 0x94D049BB133111EBn) & M;
    return x ^ (x >> 31n);
  }
  /** 盤（1黒,-1白,0空）と手番から、ブックのハッシュ（対称形を同一視）を作る */
  function boardHash(board, p) {
    let P = 0n, Q = 0n;
    for (let i = 0; i < 64; i++) {
      if (board[i] === p) P |= 1n << BigInt(i); else if (board[i] === -p) Q |= 1n << BigInt(i);
    }
    const sp = symmetries(P), sq = symmetries(Q);
    let bp = sp[0], bq = sq[0];
    for (let k = 1; k < 8; k++) if (sp[k] < bp || (sp[k] === bp && sq[k] < bq)) { bp = sp[k]; bq = sq[k]; }
    return mix(bp ^ mix(bq ^ 0x9E3779B97F4A7C15n));
  }

  const Book = {
    n: 0, hi: null, lo: null, score: null,

    /** book.bin の中身(Uint8Array)を読み込む */
    load(bytes) {
      const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      if (String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) !== 'OBK1') throw new Error('ブックの形式が違います');
      const n = dv.getUint32(4, true);
      const hi = new Uint32Array(n), lo = new Uint32Array(n);
      let off = 8, prev = 0;
      for (let i = 0; i < n; i++) {
        let d = 0, shift = 0, b;
        do { b = bytes[off++]; d += (b & 0x7F) * 2 ** shift; shift += 7; } while (b & 0x80);
        prev += d; hi[i] = prev;
      }
      for (let i = 0; i < n; i++, off += 4) lo[i] = dv.getUint32(off, true);
      this.score = new Int8Array(bytes.buffer.slice(bytes.byteOffset + off, bytes.byteOffset + off + n));
      this.n = n; this.hi = hi; this.lo = lo;
    },

    /** 局面（手番 p）の評価値。ブックに無ければ null */
    probe(board, p) {
      if (!this.n) return null;
      const h = boardHash(board, p);
      const H = Number(h >> 32n), L = Number(h & 0xFFFFFFFFn);
      let a = 0, b = this.n - 1;
      while (a <= b) {
        const m = (a + b) >> 1, mh = this.hi[m], ml = this.lo[m];
        if (mh < H || (mh === H && ml < L)) a = m + 1;
        else if (mh > H || ml > L) b = m - 1;
        else return this.score[m];
      }
      return null;
    },

    /** 各合法手の評価値（手番 p から見た石差）。ブックにある手だけ返す */
    moveScores(board, p) {
      const out = new Map();
      if (!this.n) return out;
      for (const sq of O.legalMoves(board, p)) {
        const b = board.slice(); O.play(b, sq, p);
        let v = null;
        if (O.legalMoves(b, -p).length) { const s = this.probe(b, -p); if (s !== null) v = -s; }
        else if (O.legalMoves(b, p).length) { v = this.probe(b, p); } // 相手がパス
        if (v !== null) out.set(sq, v);
      }
      return out;
    },
  };

  const api = { Book, boardHash };
  root.OthelloBook = Book;
  root.OthelloBookHash = boardHash;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
