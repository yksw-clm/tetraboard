import type { TransitionConfig } from "svelte/transition";

type Motion = "scale" | "bottom" | "left" | "fade";
type Options = { motion: Motion; duration?: "base" | "slow"; backdrop?: boolean };

function curve(t: number, p1: number, p2: number) {
  return 3 * (1 - t) ** 2 * t * p1 + 3 * (1 - t) * t ** 2 * p2 + t ** 3;
}

function bezier(value: string) {
  const match = /^cubic-bezier\(([^)]+)\)$/.exec(value);
  if (!match) return (t: number) => t;
  const [x1, y1, x2, y2] = match[1].split(",").map(Number);

  return (x: number) => {
    if (x <= 0 || x >= 1) return x;
    let low = 0;
    let high = 1;
    // CSS ベジェ曲線は、時刻 x に対応する曲線上の点から y を読む。
    for (let i = 0; i < 16; i++) {
      const mid = (low + high) / 2;
      if (curve(mid, x1, x2) < x) low = mid;
      else high = mid;
    }
    return curve((low + high) / 2, y1, y2);
  };
}

export function overlayMotion(
  node: HTMLElement,
  { motion, duration = "slow", backdrop = false }: Options,
) {
  // 遅延して方向を受け取ると、途中で開閉を反転しても同じ位置から続けられる。
  return ({ direction = "in" }: { direction?: "in" | "out" } = {}): TransitionConfig => {
    const style = getComputedStyle(node);
    const read = (name: string) => style.getPropertyValue(name).trim();
    const time = read(`--dur-${duration}`);
    const milliseconds = (parseFloat(time) || 0) * (time.endsWith("ms") ? 1 : 1000);
    const exiting = direction === "out";
    const ease = bezier(read(exiting ? "--ease-exit" : "--ease-enter"));
    const scale = Number(read("--enter-scale") || "1");

    return {
      duration: milliseconds * (exiting ? Number(read("--exit-ratio") || "1") : 1),
      easing: ease,
      css: (t, u) => {
        switch (motion) {
          case "scale":
            return `opacity: ${t}; transform: scale(${scale * u + t})`;
          case "bottom":
            return `transform: translateY(${100 * u}%)`;
          case "left":
            return `transform: translateX(${-100 * u}%)`;
          case "fade":
            return `opacity: ${t}`;
        }
      },
      // 閉じ切るまでネイティブの最前面に残し、幕には同じ進捗を渡す。
      tick: backdrop ? (t) => node.style.setProperty("--backdrop-opacity", String(t)) : undefined,
    };
  };
}
