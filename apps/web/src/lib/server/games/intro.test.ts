import { expect, test } from "vitest";
import { ratedQueueSettings } from "@tetraboard/rating/public";
import { WEEKLY_TOURNAMENTS } from "@tetraboard/tournament";
import { cpuOptions } from "#lib/games/shared/presentation.ts";
import { clockText } from "#lib/games/shared/time-control.ts";
import { rulesContent } from "#lib/how-to-play/content.ts";
import { rulesPath } from "#lib/how-to-play/paths.ts";
import { lobbyGames } from "#lib/lobby/catalog.ts";
import { ratingSystem } from "#lib/rating/open-games.ts";
import { gameIntro } from "./intro.ts";

test.each(lobbyGames)("$name の紹介、質問とルールへのリンク", (game) => {
  const levels = cpuOptions(game.practice.levels);
  const labels = levels.map(({ label }) => `「${label}」`).join("");
  const sectionIds = rulesContent[game.id].sections.map(({ id }) => id);

  for (const tournaments of [true, false]) {
    const { name, lead, questions } = gameIntro(game.id, { tournaments });
    expect(name).toBe(game.name);
    expect(lead.trim()).not.toBe("");
    expect(questions.length).toBeGreaterThanOrEqual(3);
    expect(questions.length).toBeLessThanOrEqual(5);
    expect(questions.slice(0, 3).map(({ question }) => question)).toEqual([
      "登録しなくても遊べますか？",
      "CPU の強さは選べますか？",
      `友達と ${game.seats} 人で遊ぶには？`,
    ]);
    expect(questions[1]?.answer[0]).toContain(`${labels}の ${levels.length} 段階`);
    expect(String(questions[0]?.answer[0]).includes("ログインが要ります")).toBe(
      ratingSystem(game.id) !== null,
    );
    const links = questions
      .flatMap(({ answer }) => answer)
      .filter((part) => typeof part !== "string");
    const tournamentOpen =
      tournaments && WEEKLY_TOURNAMENTS.some(({ gameId }) => gameId === game.id);
    expect(links.filter(({ href }) => href === "/tournaments")).toHaveLength(
      Number(tournamentOpen),
    );
    const rulesLinks = links.filter(({ href }) => href !== "/tournaments");
    const validRulesLinks = sectionIds.map((id) => ({
      text: "ルールと遊び方",
      href: `${rulesPath(game.id)}#${id}`,
    }));
    expect(validRulesLinks).toEqual(expect.arrayContaining(rulesLinks));
  }
});

test("四人将棋の時計と大会は設定から作り、大会を閉じると大会の文とリンクを消す", () => {
  const open = gameIntro("four-shogi", { tournaments: true });
  const closed = gameIntro("four-shogi", { tournaments: false });
  const { settings, fillAfterMs } = ratedQueueSettings["four-shogi"];
  const clock = clockText(settings.timeControl);
  expect(clock).toBe("一手 30秒");
  const schedule = WEEKLY_TOURNAMENTS.find(({ gameId }) => gameId === "four-shogi")!;
  const hours = [schedule.startHour, schedule.endHour]
    .map((hour) => `${String((hour + 9) % 24).padStart(2, "0")}:00`)
    .join("〜");
  expect(schedule.day).toBe(0);
  expect(hours).toBe("20:00〜22:00");
  expect(open.questions.at(-1)).toEqual({
    question: "レート戦や大会はありますか？",
    answer: [
      expect.stringContaining(`大会は毎週土曜の ${hours}`),
      { text: "大会の一覧", href: "/tournaments" },
    ],
  });
  expect(closed.questions.at(-1)).toEqual({
    question: "レート戦はありますか？",
    answer: [
      `レート戦は、ログインした人どうしがシングルス・${clock}で対局します。${fillAfterMs / 1000} 秒たっても 4 人そろわないときは、CPU が入ります。`,
    ],
  });
  expect(open.questions[3]?.answer[0]).toMatch(/レート戦と大会ではいつも入ります。$/);
  expect(closed.questions[3]?.answer[0]).toMatch(/レート戦ではいつも入ります。$/);
  expect(JSON.stringify(closed)).not.toMatch(/大会|\/tournaments/);
});

test("四人リバーシはレート戦の質問を出し、大会を開いたときだけ大会の文を足す", () => {
  const open = gameIntro("four-reversi", { tournaments: true });
  const closed = gameIntro("four-reversi", { tournaments: false });
  const { settings, fillAfterMs } = ratedQueueSettings["four-reversi"];
  const rated = `レート戦は、ログインした人どうしがシングルス・${clockText(settings.timeControl)}で対局します。${fillAfterMs / 1000} 秒たっても 4 人そろわないときは、CPU が入ります。`;
  expect(open.questions.at(-1)).toEqual({
    question: "レート戦や大会はありますか？",
    answer: [
      expect.stringMatching(new RegExp(`^${rated}大会は毎週日曜の 20:00〜22:00 で`)),
      { text: "大会の一覧", href: "/tournaments" },
    ],
  });
  expect(closed.questions).toHaveLength(5);
  expect(closed.questions.at(-1)).toEqual({ question: "レート戦はありますか？", answer: [rated] });
  expect(JSON.stringify(closed)).not.toMatch(/大会|\/tournaments/);
});

test("将棋はレート戦の質問を出し、5 問に収めるためにゲームの問いを後ろから減らす", () => {
  const { settings, fillAfterMs } = ratedQueueSettings.shogi;
  const rated = `レート戦は、ログインした人どうしが${clockText(settings.timeControl)}で対局します。${fillAfterMs / 1000} 秒たっても相手が見つからないときは、CPU が入ります。`;
  const { questions } = gameIntro("shogi", { tournaments: true });
  expect(questions.map(({ question }) => question)).toEqual([
    "登録しなくても遊べますか？",
    "CPU の強さは選べますか？",
    "友達と 2 人で遊ぶには？",
    "持ち時間は選べますか？",
    "レート戦はありますか？",
  ]);
  expect(questions.at(-1)?.answer).toEqual([rated]);
});
