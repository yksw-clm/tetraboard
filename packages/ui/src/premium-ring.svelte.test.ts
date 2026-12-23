import { expect, test, vi } from "vitest";
import { premiumRing, synchronizePremiumRing } from "./premium-ring";

function addRing() {
  const element = document.createElement("span");
  const glint = element.appendChild(document.createElement("i"));
  document.body.append(element);
  const animation = glint.animate([{ opacity: 0 }, { opacity: 1 }], {
    duration: 6000,
    iterations: Infinity,
  });
  animation.startTime = 100;
  return { element, glint, animation };
}

test("先に出た枠、後から出た枠、周期を変更した枠をページの時刻に合わせる", () => {
  let report!: IntersectionObserverCallback;
  const observe = vi.fn<(element: Element) => void>();
  const unobserve = vi.fn<(element: Element) => void>();
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe = observe;
      unobserve = unobserve;
      constructor(callback: IntersectionObserverCallback) {
        report = callback;
      }
    },
  );
  const visibility = (target: Element, isIntersecting: boolean) =>
    report([{ target, isIntersecting } as IntersectionObserverEntry], {} as IntersectionObserver);
  const first = addRing();
  const second = addRing();
  try {
    synchronizePremiumRing(first.element);
    synchronizePremiumRing(second.element);
    expect(first.animation.startTime).toBe(0);
    expect(second.animation.startTime).toBe(0);

    const later = addRing();
    try {
      const detach = premiumRing(false)(later.element)!;
      expect(observe).toHaveBeenCalledWith(later.element);
      expect(later.animation.startTime).toBe(100);
      visibility(later.element, true);
      expect(later.element.hasAttribute("data-ring-live")).toBe(true);
      expect(later.animation.startTime).toBe(0);
      visibility(later.element, false);
      expect(later.element.hasAttribute("data-ring-live")).toBe(false);
      detach();
      expect(unobserve).toHaveBeenCalledWith(later.element);

      later.animation.cancel();
      const calm = later.glint.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 30000,
        iterations: Infinity,
      });
      calm.startTime = 200;
      const detachCalm = premiumRing(true)(later.element)!;
      expect(later.element.hasAttribute("data-ring-calm")).toBe(true);
      visibility(later.element, true);
      expect(calm.startTime).toBe(0);
      calm.startTime = 300;
      later.glint.dispatchEvent(new AnimationEvent("animationstart", { bubbles: true }));
      expect(calm.startTime).toBe(0);
      detachCalm();
    } finally {
      later.element.remove();
    }
  } finally {
    first.element.remove();
    second.element.remove();
    vi.unstubAllGlobals();
  }
});
