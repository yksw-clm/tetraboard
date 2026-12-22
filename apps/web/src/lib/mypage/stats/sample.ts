import { autoAvatar } from "#lib/profile/avatars.ts";
import type { DetailedStats, Opponent } from "../detailed-stats.ts";

export const sampleNow = Date.UTC(2026, 11, 16);
const start = Date.UTC(2025, 2, 1);
const ratings = [
  1500, 1512, 1507, 1567, 1551, 1598, 1643, 1622, 1675, 1694, 1656, 1692, 1731, 1750, 1728, 1772,
  1837, 1810, 1815, 1772, 1794, 1760, 1759,
];
const points = ratings.map((rating, index) => ({
  rating,
  at: start + (index * (sampleNow - start)) / (ratings.length - 1),
}));
const results = (win: number, draw: number, loss: number): DetailedStats["results"] => [
  { result: "win", count: win },
  { result: "draw", count: draw },
  { result: "loss", count: loss },
];
const opponents: Opponent[] = [
  ["A", 14, 1, 16],
  ["B", 15, 0, 9],
  ["C", 6, 0, 12],
  ["D", 8, 0, 3],
  ["E", 5, 0, 4],
].map(([suffix, win, draw, loss]) => ({
  name: `相手 ${suffix}`,
  avatar: { kind: "preset", id: autoAvatar(`stats-preview-${suffix}`) },
  games: Number(win) + Number(draw) + Number(loss),
  win: Number(win),
  draw: Number(draw),
  loss: Number(loss),
}));

export const sampleStats: DetailedStats = {
  gameId: "reversi",
  mode: "singles",
  period: "all",
  total: 186,
  results: results(99, 4, 83),
  bestStreak: 7,
  averageRank: null,
  turns: [
    { order: 1, results: results(55, 1, 38) },
    { order: 2, results: results(44, 3, 45) },
  ],
  endings: {
    kind: "two",
    win: [
      { kind: "stones", count: 71 },
      { kind: "resigned", count: 18 },
      { kind: "timeout", count: 7 },
      { kind: "unknown", count: 3 },
    ],
    loss: [
      { kind: "stones", count: 58 },
      { kind: "resigned", count: 16 },
      { kind: "timeout", count: 6 },
      { kind: "unknown", count: 3 },
    ],
  },
  opponents,
  rating: { placement: null, current: 1759, peak: points[16]!, points },
};
