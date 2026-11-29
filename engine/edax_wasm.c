/*
 * Edax (GPL-3.0, https://github.com/abulmo/edax-reversi) を WebAssembly から使うための薄いラッパ。
 * edax の src/all.c をそのまま取り込み、全合法手の評価値を返す関数だけを公開する。
 */
#define main edax_original_main
#include "all.c"
#undef main

#include <emscripten/emscripten.h>

static Search ew_search;
static bool ew_ready = false;

static void ew_silent_observer(Result *result) { (void) result; }

/** eval.dat を読み込み、探索を初期化する。hash_bits: ハッシュ表サイズ(2^n) */
EMSCRIPTEN_KEEPALIVE int ew_init(const char *eval_path, int hash_bits)
{
	if (ew_ready) return 1;
	options.n_task = 1;
	options.verbosity = 0;
	options.noise = 60;
	options.hash_table_size = hash_bits;
	options.book_allowed = false;
	options_bound();
	edge_stability_init();
	statistics_init();
	eval_open(eval_path);
	search_init(&ew_search);
	search_set_observer(&ew_search, ew_silent_observer);
	ew_search.options.verbosity = 0;
	ew_ready = true;
	return 1;
}

/**
 * 全合法手を評価する。
 * board: 64文字 (X=黒, O=白, -=空, a1,b1,...,h1,a2,...の順) + 手番文字(X/O)
 * out: [move, score, depth, selectivity] x 手数   戻り値: 手数（打てなければ0）
 * score は手番側から見た石差。
 */
EMSCRIPTEN_KEEPALIVE int ew_analyze(const char *board_str, int level, int *out)
{
	Board board;
	int player = board_set(&board, board_str);
	Search *search = &ew_search;
	int n, k = 0;

	search_set_board(search, &board, player);
	search_set_level(search, level, search->n_empties);
	search_set_move_time(search, TIME_MAX);
	n = search->movelist.n_moves;
	while (k < n) {
		search->options.multipv_depth = (k < n - 1) ? 60 : MULTIPV_DEPTH;
		search_run(search);
		search->options.multipv_depth = MULTIPV_DEPTH;
		out[4 * k + 0] = search->result->move;
		out[4 * k + 1] = search->result->score;
		out[4 * k + 2] = search->result->depth;
		out[4 * k + 3] = search->result->selectivity;
		++k;
		if (search_get_state(search) != STOP_END) break;
		movelist_exclude(&search->movelist, search->result->move);
	}
	return k;
}

/** 新しい対局の前などにハッシュを掃除する */
EMSCRIPTEN_KEEPALIVE void ew_clear(void) { search_cleanup(&ew_search); }
