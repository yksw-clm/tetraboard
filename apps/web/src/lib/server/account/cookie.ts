export function readCookie(request: Request, name: string): string | undefined {
  return readRawCookie(request, cookieName(request, name));
}

export function readRawCookie(request: Request, key: string): string | undefined {
  const prefix = key + "=";
  return request.headers
    .get("Cookie")
    ?.split(";")
    .map((part) => part.trimStart())
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length);
}

export function cookieName(request: Request, name: string): string {
  return new URL(request.url).protocol === "https:" ? "__Host-" + name : name;
}

export function setCookie(request: Request, name: string, value: string, maxAge: number): string {
  const key = cookieName(request, name);
  return `${key}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${key.startsWith("__Host-") ? "; Secure" : ""}`;
}
