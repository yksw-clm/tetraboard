export function literal(value: string | number): string {
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new Error("整数の値が正しくありません");
    return String(value);
  }
  return "'" + value.replaceAll("'", "''").replaceAll("\0", "' || char(0) || '") + "'";
}
