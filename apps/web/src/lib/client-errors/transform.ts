export function injectClientErrors(
  html: string,
  route: string | null,
  script: string,
  method = "GET",
): string {
  const id = JSON.stringify(route ?? "").replace(/</g, "\\u003c");
  // GET と HEAD でない要求（フォームの送信）の結果のページは、起動に失敗しても開き直さない（ADR 0213）。
  const noReload = method === "GET" || method === "HEAD" ? "" : "window.__tbNoReload=1;";
  return html.replace(
    "/*tb-client-errors*/",
    () => "window.__tbRoute=" + id + ";" + noReload + script,
  );
}
