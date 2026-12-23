// 盤の絵を独立した合成のレイヤーにし、盤の中身が変わるたびにそのレイヤーの全体を描き直させる（ADR 0167）。
//
// 層にするのは、盤の部品（`[data-room-board]`）の直下の svg だけにする。盤の箱の影・角の丸み・背景は
// 今の層に残り、ほかの要素との重なりの順も変わらない。
// 盤の中が変わったら、svg の背景色を見えない 2 つの色で入れ替える。WebKit は背景色の値が変われば
// その箱の全体を描き直すので、svg の層は毎回まるごと描かれ、前の面から写す部分が残らない。

const clear = ["rgb(0 0 0 / 0%)", "rgb(255 255 255 / 0%)"] as const;

export function boardLayer(board: HTMLElement) {
  let svg: SVGSVGElement | null = null;
  let turn = 0;

  function release() {
    svg?.style.removeProperty("will-change");
    svg?.style.removeProperty("background-color");
  }

  // ゲームの部品は後から読み込まれ、作り直されることもあるので、変わるたびに svg を探し直す。
  function adopt() {
    const next = board.querySelector<SVGSVGElement>("[data-room-board] > svg");
    if (next === svg) return;
    release();
    svg = next;
    svg?.style.setProperty("will-change", "transform");
    svg?.style.setProperty("background-color", clear[turn]);
  }

  const observer = new MutationObserver((records) => {
    adopt();
    // 自分で書いた svg の style の変化には応じない（応じると書き換えが止まらない）。
    if (!svg || records.every((record) => isOwnWrite(record, svg))) return;
    turn = turn === 0 ? 1 : 0;
    svg.style.setProperty("background-color", clear[turn]);
  });

  adopt();
  observer.observe(board, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });
  return () => {
    observer.disconnect();
    release();
    svg = null;
  };
}

function isOwnWrite(record: MutationRecord, svg: SVGSVGElement | null) {
  return record.type === "attributes" && record.attributeName === "style" && record.target === svg;
}
