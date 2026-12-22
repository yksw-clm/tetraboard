/**
 * Premium の特典の一覧。申し込みのページと契約の欄は、この表だけを見る。
 * 特典ができたら `ready: true` にする。
 */
export type PremiumPerk = {
  id: "advantage" | "records" | "gold" | "shogi-skin" | "stone-skin" | "cover";
  title: string;
  body: string;
  art: "graph" | "bars" | "gold" | "piece" | "stone" | "cover";
  ready: boolean;
};

export const premiumPerks: readonly PremiumPerk[] = [
  {
    // TODO(TB-140): 特典の公開時に ready を true にする。
    id: "advantage",
    title: "形勢のグラフ",
    body: "終わった対局で、手ごとの形勢を線にします。中盤は CPU の見込みで、終盤は読み切った石の差です。いまはリバーシだけです。",
    art: "graph",
    ready: false,
  },
  {
    // TODO(TB-139): 特典の公開時に ready を true にする。
    id: "records",
    title: "詳しい戦績",
    body: "相手ごと、先手と後手ごとの勝ち負けと、レートのはじめからの移り変わりを見られます。",
    art: "bars",
    ready: false,
  },
  {
    // TODO(TB-138): 特典の公開時に ready を true にする。
    id: "gold",
    title: "金色の枠と印",
    body: "アイコンに金色の枠と Premium の印が付きます。ほかの人に見せるかは選べます。",
    art: "gold",
    ready: false,
  },
  {
    // TODO(TB-141): 特典の公開時に ready を true にする。
    id: "shogi-skin",
    title: "駒と盤の着せ替え",
    body: "将棋と四人将棋の駒と盤を、ダーク、二文字、ゴシックに変えられます。変わるのは自分の画面だけです。",
    art: "piece",
    ready: false,
  },
  {
    // TODO(TB-141): 特典の公開時に ready を true にする。
    id: "stone-skin",
    title: "石と盤の着せ替え",
    body: "リバーシと五目並べの仲間",
    art: "stone",
    ready: false,
  },
  {
    // TODO(TB-127): 特典の公開時に ready を true にする。
    id: "cover",
    title: "カバー画像",
    body: "プレイヤーページの上に出す画像",
    art: "cover",
    ready: false,
  },
];
