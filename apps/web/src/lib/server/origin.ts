export function allowsOrigin(request: Request, url = new URL(request.url)): boolean {
  return (
    !url.pathname.startsWith("/api/") ||
    ["GET", "HEAD", "OPTIONS"].includes(request.method) ||
    request.headers.get("Origin") === url.origin
  );
}
