import type { Script } from "./driver";

function square(name: string) {
  return { x: name.charCodeAt(0) - 65, y: Number(name[1]) - 1 };
}

function move(from: string, to: string) {
  return { type: "move", from: square(from), to: square(to), promote: false } as const;
}

function turn(seat: number, from: string, to: string) {
  return { seat, action: move(from, to) };
}

export const opening = [{ type: "started", at: 0, sides: ["south", "west", "north", "east"] }];

const setup = [
  turn(0, "E7", "E6"),
  turn(1, "A3", "B3"),
  turn(2, "G1", "H2"),
  turn(3, "I4", "H3"),
  turn(0, "G9", "H8"),
  turn(1, "A7", "B7"),
  turn(2, "F1", "G1"),
  turn(3, "G5", "F5"),
  turn(0, "H8", "I7"),
  turn(1, "A6", "A7"),
  turn(2, "G1", "F1"),
  turn(3, "H4", "G4"),
  turn(0, "E8", "E7"),
  turn(1, "A7", "A6"),
  turn(2, "D1", "C2"),
  turn(3, "H3", "H4"),
  turn(0, "E7", "H7"),
  turn(1, "C5", "D5"),
  turn(2, "C2", "C3"),
  turn(3, "I3", "H3"),
  turn(0, "H7", "H6"),
  turn(1, "B3", "C4"),
  turn(2, "C3", "D3"),
  turn(3, "F5", "E5"),
];

const wrong = "その手は、いまは指せません。";
export const script: Script = [
  {
    title: "駒を動かす",
    setup: [],
    exercises: [
      {
        prompt: "自分は手前の南です。光っている歩を押し、出た点を押して 1 マス進めましょう。",
        wrong: wrong + "光っている歩を、前に 1 マス進めましょう。",
        hints: ["E7", "E6"].map(square),
        move: move("E7", "E6"),
        selected: {
          text: "点が、その駒の動ける先です。光っている点を押しましょう。",
          hints: [square("E6")],
        },
        cpu: [turn(1, "C5", "D5"), turn(2, "E3", "E4"), turn(3, "G5", "F5")],
        watching: {
          text: "南の次は西、北、東の順に指します。手番の人の札は緑の枠で分かります。",
          hints: [],
        },
        done: "手番は南 → 西 → 北 → 東の順に回ります。ただし、王手がかかると順番が変わります。",
      },
    ],
  },
  {
    title: "王手で順番が変わる",
    setup,
    exercises: [
      {
        prompt: "飛車で東の飛車を取ると、東の王に王手がかかります。指してみましょう。",
        wrong: wrong + "光っている飛車で、1 つ上の東の飛車を取りましょう。",
        hints: ["H6", "H5", "I5"].map(square),
        move: move("H6", "H5"),
        cpu: [turn(3, "H4", "H5")],
        watching: { text: "王手を受けた東が、西と北より先に指します。", hints: [square("I5")] },
        done: "東は金で飛車を取り、王手を解きました。西と北は飛ばされ、次はまた南の番です。",
      },
    ],
  },
  {
    title: "詰ませて脱落させる",
    setup,
    exercises: [
      {
        prompt: "自分の銀が利いている東の金を飛車で取ると、東の王は逃げ場がなくなります（詰み）。",
        wrong: wrong + "光っている飛車で、右の東の金を取りましょう。",
        hints: ["H6", "I6", "I7"].map(square),
        move: move("H6", "I6"),
        cpu: [turn(1, "A4", "A3"), turn(2, "F1", "G1")],
        watching: { text: "東は詰んで脱落しました。続いて西、北が指します。", hints: [] },
      },
      {
        prompt: "東は脱落しました。王は裏王として残り、ほかの駒は取れます。東の歩を取りましょう。",
        wrong: wrong + "光っている歩を、前に 1 マス進めて東の歩を取りましょう。",
        hints: ["E6", "E5"].map(square),
        move: move("E6", "E5"),
        cpu: [],
        done: "取った駒は駒台に入り、自分の番に空いたマスへ打てます。最後まで残った人が 1 位です。",
      },
    ],
  },
];
