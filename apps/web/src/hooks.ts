import type { Reroute } from "@sveltejs/kit/hooks";
import { isLegacyGone, legacyGoneRoute } from "#lib/seo/legacy-urls.ts";

// 旧版で終わった機能のパスは、URL を変えずに 410 のルートで答える（ADR 0088）。
export const reroute: Reroute = ({ url }) =>
  isLegacyGone(url.pathname) ? legacyGoneRoute : undefined;
