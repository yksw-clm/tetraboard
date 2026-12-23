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
