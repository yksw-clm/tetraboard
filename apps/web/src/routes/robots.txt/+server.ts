import { env } from "cloudflare:workers";
import type { RequestHandler } from "./$types";

export const GET = ({ url }: Pick<Parameters<RequestHandler>[0], "url">) => {
  const sitemap =
    env.DEPLOY_ENV === "staging"
      ? ""
      : `\nSitemap: ${url.origin}/sitemap.xml\nSitemap: ${url.origin}/sitemap-board.xml\n`;
  return new Response(`User-agent: *\nDisallow: /dev/ogp/\n${sitemap}`, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
};
