/** 対局ルームが RPC で受け付けるメソッド。 */
export interface GameRoomRpc {
  ping(): Promise<string>;
}
