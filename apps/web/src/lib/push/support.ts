function standalone() {
  return (
    matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone
  );
}

export function pushSupport(): "ok" | "ios-tab" | "unsupported" | "denied" {
  const { userAgent, maxTouchPoints } = navigator;
  const ios =
    /iPhone|iPad/u.test(userAgent) || (userAgent.includes("Macintosh") && maxTouchPoints > 1);
  if (ios && (!standalone() || !("PushManager" in window))) return "ios-tab";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window))
    return "unsupported";
  return Notification.permission === "denied" ? "denied" : "ok";
}
