import { graphemeLength } from "@tetraboard/realtime-api";
import { boardDescription } from "#lib/board/topic.ts";
import type { BoardTopicKind } from "#lib/board/types.ts";

export type BoardIndexingRow = {
  kind: BoardTopicKind;
  live_posts: number;
  deleted_at: number | null;
  created_at: number;
  listed_at: number;
  first_body: string | null;
};

export function isBoardTopicIndexable(row: BoardIndexingRow, now: number): boolean {
  const cutoff = now - 24 * 60 * 60 * 1000;
  if (row.deleted_at !== null) return false;
  if (row.kind === "tournament") return row.live_posts >= 1 && row.listed_at <= cutoff;

  return (
    (row.kind === "free" || row.kind === "match") &&
    row.first_body !== null &&
    row.created_at <= cutoff &&
    (row.live_posts >= 2 || graphemeLength(row.first_body) >= 50)
  );
}

const segmenter = new Intl.Segmenter("ja", { granularity: "grapheme" });

export function boardTopicDescription(body: string | null): string {
  const text = body?.replace(/\s+/g, " ").trim();
  if (!text) return boardDescription;
  let count = 0;
  for (const { index } of segmenter.segment(text)) {
    if (count++ === 120) return text.slice(0, index) + "…";
  }
  return text;
}
