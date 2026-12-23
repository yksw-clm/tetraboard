export function synchronizePremiumRing(element: Element) {
  for (const animation of element.getAnimations({ subtree: true })) {
    if (animation.startTime !== 0) animation.startTime = 0;
  }
}

let observer: IntersectionObserver | undefined;

export function resetPremiumRingObserverForTest() {
  observer = undefined;
}

export function premiumRing(calm: boolean) {
  return (element: HTMLElement) => {
    if (typeof IntersectionObserver === "undefined" || !("getAnimations" in Element.prototype)) {
      return;
    }
    const rings = (observer ??= new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        target.toggleAttribute("data-ring-live", isIntersecting);
        if (isIntersecting) synchronizePremiumRing(target);
      }
    }));
    const synchronize = () => synchronizePremiumRing(element);
    element.toggleAttribute("data-ring-calm", calm);
    element.addEventListener("animationstart", synchronize);
    rings.observe(element);
    return () => {
      rings.unobserve(element);
      element.removeEventListener("animationstart", synchronize);
      element.removeAttribute("data-ring-live");
    };
  };
}

let stillScreens = 0;

/**
 * 盤のある画面が出ているあいだ、ページの中の金の枠をすべて止まった金にする（ADR 0161）。
 * ヘッダーのアイコンのように画面の外側にある枠も止めるため、ページの根に印を付ける。
 * 返した関数で外す。画面が重なって出ても、最後の 1 つが消えるまで外さない。
 */
export function stillPremiumRings() {
  stillScreens += 1;
  document.documentElement.setAttribute("data-ring-still", "");
  return () => {
    stillScreens -= 1;
    if (stillScreens === 0) document.documentElement.removeAttribute("data-ring-still");
  };
}
