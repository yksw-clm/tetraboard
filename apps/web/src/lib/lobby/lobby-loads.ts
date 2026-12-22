/**
 * ロビーの読み直しを始めた回数。★の保存より前に始まった読み直しが、保存のあとに届いても、
 * 画面の★を古い値で上書きしないために使う（ADR 0107 の決定 4）。SvelteKit は、あとから始めた
 * 読み直しがあると前の結果を捨てるので、届いた結果は最後に始めた読み直しのものと見なせる。
 */
let started = 0;

export function startLobbyLoad() {
  return ++started;
}

export function lobbyLoadsStarted() {
  return started;
}
