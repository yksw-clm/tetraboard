export function readCookie(request: Request, name: string): string | undefined {
  const prefix = cookieName(request, name) + "=";
  return request.headers
    .get("Cookie")
    ?.split(";")
    .map((part) => part.trimStart())
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length);
}

function cookieName(request: Request, name: string): string {
  return new URL(request.url).protocol === "https:" ? "__Host-" + name : name;
}

export function setCookie(request: Request, name: string, value: string, maxAge: number): string {
  const key = cookieName(request, name);
  return `${key}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${key.startsWith("__Host-") ? "; Secure" : ""}`;
}
