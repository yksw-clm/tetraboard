export function injectClientErrors(html: string, route: string | null, script: string): string {
  const id = JSON.stringify(route ?? "").replace(/</g, "\\u003c");
  return html.replace("/*tb-client-errors*/", () => "window.__tbRoute=" + id + ";" + script);
}
