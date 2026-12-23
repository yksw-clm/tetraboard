import type { BoardPost } from "./types";

export type BoardPostRow = { seq: number; post: BoardPost | null };

/** 読み込んだ範囲の欠番と、この画面で削除した番号を表示する。 */
export function boardPostRows(
  posts: readonly BoardPost[],
  after: number,
  removed: ReadonlySet<number> = new Set(),
): BoardPostRow[] {
  const rows: BoardPostRow[] = [];
  const last = posts.at(-1)?.seq ?? after;
  let seq = after + 1;
  for (const post of posts) {
    while (seq < post.seq) rows.push({ seq: seq++, post: null });
    rows.push({ seq: post.seq, post: removed.has(post.seq) ? null : post });
    seq = post.seq + 1;
  }
  for (const number of [...removed].toSorted((a, b) => a - b)) {
    if (number > last) rows.push({ seq: number, post: null });
  }
  return rows;
}
