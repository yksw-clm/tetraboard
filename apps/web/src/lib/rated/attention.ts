const prefix = "対局が始まります｜";
let observing = false;

function updateTitle() {
  if (!document.title.startsWith(prefix)) document.title = prefix + document.title;
}

export function markRatedMatchInBackground() {
  if (!document.hidden || observing) return;
  observing = true;

  const observer = new MutationObserver(updateTitle);
  document.addEventListener("visibilitychange", function clear() {
    if (document.hidden) return;
    observer.disconnect();
    document.removeEventListener("visibilitychange", clear);
    observing = false;
    if (document.title.startsWith(prefix)) document.title = document.title.slice(prefix.length);
  });
  observer.observe(document.head, { childList: true, subtree: true, characterData: true });
  updateTitle();
}
