export function activeSuspension(endsAt: string, now: string) {
  return `(${endsAt} IS NULL OR ${endsAt} > ${now})`;
}
