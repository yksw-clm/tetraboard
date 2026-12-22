import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = ({ locals, url }) => ({
  suspensionRequested:
    !!locals.session?.suspension && url.searchParams.get("kind") === "suspension",
});
