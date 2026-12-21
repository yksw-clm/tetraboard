import { test } from "vitest";

test("diag", async () => {
  const el = document.createElement("div");
  el.style.cssText = "width:50px;height:50px;background:red";
  document.body.append(el);
  let frames = 0;
  const stop = performance.now() + 600;
  const loop = () => { frames++; if (performance.now() < stop) requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
  const t0 = document.timeline.currentTime;
  const a = el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 280 });
  const samples: string[] = [];
  for (let i = 0; i < 6; i++) {
    await new Promise((r) => setTimeout(r, 100));
    samples.push(`${Math.round(performance.now())} tl=${document.timeline.currentTime} ct=${a.currentTime} ps=${a.playState} op=${getComputedStyle(el).opacity}`);
  }
  const d = document.createElement("dialog");
  d.textContent = "x";
  document.body.append(d);
  d.show();
  const b = d.animate([{ transform: "translateY(100%)" }, { transform: "none" }], { duration: 280 });
  d.close();
  d.show();
  await new Promise((r) => setTimeout(r, 400));
  samples.push(`dialog reopen ps=${b.playState} ct=${b.currentTime}`);
  console.log(`DIAG vis=${document.visibilityState} hidden=${document.hidden} t0=${t0} frames=${frames} inIframe=${window !== window.top}\n${samples.join("\n")}`);
});
