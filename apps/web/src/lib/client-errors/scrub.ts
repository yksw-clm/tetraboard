export function sameOriginPath(url: string, origin: string): string | null {
  return url.startsWith(origin + "/") ? new URL(url).pathname : null;
}

export function scrubMessage(message: string, origin: string): string {
  return (
    message
      .replace(
        /(?:[a-z][\w+.-]*:)?\/\/[^\s<>"'`]+/gi,
        (url) => sameOriginPath(url, origin) || "<url>",
      )
      // oxlint-disable-next-line eslint/no-control-regex -- ASCII の範囲を指定する。
      .replace(/[^\x00-\x7f]+/g, "<text>")
      .replace(
        /(["'`])((?:\\.|(?!\1)[^\\])*)\1/g,
        (_, quote: string, value: string) =>
          quote +
          (quote === "'" && /^(?:[A-Za-z_$][\w$]{0,39}|[^\w\s]{1,3})$/.test(value) ? value : "…") +
          quote,
      )
      .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, "<email>")
      .replace(/\/_app\/immutable\/[\w./-]+|[a-zA-Z\d]{8,}|\d{4,}/g, (word) =>
        word.startsWith("/") ? word : /^\d+$/.test(word) ? "<n>" : /\d/.test(word) ? "<id>" : word,
      )
      .slice(0, 200)
  );
}

export function stackFrames(stack: string, origin: string, pagePath?: string): string[] {
  const frames: string[] = [];
  for (const line of stack.split("\n")) {
    const match = /^(?:\s*at (?:.* \()?|[^@]*@)(\S+):(\d+):(\d+)\)?\s*$/.exec(line);
    if (!match) continue;
    const path = sameOriginPath(match[1], origin);
    if (path && path !== pagePath) frames.push(path + ":" + match[2] + ":" + match[3]);
    if (frames.length === 5) break;
  }
  return frames;
}
