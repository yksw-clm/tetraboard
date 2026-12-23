import { lazy } from "#lib/sheet/lazy.ts";

export const appearancePicker = lazy(() =>
  import("./AppearancePicker.svelte").then(({ default: Component }) => Component),
);
