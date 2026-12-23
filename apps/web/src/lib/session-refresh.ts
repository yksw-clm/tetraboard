import { notifyAccount, onRemoteSessionSignal } from "./session-signal";

const onRelease = new Set<() => void>();
let holds = 0;

export function holdSessionRefresh(): () => void {
  holds++;
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    if (--holds === 0) for (const listener of onRelease) listener();
  };
}

/** 書きかけの文字や開いているシートを、読み直しで消さないために待つ。 */
function busy(): boolean {
  if (document.querySelector("dialog[open]")) return true;
  const field = document.activeElement;
  if (field instanceof HTMLTextAreaElement) return field.value !== "";
  if (field instanceof HTMLInputElement) {
    return /^(text|search|email|url|tel|password|number)$/.test(field.type) && field.value !== "";
  }
  return field instanceof HTMLElement && field.isContentEditable && !!field.textContent;
}

export function watchSessionRefresh(readKey: () => string, invalidateAll: () => Promise<void>) {
  let stale = false;
  let shouldReply = false;
  let refreshing = false;
  let navigated = false;
  let stopped = false;

  async function refresh() {
    if (stopped || refreshing || !stale || (!navigated && (holds > 0 || busy()))) return;
    const key = readKey();
    const reply = shouldReply;
    stale = false;
    shouldReply = false;
    navigated = false;
    refreshing = true;
    try {
      await invalidateAll();
      if (!stopped && reply && readKey() === key) notifyAccount(key, true);
    } catch (error) {
      console.error(error);
      stale = true;
      shouldReply ||= reply;
      return;
    } finally {
      refreshing = false;
    }
    void refresh();
  }

  const unsubscribe = onRemoteSessionSignal((signal) => {
    if (signal !== "session_ended" && signal.key === readKey()) return;
    stale = true;
    shouldReply ||= signal !== "session_ended" && signal.key !== null && !signal.reply;
    void refresh();
  });

  // フォーカスの移動やシートを閉じる描き直しが終わってから確かめる。
  const released = () => setTimeout(() => void refresh(), 0);
  function restored(event: PageTransitionEvent) {
    if (!event.persisted) return;
    stale = true;
    void refresh();
  }

  onRelease.add(released);
  document.addEventListener("focusout", released);
  document.addEventListener("input", released);
  // close は伝わらないので、捕捉の段で受ける。
  document.addEventListener("close", released, true);
  document.addEventListener("click", released, true);
  window.addEventListener("pageshow", restored);
  return {
    afterNavigate() {
      if (!stale) return;
      navigated = true;
      void refresh();
    },
    stop() {
      stopped = true;
      unsubscribe();
      onRelease.delete(released);
      document.removeEventListener("focusout", released);
      document.removeEventListener("input", released);
      document.removeEventListener("close", released, true);
      document.removeEventListener("click", released, true);
      window.removeEventListener("pageshow", restored);
    },
  };
}
