import { commands } from "vitest/browser";
import { expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import Avatar from "./Avatar.svelte";
import {
  premiumRing,
  resetPremiumRingObserverForTest,
  stillPremiumRings,
  synchronizePremiumRing,
} from "./premium-ring";

declare module "vitest/browser" {
  interface BrowserCommands {
    setReducedMotion: (value: "reduce" | "no-preference") => Promise<void>;
  }
}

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

function stubRingObserver() {
  resetPremiumRingObserverForTest();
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
  return { observe, unobserve, visibility };
}

function restoreRingObserver() {
  resetPremiumRingObserverForTest();
  vi.unstubAllGlobals();
}

test("先に出た枠、後から出た枠、周期を変更した枠をページの時刻に合わせる", () => {
  const { observe, unobserve, visibility } = stubRingObserver();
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
    restoreRingObserver();
  }
});

test("Avatar の光と星を表示中に同期し、getAnimations がなければ止まった金を出す", async () => {
  const { observe, visibility } = stubRingObserver();
  const descriptor = Object.getOwnPropertyDescriptor(Element.prototype, "getAnimations")!;
  try {
    await commands.setReducedMotion("no-preference");
    const screen = await render(Avatar, { premium: true });
    const ring = screen.container.querySelector(".ring-effects")!;
    const animations = () => ring.getAnimations({ subtree: true });
    const expectAnimations = (names: string[], duration: number) =>
      expect
        .poll(() =>
          animations()
            .map((animation) => ({
              name: (animation as CSSAnimation).animationName,
              duration: animation.effect?.getTiming().duration,
              startTime: animation.startTime,
            }))
            .toSorted((a, b) => a.name.localeCompare(b.name)),
        )
        .toEqual(
          names.map((name) => ({
            name: expect.stringMatching(new RegExp(`(?:^|-)${name}$`)),
            duration,
            startTime: 0,
          })),
        );

    expect(observe).toHaveBeenLastCalledWith(ring);
    visibility(ring, true);
    await expectAnimations(["glint", "spark"], 6000);
    await screen.rerender({ calm: true });
    expect(observe).toHaveBeenCalledTimes(2);
    visibility(ring, true);
    await expectAnimations(["glint-calm", "spark-calm"], 30000);
    visibility(ring, false);
    expect(animations()).toHaveLength(0);
    await screen.unmount();

    observe.mockClear();
    expect(Reflect.deleteProperty(Element.prototype, "getAnimations")).toBe(true);
    const fallback = await render(Avatar, { premium: true });
    const fallbackRing = fallback.container.querySelector(".ring-effects")!;
    expect(fallbackRing.querySelector(".ring")).not.toBeNull();
    expect(fallbackRing.hasAttribute("data-ring-live")).toBe(false);
    expect(observe).not.toHaveBeenCalled();
    await fallback.unmount();
  } finally {
    Object.defineProperty(Element.prototype, "getAnimations", descriptor);
    restoreRingObserver();
    await commands.setReducedMotion("reduce");
  }
});

test("盤のある画面が出ているあいだは、光と星を描かず、止まった金の枠だけを残す", async () => {
  const { visibility } = stubRingObserver();
  try {
    await commands.setReducedMotion("no-preference");
    const screen = await render(Avatar, { premium: true });
    const ring = screen.container.querySelector(".ring-effects")!;
    visibility(ring, true);
    await expect.poll(() => ring.getAnimations({ subtree: true }).length).toBe(2);

    const releaseRoom = stillPremiumRings();
    const releaseOther = stillPremiumRings();
    expect(document.documentElement.hasAttribute("data-ring-still")).toBe(true);
    for (const part of [".fx", ".spark"]) {
      expect(getComputedStyle(ring.querySelector(part)!).display).toBe("none");
    }
    expect(getComputedStyle(ring.querySelector(".ring")!).display).not.toBe("none");
    expect(ring.getAnimations({ subtree: true })).toHaveLength(0);

    releaseOther();
    expect(document.documentElement.hasAttribute("data-ring-still")).toBe(true);
    releaseRoom();
    expect(document.documentElement.hasAttribute("data-ring-still")).toBe(false);
    await expect.poll(() => ring.getAnimations({ subtree: true }).length).toBe(2);
    await screen.unmount();
  } finally {
    restoreRingObserver();
    await commands.setReducedMotion("reduce");
  }
});
