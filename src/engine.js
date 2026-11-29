/* 探索エンジンの切り替え。Edax(WebAssembly, Web Worker) を優先し、使えなければ内蔵AIに切り替える。
   analyze() はどちらでも OthelloExplain.explainAll に渡せる形 {moves:[{sq,score}], depth, exact, engine} を返す。 */
(function (root) {
  'use strict';
  const O = root.Othello, AI = root.OthelloAI, Book = root.OthelloBook;
  const SELECTIVITY = [73, 87, 95, 98, 99, 100];

  const Engine = {
    status: 'builtin',      // 'loading' | 'edax' | 'builtin'
    message: '内蔵AI',
    onStatus: null,
    _worker: null, _seq: 0, _pending: new Map(),
    book: 'none',           // 'loading' | 'ready' | 'none'
    onBook: null,

    /** 定石ブック(book.bin)を読み込む。book.bin.gz か、それを base64 で分割した book.bin.gz.b64.0.txt, .1.txt, … */
    async loadBook(base) {
      if (!Book) return;
      this.book = 'loading'; if (this.onBook) this.onBook();
      try {
        const url = (f) => new URL(base + f, document.baseURI).href;
        let gz = null;
        const r = await fetch(url('book.bin.gz')).catch(() => null);
        if (r && r.ok) gz = new Uint8Array(await r.arrayBuffer());
        else {
          const parts = [];
          for (let i = 0; i < 20; i++) {
            const rp = await fetch(url(`book.bin.gz.b64.${i}.txt`)).catch(() => null);
            if (!rp || !rp.ok) break;
            parts.push((await rp.text()).replace(/\s+/g, ''));
          }
          if (!parts.length) throw new Error('ブックがありません');
          const bin = atob(parts.join(''));
          gz = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) gz[i] = bin.charCodeAt(i);
        }
        let bytes = gz;
        if (gz[0] === 0x1f && gz[1] === 0x8b) {
          const ds = new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'));
          bytes = new Uint8Array(await new Response(ds).arrayBuffer());
        }
        Book.load(bytes);
        this.book = 'ready';
      } catch (e) {
        this.book = 'none';
      }
      if (this.onBook) this.onBook();
    },

    /** Edaxの読み込みを開始する。base: edax.js / edax.wasm / eval.dat.gz の置き場所 */
    start(base) {
      if (typeof Worker === 'undefined' || typeof WebAssembly === 'undefined') {
        this._set('builtin', '内蔵AI（このブラウザではEdaxを使えません）'); return;
      }
      let w;
      try {
        w = new Worker(new URL('src/edax-worker.js', document.baseURI));
      } catch (e) {
        this._set('builtin', '内蔵AI（Edaxを起動できません。ファイルを直接開いている場合はWebサーバ経由で開いてください）'); return;
      }
      this._worker = w;
      this._set('loading', 'Edaxを読み込み中…（初回は約9MB）');
      w.onmessage = (e) => {
        const m = e.data;
        if (m.type === 'ready') this._set('edax', 'Edax');
        else if (m.type === 'error') this._fail(m.message);
        else if (m.type === 'result') {
          const p = this._pending.get(m.id); if (!p) return;
          this._pending.delete(m.id);
          m.error ? p.reject(new Error(m.error)) : p.resolve(m);
        }
      };
      w.onerror = (e) => { e.preventDefault && e.preventDefault(); this._fail(e.message || 'Worker error'); };
      w.postMessage({ type: 'init', base: new URL(base, document.baseURI).href });
    },

    _fail(msg) {
      if (this._worker) { this._worker.terminate(); this._worker = null; }
      for (const p of this._pending.values()) p.reject(new Error(msg));
      this._pending.clear();
      this._set('builtin', '内蔵AI（Edaxを読み込めませんでした: ' + msg + '）');
    },
    _set(status, message) { this.status = status; this.message = message; if (this.onStatus) this.onStatus(status, message); },

    /** 読み込み中なら終わるまで待つ */
    whenSettled() {
      if (this.status !== 'loading') return Promise.resolve();
      return new Promise((res) => {
        const prev = this.onStatus;
        this.onStatus = (s, m) => { if (prev) prev(s, m); if (s !== 'loading') { this.onStatus = prev; res(); } };
      });
    },

    /**
     * 全合法手を評価する。
     * opts.edaxLevel: Edaxのレベル, opts.builtin: 内蔵AI用のオプション, opts.forceBuiltin: 内蔵AIを使う
     */
    async analyze(board, p, opts) {
      opts = opts || {};
      const a = await this._analyzeSearch(board, p, opts);
      if (a.pass || opts.forceBuiltin || opts.noBook || this.book !== 'ready') return a;
      // 定石ブックにある手は、ブックの評価値（深い読み）で置き換える
      const bm = Book.moveScores(board, p);
      if (!bm.size) return a;
      for (const m of a.moves) if (bm.has(m.sq)) { m.score = bm.get(m.sq); m.book = true; }
      a.moves.sort((x, y) => y.score - x.score || (y.book ? 1 : 0) - (x.book ? 1 : 0));
      a.bookCount = bm.size;
      a.engine = bm.size === a.moves.length ? '定石ブック' : '定石ブック＋' + a.engine;
      return a;
    },

    async _analyzeSearch(board, p, opts) {
      await this.whenSettled();
      if (this.status === 'edax' && !opts.forceBuiltin) {
        try {
          const id = ++this._seq;
          const m = await new Promise((resolve, reject) => {
            this._pending.set(id, { resolve, reject });
            this._worker.postMessage({ type: 'analyze', id, board, player: p, level: opts.edaxLevel || 12 });
          });
          if (!m.moves.length) return { moves: [], depth: 0, exact: false, pass: true, engine: 'Edax' };
          const empties = O.count(board).empty;
          const exact = m.moves.every((x) => x.depth >= empties - 1 && x.selectivity >= 5);
          m.moves.sort((a, b) => b.score - a.score);
          const d = Math.max(...m.moves.map((x) => x.depth));
          const sel = Math.min(...m.moves.map((x) => x.selectivity));
          return {
            moves: m.moves.map((x) => ({ sq: x.sq, score: x.score })),
            depth: exact ? empties : d, exact, engine: 'Edax', selectivity: SELECTIVITY[sel], ms: m.ms,
          };
        } catch (e) {
          if (this.status !== 'builtin') throw e;
        }
      }
      const a = AI.analyze(board, p, opts.builtin);
      a.engine = '内蔵AI';
      return a;
    },
  };

  root.OthelloEngine = Engine;
})(typeof globalThis !== 'undefined' ? globalThis : this);
