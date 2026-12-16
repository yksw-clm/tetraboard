/** 見る人に渡す game の JSON から FNV-1a 64 ビットの版を作る。 */
export function gameVersion(game: unknown): string {
  const json = JSON.stringify(game);
  if (json === undefined) throw new Error("ゲームの view を JSON に変換できない");
  let hash = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(json)) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
  }
  return hash.toString(16).padStart(16, "0");
}
