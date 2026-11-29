#!/usr/bin/env python3
"""Edax の定石ブック(book.dat)を、ブラウザ用の小さな形式(book.bin)に変換する。

book.bin の中身（リトルエンディアン）:
  "OBK1" / 件数 n (uint32)
  ハッシュ上位32bit の差分 (LEB128 可変長) x n
  ハッシュ下位32bit (uint32) x n
  評価値 (int8, 手番側から見た石差) x n
並びはハッシュ昇順。ハッシュは「8通りの対称形のうち (手番の石, 相手の石) が最小のもの」から計算する
（src/book.js と同じ計算）。

使い方: python3 tools/convert_book.py book.dat engine/book.bin [最大石数]
"""
import struct
import sys

M = (1 << 64) - 1


def flip_v(x):  # 上下反転（行の入れ替え）
    return int.from_bytes(x.to_bytes(8, 'little'), 'big')


def mirror_h(x):  # 左右反転（各行のビットを逆順に）
    x = ((x >> 1) & 0x5555555555555555) | ((x & 0x5555555555555555) << 1)
    x = ((x >> 2) & 0x3333333333333333) | ((x & 0x3333333333333333) << 2)
    x = ((x >> 4) & 0x0F0F0F0F0F0F0F0F) | ((x & 0x0F0F0F0F0F0F0F0F) << 4)
    return x & M


def transpose(x):  # a1-h8 の対角線で反転
    t = (x ^ (x >> 7)) & 0x00AA00AA00AA00AA; x ^= t ^ (t << 7)
    t = (x ^ (x >> 14)) & 0x0000CCCC0000CCCC; x ^= t ^ (t << 14)
    t = (x ^ (x >> 28)) & 0x00000000F0F0F0F0; x ^= t ^ (t << 28)
    return x & M


def symmetries(x):
    out = []
    for t in (x, transpose(x)):
        v = flip_v(t)
        out += [t, v, mirror_h(t), mirror_h(v)]
    return out


def canonical(p, o):
    return min(zip(symmetries(p), symmetries(o)))


def mix(x):
    x = ((x ^ (x >> 30)) * 0xBF58476D1CE4E5B9) & M
    x = ((x ^ (x >> 27)) * 0x94D049BB133111EB) & M
    return x ^ (x >> 31)


def board_hash(p, o):
    cp, co = canonical(p, o)
    return mix(cp ^ mix(co ^ 0x9E3779B97F4A7C15))


def main():
    src, dst = sys.argv[1], sys.argv[2]
    max_discs = int(sys.argv[3]) if len(sys.argv) > 3 else 64
    data = open(src, 'rb').read()
    if data[:8] != b'XADEKOOB':
        sys.exit('Edax のブックではありません')
    n = struct.unpack_from('<I', data, 38)[0]
    off = 42
    table = {}
    for _ in range(n):
        p, o, _w, _d, _l, _nl, value, _lo, _up, nlink, _level = struct.unpack_from('<QQIIIIhhhBB', data, off)
        off += 40 + nlink * 2 + 2
        if bin(p | o).count('1') > max_discs:
            continue
        h = board_hash(p, o)
        if h not in table:
            table[h] = max(-64, min(64, value))
    keys = sorted(table)
    out = bytearray(b'OBK1') + struct.pack('<I', len(keys))
    prev = 0
    for h in keys:
        d = (h >> 32) - prev
        prev = h >> 32
        while True:
            b = d & 0x7F
            d >>= 7
            out.append(b | (0x80 if d else 0))
            if not d:
                break
    out += b''.join(struct.pack('<I', h & 0xFFFFFFFF) for h in keys)
    out += bytes((table[h] & 0xFF) for h in keys)
    open(dst, 'wb').write(out)
    print(f'{len(keys)} positions -> {dst} ({len(out) / 1e6:.1f} MB)')


if __name__ == '__main__':
    main()
