import { lazy } from "#lib/sheet/lazy.ts";

export const howToPlay = lazy(() =>
  import("./sheet-body.ts").then(({ default: Component }) => Component),
);
