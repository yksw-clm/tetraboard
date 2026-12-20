const MAX_BODY_BYTES = 8192;

export async function readBody(
  request: Request,
  allowEmpty: boolean,
): Promise<Record<string, unknown> | null> {
  if (request.body === null) return allowEmpty ? {} : null;
  const isJson = request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json");
  const reader = request.body.getReader();
  const bytes = new Uint8Array(MAX_BODY_BYTES);
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.byteLength === 0) continue;
      if (!isJson || size + value.byteLength > MAX_BODY_BYTES) {
        await reader.cancel();
        return null;
      }
      bytes.set(value, size);
      size += value.byteLength;
    }
    if (size === 0 && allowEmpty) return {};
    const body: unknown = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, size)),
    );
    if (body === null || typeof body !== "object" || Array.isArray(body)) return null;
    return body as Record<string, unknown>;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}
