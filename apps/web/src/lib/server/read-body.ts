const MAX_BODY_BYTES = 8192;

export async function readBodyBytes(
  request: Request,
  limit: number,
): Promise<Uint8Array<ArrayBuffer> | "too_large" | null> {
  if (request.body === null) return new Uint8Array(0);
  const reader = request.body.getReader();
  const bytes = new Uint8Array(limit);
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.byteLength > limit) {
        await reader.cancel().catch(() => {});
        return "too_large";
      }
      bytes.set(value, size);
      size += value.byteLength;
    }
    return bytes.subarray(0, size);
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export async function readBody(
  request: Request,
  allowEmpty: boolean,
  maxBytes = MAX_BODY_BYTES,
): Promise<Record<string, unknown> | null> {
  const bytes = await readBodyBytes(request, maxBytes);
  if (bytes === null || bytes === "too_large") return null;
  if (bytes.byteLength === 0) return allowEmpty ? {} : null;
  const isJson = request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json");
  if (!isJson) return null;
  try {
    const body: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (body === null || typeof body !== "object" || Array.isArray(body)) return null;
    return body as Record<string, unknown>;
  } catch {
    return null;
  }
}
