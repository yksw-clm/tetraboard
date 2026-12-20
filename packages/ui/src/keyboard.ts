/** クリックをキーボード（Enter、Space）で押したかどうか。detail が 0 のクリックは、キーボードで押したもの。 */
export function openedByKeyboard(event: MouseEvent): boolean {
  return event.detail === 0;
}
