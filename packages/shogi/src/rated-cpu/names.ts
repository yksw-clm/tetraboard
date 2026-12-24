// 引退した段の ID も消さない（前の棋譜に名前を出すため。ADR 0171）。名前は旧版を引き継ぐ。
export const ratedCpuNames: Readonly<Record<string, string>> = {
  "shogi-rated-1-v1": "ヤリ",
  "shogi-rated-2-v1": "フミ",
  "shogi-rated-3-v1": "ケイ",
  "shogi-rated-4-v1": "ギン",
  "shogi-rated-5-v1": "リュウ",
};
