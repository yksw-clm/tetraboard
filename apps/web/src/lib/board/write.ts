import { post } from "#lib/room/request.ts";
import type { BoardWriteResponse } from "./types";

export type BoardRequest = { draft: string; requestId: string };

export function boardRequest(
  previous: BoardRequest | undefined,
  fields: readonly string[],
  newId: () => string = () => crypto.randomUUID(),
): BoardRequest {
  const draft = JSON.stringify(fields);
  return previous?.draft === draft ? previous : { draft, requestId: newId() };
}

export async function writeBoard(path: string, payload: object, headers?: Record<string, string>) {
  const response = await post(path, payload, undefined, headers);
  if (response.status === 200 || response.status === 201) {
    return {
      ok: true,
      status: response.status,
      result: (await response.json()) as BoardWriteResponse,
    } as const;
  }
  const body = (await response.json().catch(() => null)) as { error?: { code?: string } } | null;
  return {
    ok: false,
    code: body?.error?.code ?? "",
    retryAfter: response.headers.get("Retry-After"),
    status: response.status,
  } as const;
}
