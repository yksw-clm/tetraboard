export function stripeObject(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
}

export function stripeId(value: unknown, pattern: RegExp): string | undefined {
  const id = typeof value === "string" ? value : stripeObject(value)?.id;
  return typeof id === "string" && pattern.test(id) ? id : undefined;
}
