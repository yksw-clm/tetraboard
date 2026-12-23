import { clientAddress } from "@tetraboard/client-address";
import { scrubMessage } from "#lib/client-errors/scrub.ts";
import { readBody } from "../read-body";
import { deviceOf, isBrowser } from "../usage/http";

const kinds = new Set(["error", "rejection", "resource", "csp", "kit", "boot"]);
const routeIds = new Set(
  Object.keys(import.meta.glob("/src/routes/**/+page.svelte")).map(
    (path) => path.slice("/src/routes".length, -"/+page.svelte".length) || "/",
  ),
);
const sourcePattern = /^\/_app\/[\w.+\-/]{1,150}(:\d{1,7}:\d{1,7})?$/;
const noContent = () =>
  new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });

interface Limiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export function routeOf(route: string): string {
  return route === "" || routeIds.has(route) ? route : "unknown";
}

export function browserOf(userAgent: string): string {
  if (/iPhone|iPad|iPod/.test(userAgent)) {
    const version = /\bOS (\d+)/.exec(userAgent);
    return version ? "ios " + version[1] : "other";
  }
  const browsers = [
    ["edge", /Edg\/(\d+)/],
    ["samsung", /SamsungBrowser\/(\d+)/],
    ["firefox", /(?:Firefox|FxiOS)\/(\d+)/],
    ["chrome", /(?:Chrome|CriOS)\/(\d+)/],
    ["safari", /Version\/(\d+)[\d.]* .*Safari\//],
  ] as const;
  for (const [name, pattern] of browsers) {
    const version = pattern.exec(userAgent);
    if (version) return name + " " + version[1];
  }
  return "other";
}

function isSource(value: unknown): value is string {
  return typeof value === "string" && sourcePattern.test(value);
}

export async function clientErrorsResponse(
  request: Request,
  { limiter }: { limiter: Limiter },
): Promise<Response> {
  const userAgent = request.headers.get("User-Agent");
  if (userAgent === null || !isBrowser(userAgent)) return noContent();
  try {
    const body = await readBody(request, false, 2048);
    if (!body) return noContent();
    const { kind, route, name, message, source, stack } = body;
    if (
      typeof kind !== "string" ||
      !kinds.has(kind) ||
      typeof route !== "string" ||
      typeof name !== "string" ||
      typeof message !== "string" ||
      typeof source !== "string" ||
      !Array.isArray(stack)
    )
      return noContent();

    const { success } = await limiter.limit({
      key: "client-error:" + (clientAddress(request) ?? "unknown"),
    });
    if (success) {
      console.warn({
        event: "client_error",
        kind,
        route: routeOf(route),
        name: /^[A-Za-z][\w.-]{0,39}$/.test(name) ? name : "Error",
        message: scrubMessage(message, new URL(request.url).origin),
        source: isSource(source) ? source : "",
        stack: stack.filter(isSource).slice(0, 5),
        browser: browserOf(userAgent),
        device: deviceOf(userAgent),
      });
    }
  } catch {
    // 記録の失敗は画面に返さない。
  }
  return noContent();
}
