import { overrideTabTitle } from "#lib/shell/tab-title.ts";

const prefix = "対局が始まります｜";
let observing = false;

export function markRatedMatchInBackground() {
  if (!document.hidden || observing) return;
  observing = true;

  const title = overrideTabTitle((base) => prefix + base);
  document.addEventListener("visibilitychange", function clear() {
    if (document.hidden) return;
    title.clear();
    document.removeEventListener("visibilitychange", clear);
    observing = false;
  });
}
