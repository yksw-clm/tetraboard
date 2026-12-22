import { error } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";

// hooks.ts の reroute が、旧版で終わった機能のパスをここへ回す。末尾のスラッシュでも 308 を挟まない。
export const trailingSlash = "ignore";

export const load: PageServerLoad = () => error(410, "Gone");
