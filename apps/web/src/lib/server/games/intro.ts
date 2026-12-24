import { ratedQueueSettings } from "@tetraboard/rating/public";
import { WEEKLY_TOURNAMENTS } from "@tetraboard/tournament";
import { cpuOptions } from "#lib/games/shared/presentation.ts";
import { clockText, timeOptionLabel } from "#lib/games/shared/time-control.ts";
import { rulesPath } from "#lib/how-to-play/paths.ts";
import { lobbyGame, type LobbyGame } from "#lib/lobby/catalog.ts";
import { practiceTimeControl } from "#lib/practice/options.ts";
import { ratingSystem } from "#lib/rating/open-games.ts";

export type IntroSegment = string | { text: string; href: string };
export type IntroQuestion = { question: string; answer: readonly IntroSegment[] };
export type GameIntro = { name: string; lead: string; questions: readonly IntroQuestion[] };

const leads: Record<LobbyGame["id"], string> = {
  "four-shogi":
    "四人将棋は、9×9 の盤を 4 人で囲んで指す将棋です。ひとりで CPU と練習することも、友達とルームで対局することもできます。シングルスでは最後まで残った人が 1 位、ダブルスでは向かい合う 2 人が組みます。",
  "four-reversi":
    "四人リバーシは、8×8 の盤で 4 人が打つリバーシです。ひとりで CPU と練習することも、友達とルームで対局することもできます。シングルスは石の数で順位を決め、ダブルスは 2 人ずつ組んで合計を競います。",
  gomoku:
    "五目並べは、15×15 の盤に黒と白が交互に石を置き、5 つ並べたほうが勝つゲームです。ひとりで CPU と練習することも、友達と 2 人で対局することもできます。黒にだけ禁手があります。",
  shogi:
    "先手と後手が 9×9 の盤で指す、ふつうの将棋です。ひとりで CPU と練習することも、URL を送って友達と対局することもできます。",
  reversi:
    "黒と白が 8×8 の盤に交互に石を打ち、挟んだ石を返していくゲームです。ひとりで CPU と練習することも、URL を送って友達と対局することもできます。",
  "four-gomoku":
    "四人五目並べは、15×15 の盤に 4 人が 4 色の石を置き、5 つ以上つなげるゲームです。ひとりで CPU と練習することも、友達とルームで対局することもできます。ダブルスでは 2 人で 2 色をつなげます。",
};

function rulesLink(gameId: LobbyGame["id"], section: string) {
  return { text: "ルールと遊び方", href: `${rulesPath(gameId)}#${section}` };
}

const mobileQuestion: IntroQuestion = {
  question: "スマホでも遊べますか？",
  answer: ["はい。スマホ・タブレット・PC のブラウザで遊べます。アプリを入れる必要はありません。"],
};

type Tournament = (typeof WEEKLY_TOURNAMENTS)[number];
const weekdays = ["土曜", "日曜", "月曜", "火曜", "水曜", "木曜", "金曜"] as const;

function tournamentSlot({ day, startHour, endHour }: Tournament) {
  const start = startHour + 9;
  const weekday = weekdays[(day + Math.floor(start / 24)) % weekdays.length];
  const startTime = String(start % 24).padStart(2, "0");
  const endTime = String((endHour + 9) % 24).padStart(2, "0");
  return { weekday, time: `${startTime}:00〜${endTime}:00` };
}

function tournamentTime(tournament: Tournament) {
  const { weekday, time } = tournamentSlot(tournament);
  return `${weekday}の ${time}`;
}

/** ゲームのページの大会の札に出す「毎週土曜 20:00〜22:00」。毎週の大会がないゲームは null（ADR 0209）。 */
export function weeklyTournamentLabel(gameId: string): string | null {
  const tournament = WEEKLY_TOURNAMENTS.find((entry) => entry.gameId === gameId);
  if (!tournament) return null;
  const { weekday, time } = tournamentSlot(tournament);
  return `毎週${weekday} ${time}`;
}

function competitionQuestion(
  game: LobbyGame,
  rated: boolean,
  tournament?: Tournament,
): IntroQuestion | undefined {
  const tournamentLink = { text: "大会の一覧", href: "/tournaments" };
  if (rated) {
    const { settings, fillAfterMs } = ratedQueueSettings[game.id];
    const mode = "mode" in settings && settings.mode === "singles" ? "シングルス・" : "";
    const opponents = game.seats === 2 ? "相手が見つからない" : ` ${game.seats} 人そろわない`;
    const answer = `レート戦は、ログインした人どうしが${mode}${clockText(settings.timeControl)}で対局します。${fillAfterMs / 1000} 秒たっても${opponents}ときは、CPU が入ります。`;
    return tournament
      ? {
          question: "レート戦や大会はありますか？",
          answer: [
            `${answer}大会は毎週${tournamentTime(tournament)} で、申し込みは要らず、ゲストも参加できます。`,
            tournamentLink,
          ],
        }
      : { question: "レート戦はありますか？", answer: [answer] };
  }
  if (tournament) {
    return {
      question: "大会はありますか？",
      answer: [
        `毎週${tournamentTime(tournament)} に開きます。申し込みは要らず、ゲストも参加できます。人数が足りないときは CPU が入り、大会の対局ではレートは動きません。`,
        tournamentLink,
      ],
    };
  }
}

function gameQuestions(
  gameId: LobbyGame["id"],
  rated: boolean,
  tournament?: Tournament,
): IntroQuestion[] {
  switch (gameId) {
    case "four-shogi": {
      const always = [rated && "レート戦", tournament && "大会"].filter(Boolean).join("と");
      const setting = always
        ? `ルームを作るときに入れるかを選べ、${always}ではいつも入ります。`
        : "ルームを作るときに入れるかを選べます。";
      return [
        {
          question: "三人攻撃禁止とは？",
          answer: [
            `2 人が同じ相手を攻撃している間、残る 1 人はその相手を新しく攻撃できない決まりです。${setting}`,
            rulesLink(gameId, "attack"),
          ],
        },
      ];
    }
    case "four-reversi":
      return [
        {
          question: "相手の石を全部返してもいいですか？",
          answer: [
            "いいえ。対局を続けている人の石を 0 枚にする手は打てません。ダブルスの味方にも同じです。",
            rulesLink(gameId, "elimination"),
          ],
        },
      ];
    case "gomoku":
      return [
        {
          question: "禁手はありますか？",
          answer: [
            "はい。ルームでも練習でも、黒の三三・四四・長連はいつも禁手です。白には禁手がありません。",
            rulesLink(gameId, "forbidden"),
          ],
        },
        mobileQuestion,
      ];
    case "shogi":
      return [
        {
          question: "持ち時間は選べますか？",
          answer: [
            `ルームを作るときに、持ち時間と秒読みを選べます。練習は持ち時間 ${timeOptionLabel("main", practiceTimeControl.mainMs)}・秒読み ${timeOptionLabel("byoyomi", practiceTimeControl.byoyomiMs)}です。`,
          ],
        },
        {
          question: "対局をあとで見返せますか？",
          answer: [
            "ルームで指した対局は棋譜が残り、1 手ずつ振り返れます。このページの「最近の対局」からも開けます。練習の対局は残りません。",
          ],
        },
      ];
    case "reversi":
      return [
        {
          question: "打てる場所がないときは？",
          answer: [
            "自動でパスになり、相手の番になります。打てる場所があるときに、自分からパスはできません。",
            rulesLink(gameId, "pass"),
          ],
        },
        mobileQuestion,
      ];
    case "four-gomoku":
      return [
        {
          question: "ダブルスはどう組みますか？",
          answer: [
            "黒と赤、白と青が組みます。味方の 2 色が混ざっていても、5 つ以上つながればチームの勝ちです。",
            rulesLink(gameId, "pairs"),
          ],
        },
      ];
  }
}

const MAX_QUESTIONS = 5;

export function gameIntro(gameId: LobbyGame["id"], options: { tournaments: boolean }): GameIntro {
  const game = lobbyGame(gameId)!;
  const rated = ratingSystem(game.id) !== null;
  const tournament = options.tournaments
    ? WEEKLY_TOURNAMENTS.find((entry) => entry.gameId === game.id)
    : undefined;
  const levels = cpuOptions(game.practice.levels);
  const labels = levels.map(({ label }) => `「${label}」`).join("");
  const opponents = game.seats === 2 ? "相手" : `ほかの ${game.seats - 1} 席`;
  const login = rated ? "レート戦だけは、ログインが要ります。" : "";
  const emptySeats = game.seats === 4 ? "人数が足りない席には CPU を入れて始められます。" : "";
  const questions: IntroQuestion[] = [
    {
      question: "登録しなくても遊べますか？",
      answer: [
        `はい。「CPU と練習」はこのブラウザの中で指すので、登録もログインも要りません。ルームを作ったり入ったりすると、ゲストとして遊べます。${login}`,
      ],
    },
    {
      question: "CPU の強さは選べますか？",
      answer: [
        `${labels}の ${levels.length} 段階から選べます。練習では${opponents}が CPU になり、ルームでも空いた席に CPU を入れられます。`,
      ],
    },
    {
      question: `友達と ${game.seats} 人で遊ぶには？`,
      answer: [
        `「ルームを作る」でルームを作り、画面の上の「共有」から URL を送ります。友達は URL を開くだけで入れます。${emptySeats}`,
      ],
    },
  ];
  const competition = competitionQuestion(game, rated, tournament);
  // 1 ゲーム 5 問まで（ADR 0203 の決定 1）。レート戦や大会の問いが入るときは、ゲームの問いを後ろから減らす。
  const room = MAX_QUESTIONS - questions.length - (competition ? 1 : 0);
  questions.push(...gameQuestions(gameId, rated, tournament).slice(0, room));
  if (competition) questions.push(competition);
  return { name: game.name, lead: leads[gameId], questions };
}
