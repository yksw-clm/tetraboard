import { cpuOptions } from "#lib/games/shared/presentation.ts";
import { lobbyGames } from "#lib/lobby/catalog.ts";
import type { RulesGameId } from "./pages.ts";
import {
  type Diagram,
  checkPieces,
  checkTo,
  eastKing,
  eliminatedPieces,
  emptyGomoku,
  gomokuFive,
  fourGomokuSix,
  fourGomokuTeamFive,
  fourReversiAfter,
  fourReversiOpeningMove,
  fourReversiInitial,
  fourReversiMarks,
  fourReversiMove,
  fourReversiBlocked,
  fourShogiInitial,
  fourShogiMoves,
  gomokuForbidden,
  promotionMarks,
  promotionPieces,
  reversiAfter,
  reversiInitial,
  reversiMarks,
  reversiMove,
  shogiInitial,
  shogiMoves,
} from "./diagrams.ts";

type Section = {
  id: string;
  title: string;
  paragraphs: readonly string[];
  diagrams?: readonly Diagram[];
  rankings?: readonly (readonly [string, string])[];
};

const time =
  "持ち時間と秒読みは、ルームを作るときに選びます。持ち時間を使い切ると、1 手ごとに秒読みの時間だけ使えます。余った秒読みは次の手に持ち越せません。";
/** CPU の段の名前と数は、練習のシートと同じ値から作る（段を足したときにページが古くならないように）。 */
function cpu(gameId: RulesGameId) {
  const levels = lobbyGames.find(({ id }) => id === gameId)!.practice.levels;
  const names = cpuOptions(levels).map(({ label }) => label);
  return `CPU 練習では、${names.join("・")}の ${names.length} 段階から選べます。`;
}
function timeSection(gameId: RulesGameId) {
  return { id: "time", title: "時間", paragraphs: [time, cpu(gameId)] };
}

export const rulesContent: Record<RulesGameId, { lead: string; sections: Section[] }> = {
  "four-shogi": {
    lead: "9×9 の盤を 4 人で囲む将棋です。王手を受けた人が先に指すので、途中で手番の順番が変わります。",
    sections: [
      {
        id: "board",
        title: "盤と駒",
        paragraphs: [
          "4 人は南・西・北・東に分かれ、陣営は対局ごとに抽選で決まります。図は南を手前にした初期配置です。",
          "1 人の駒は王・飛車・金 2 枚・銀 2 枚・歩 3 枚の計 9 枚です。駒の頭が向いている方が、その駒の前です。",
        ],
        diagrams: [
          { type: "shogi", pieces: fourShogiInitial, compass: true, caption: "南から見た初期配置" },
        ],
      },
      {
        id: "moves",
        title: "駒の動き",
        paragraphs: [
          "自分の手番に盤の駒を 1 枚動かすか、持ち駒を 1 枚打ちます。図の上が駒の前で、点は移動先の例です。",
          "飛車と龍は、途中の駒を飛び越せません。自分の駒のあるマスには移動できません。",
        ],
        diagrams: fourShogiMoves,
      },
      {
        id: "promotion",
        title: "成りと持ち駒",
        paragraphs: [
          "飛車・銀・歩は、移動元か移動先が対面側の 3 段にあれば成れます。成銀とと金は金と同じ動きになり、歩は最終段へ進むときに必ず成ります。",
          "取った駒は元の駒に戻り、持ち駒として空きマスに打てます。二歩・打ち歩詰めは禁止で、歩を最終段や裏王のすぐ手前に打つこともできません。",
        ],
        diagrams: [
          {
            type: "shogi",
            pieces: promotionPieces,
            marks: promotionMarks,
            lastMove: { x: 4, y: 2 },
            compass: true,
            caption: "点で示した北側の 3 段が、南の成れる区域",
          },
        ],
      },
      {
        id: "check",
        title: "手番と王手",
        paragraphs: [
          "通常は南 → 西 → 北 → 東の順に指します。王手中の人が複数いれば、着手した人から通常の順で最も近い人が先に指します。",
          "図では南の飛車が東の王に王手をかけ、東が先に指します。東が王手を解き、ほかに王手中の人がいなければ南の手番になり、西と北の手番は飛ばされます。",
        ],
        diagrams: [
          {
            type: "shogi",
            pieces: fourShogiInitial,
            compass: true,
            order: true,
            caption: "通常の手番は 1 南 → 2 西 → 3 北 → 4 東",
          },
          {
            type: "shogi",
            pieces: checkPieces,
            check: eastKing,
            lastMove: checkTo,
            compass: true,
            caption: "南の飛車が東の王に王手。次は東の手番",
          },
        ],
      },
      {
        id: "elimination",
        title: "脱落と勝ち負け",
        paragraphs: [
          "王手を解く手がなければ詰みで脱落し、自分の手番に合法手がないときも脱落します。投了・退室・時間切れ・切断でも脱落します。",
          "脱落した王は裏王として盤に残り、動かせず、取ることもできません。脱落した人のほかの駒も利きを失い、残った人が取れます。",
        ],
        diagrams: [
          {
            type: "shogi",
            pieces: eliminatedPieces,
            compass: true,
            caption: "東が脱落した盤。東の王は文字のない裏王として残り、ほかの東の駒は薄く表示する",
          },
        ],
      },
      {
        id: "attack",
        title: "三人攻撃禁止",
        paragraphs: [
          "ルームを作るときに入れるかを選べます（最初は入れる設定です）。レート戦と大会ではいつも入れます。4 人とも残っているシングルスで、2 人が同じ相手を攻撃中なら、残る 1 人はその相手への新しい攻撃ができません。",
          "攻撃には王手、一定の駒取りや取りの狙い、王の周りを塞ぐ手が含まれますが、王手への応手、自駒を取られたマスでの取り返し、その手で相手を詰ませる場合、その相手を攻撃しない合法手がない場合は例外です。",
          "攻撃した人以外の 3 人がそれぞれ 1 手を指すと、その攻撃状態は解け、誰かが脱落すると三人攻撃禁止は働きません。",
        ],
      },
      {
        id: "modes",
        title: "シングルスとダブルス",
        paragraphs: [
          "シングルスでは最後まで残った人が 1 位です。同じ手で複数の人が同時に詰めば同順位です。",
          "ダブルスは南と北、西と東が組み、味方の駒は取れません。片方のチームで 1 人でも脱落するとそのチームの負けで、同じ局面で両チームに詰みがあれば引分です。",
        ],
      },
      {
        id: "time",
        title: "時間と引分",
        paragraphs: [
          time + cpu("four-shogi"),
          "同じ局面が 4 回現れると引分です。自分の手番に下の帯の「引分を提案」で提案でき、残っている全員が提案すると引分になります。提案は取り消すまで残ります。CPU が残っている間とレート戦では、提案のボタンは出ません。",
        ],
      },
    ],
  },
  shogi: {
    lead: "先手と後手が 9×9 の盤で交互に指し、相手の王を詰ませるゲームです。",
    sections: [
      {
        id: "board",
        title: "盤と駒",
        paragraphs: [
          "先手と後手は対局ごとに抽選で決まります。図は先手を手前にした初期配置で、両者とも 20 枚の駒を持ちます。",
          "先手から交互に、盤上の自分の駒を 1 枚動かすか、持ち駒を 1 枚打ちます。パスはできません。",
        ],
        diagrams: [{ type: "shogi", pieces: shogiInitial, caption: "先手から見た平手の初期配置" }],
      },
      {
        id: "moves",
        title: "駒の動き",
        paragraphs: [
          "図の上が駒の前で、点は移動先の例です。桂だけは途中の駒を飛び越せます。",
          "自分の駒があるマスには進めません。相手の王以外の駒があるマスに進むと、その駒を取れます。",
        ],
        diagrams: shogiMoves,
      },
      {
        id: "promotion",
        title: "成りと持ち駒",
        paragraphs: [
          "向こう側の 3 段が敵陣で、飛車・角・銀・桂・香・歩は移動元か移動先が敵陣なら成れます。飛車は龍、角は馬になり、ほかの成駒は金と同じ動きになります。",
          "歩と香は最終段、桂は最後の 2 段に進むときに必ず成ります。取った駒は成る前の駒に戻り、自分の向きで空きマスに打てます。",
        ],
      },
      {
        id: "illegal",
        title: "指せない手",
        paragraphs: [
          "自分の不成の歩がある筋に歩を打つ二歩と、歩を打って相手を詰ませる打ち歩詰めは禁止です。行き所のないマスに歩・香・桂を打つこともできません。",
          "王手を放っておく手や、指したあとに自分の王が王手になる手も指せません。指せない手を選んでも手は確定しません。",
        ],
      },
      {
        id: "result",
        title: "勝ち負けと引分",
        paragraphs: [
          "詰みや合法手なしのほか、投了・退室・時間切れ・切断で負けになります。同じ局面が 4 回現れる千日手は引分です。",
          "千日手の間の着手が一方だけすべて王手なら、その側の負けです。両者の着手がすべて王手だったときは引分になり、500 手に達したときも手番の側が王手を受けていなければ引分です。",
        ],
      },
      {
        id: "impasse",
        title: "持将棋と入玉宣言",
        paragraphs: [
          "少なくとも一方の王が敵陣に入り両者に王手がなければ、持将棋を提案できます。双方が提案すると盤上の自駒と持ち駒を数え、王を除き飛車と角は成駒も含め各 5 点、ほかは各 1 点で、24 点未満の側が負け、双方が 24 点以上なら引分です。",
          "入玉宣言は 500 手未満の自分の番にでき、自分の王が敵陣にいて王手を受けておらず、敵陣に王以外の自駒が 10 枚以上必要です。同じ配点で敵陣の自駒と持ち駒を数え、31 点以上で勝ち、24〜30 点で引分、条件を満たさない宣言は負けになります。",
        ],
      },
      timeSection("shogi"),
    ],
  },
  reversi: {
    lead: "黒と白が交互に石を打ちます。相手の石を挟んで返し、最後に石の多い方が勝ちです。",
    sections: [
      {
        id: "board",
        title: "盤と石",
        paragraphs: [
          "8×8 の盤を使い、中央に黒と白の石を 2 枚ずつ置いて始めます。黒と白は対局ごとに抽選し、黒から交互に打ちます。",
        ],
        diagrams: [
          {
            type: "reversi",
            stones: reversiInitial,
            caption: "黒と白を斜めに 2 枚ずつ置いた初期配置",
          },
        ],
      },
      {
        id: "place",
        title: "打てる場所",
        paragraphs: [
          "空きマスに置いた石と、自分の色の石で、相手の石を縦・横・斜めに 1 枚以上挟めるときだけ打てます。複数方向で挟めば、そのすべてを同時に返します。",
        ],
        diagrams: [
          {
            type: "reversi",
            stones: reversiInitial,
            marks: reversiMarks,
            caption: "打つ前。点は黒が打てるマス",
          },
          {
            type: "reversi",
            stones: reversiAfter,
            lastMove: reversiMove,
            caption: "黒が上の点に打った後。縦に挟んだ白石が黒に返る",
          },
        ],
      },
      {
        id: "pass",
        title: "自動パス",
        paragraphs: [
          "打てるマスがないと自動でパスになり、相手に手番が移ります。打てる手があるときに自分からパスすることはできません。",
        ],
      },
      {
        id: "result",
        title: "勝ち負け",
        paragraphs: [
          "盤が埋まるか、2 人が続けて自動パスすると終局です。空きマスは数えず、石の多い方が勝ち、同数なら引分です。",
        ],
      },
      {
        id: "leave",
        title: "抜けたとき",
        paragraphs: [
          "投了・退室・時間切れ・切断で対局から抜けた側が負けです。投了は自分の手番にでき、途中で抜けても盤は変わりません。",
        ],
      },
      timeSection("reversi"),
    ],
  },
  "four-reversi": {
    lead: "4 色で遊ぶリバーシです。間の石の色が違っていても、自分の色で挟んだ列はまとめて返せます。",
    sections: [
      {
        id: "board",
        title: "盤と石",
        paragraphs: [
          "8×8 の盤の中央に黒・白・赤・青を 2 枚ずつ置いて始めます。色は対局ごとに抽選し、黒 → 白 → 赤 → 青の順に打ちます。",
        ],
        diagrams: [
          {
            type: "reversi",
            stones: fourReversiInitial,
            caption: "黒・白・赤・青の石を 2 枚ずつ置いた初期配置",
          },
        ],
      },
      {
        id: "place",
        title: "挟み方",
        paragraphs: [
          "縦・横・斜めに、自分以外の石を 1 枚以上挟める空きマスに打ちます。間に何色あっても、列の先が自分の石ならすべて自分の色に返します。",
        ],
        diagrams: [
          {
            type: "reversi",
            stones: fourReversiInitial,
            marks: fourReversiMarks,
            caption: "打つ前。点は黒が打てるマス",
          },
          {
            type: "reversi",
            stones: fourReversiAfter,
            lastMove: fourReversiMove,
            caption: "黒がいちばん下の点に打った後。白と青をまとめて返す",
          },
        ],
      },
      {
        id: "elimination",
        title: "全滅手の禁止",
        paragraphs: [
          "対局を続けている人の石を 0 枚にする手は、味方に対しても打てません。脱落した人の石は返して 0 枚にできます。",
        ],
        diagrams: [
          {
            type: "reversi",
            stones: fourReversiBlocked,
            lastMove: fourReversiOpeningMove,
            caption:
              "黒の着手直後。白が B5（左から 2 列目、上から 5 段目）に打つと、残り 1 枚の赤石を返し切るため禁じられる",
          },
        ],
      },
      {
        id: "pass",
        title: "自動パスと終局",
        paragraphs: [
          "打てる手がなければ自動パスになり、自分からパスすることはできません。盤が埋まるか、継続中の全員が続けて自動パスすると終局です。",
        ],
      },
      {
        id: "rank",
        title: "シングルスの順位",
        paragraphs: [
          "終局まで残った人は石の多い順に順位が付き、同数は同順位です。投了・退室・時間切れ・切断で抜けた人は空いている最下位になり、1 人だけ残ればその人が 1 位です。",
        ],
      },
      {
        id: "pairs",
        title: "ダブルス",
        paragraphs: [
          "黒と赤、白と青がそれぞれチームです。満盤や全員の自動パスではチームの石の合計が多い方が勝ち、同数は引分で、1 人でも抜けたチームは負けです。",
        ],
      },
      timeSection("four-reversi"),
    ],
  },
  gomoku: {
    lead: "黒と白が交互に石を置き、縦・横・斜めのいずれかに石をつなげます。",
    sections: [
      {
        id: "board",
        title: "盤と石",
        paragraphs: [
          "15×15 の交点がある空の盤で始めます。色は対局ごとに抽選し、黒が先に打ちます。",
        ],
        diagrams: [
          { type: "gomoku", stones: emptyGomoku, caption: "黒も白も置かれていない初期配置" },
        ],
      },
      {
        id: "place",
        title: "打ち方",
        paragraphs: [
          "自分の番に、空いている交点に自分の色の石を 1 個置きます。置いた石を動かしたり取ったりすることはできず、パスもできません。",
        ],
      },
      {
        id: "five",
        title: "勝ち",
        paragraphs: [
          "縦・横・斜めに黒はちょうど 5 つ、白は 5 つ以上つなげると勝ちです。両端が塞がっていても、置いた手で連ができれば勝ちになります。",
        ],
        diagrams: [gomokuFive],
      },
      {
        id: "forbidden",
        title: "黒の禁手",
        paragraphs: [
          "ルームでは黒の禁手が常に有効です。黒は、両端の開いた四に伸ばせる三を同時に 2 つ以上作る三三、ちょうど五連に伸ばせる四を同時に 2 つ以上作る四四、6 つ以上並べる長連の点には打てません。",
          "三を四に伸ばす手自体が禁手になったり同時に五連を作ったりする場合は、その伸ばし方を数えません。別の方向で同時にちょうど五連ができる場合は勝ちが優先されます。",
        ],
        diagrams: gomokuForbidden,
      },
      {
        id: "result",
        title: "終局",
        paragraphs: [
          "勝ちの連ができずに盤が埋まれば引分です。空点が残っていても、黒の手番に打てる点がなければ黒の負けになり、投了・退室・時間切れ・切断で抜けた側も負けになります。",
        ],
      },
      timeSection("gomoku"),
    ],
  },
  "four-gomoku": {
    lead: "4 色で石をつなぐ五目並べです。シングルスは勝ち抜け、ダブルスは味方の 2 色をつなげます。",
    sections: [
      {
        id: "board",
        title: "盤と石",
        paragraphs: [
          "15×15 の交点がある空の盤で始めます。黒・白・赤・青は対局ごとに抽選で 1 色ずつ割り当てます。",
        ],
        diagrams: [
          { type: "gomoku", stones: emptyGomoku, caption: "4 色とも置かれていない初期配置" },
        ],
      },
      {
        id: "place",
        title: "打ち方と手番",
        paragraphs: [
          "黒 → 白 → 赤 → 青の順に、空いている交点に自分の石を 1 個置きます。禁手とパスはなく、勝ち抜けた人と脱落した人の手番は飛ばします。",
        ],
      },
      {
        id: "five",
        title: "完成",
        paragraphs: [
          "置いた石を通る縦・横・斜めのいずれかに、同じ陣営の石が 5 個以上つながれば完成です。両端が塞がっている連も、6 個以上の連も成立します。",
        ],
        diagrams: [fourGomokuSix],
      },
      {
        id: "rank",
        title: "シングルスの順位",
        paragraphs: [
          "自分の色だけで連を完成させた人から、空いている最上位を得て勝ち抜けます。勝ち抜けた人の石は盤に残り、残り 1 人には残った順位が付きます。",
        ],
        rankings: [
          ["黒、白、赤の順に完成", "黒 1 位、白 2 位、赤 3 位、青 4 位"],
          ["黒が完成、赤が投了、白が完成", "黒 1 位、白 2 位、青 3 位、赤 4 位"],
          ["黒が完成した後、満盤", "黒 1 位、白・赤・青は同率 2 位"],
        ],
      },
      {
        id: "pairs",
        title: "ダブルス",
        paragraphs: [
          "黒と赤、白と青がそれぞれチームです。味方 2 色が混ざっていても、同じ色だけでも、連が完成すればチームが勝ちます。",
        ],
        diagrams: [fourGomokuTeamFive],
      },
      {
        id: "leave",
        title: "脱落と満盤",
        paragraphs: [
          "投了・退室・時間切れ・切断で脱落しても石は盤に残ります。シングルスでは脱落した人が空いている最下位になり、満盤で順位が決まっていない人には空いている最上位を付けます。",
          "ダブルスでは 1 人が脱落したチームの負けです。連が完成せずに満盤なら引分です。",
        ],
      },
      timeSection("four-gomoku"),
    ],
  },
};
