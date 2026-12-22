import { indexablePaths } from "#lib/seo/indexable.ts";
import type { RequestHandler } from "./$types";

export const GET = ({ url }: Pick<Parameters<RequestHandler>[0], "url">) => {
  const origin = url.origin.replaceAll("&", "&amp;");
  const urls = indexablePaths.map((path) => `  <url><loc>${origin}${path}</loc></url>`);
  return new Response(
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      ...urls,
      "</urlset>",
      "",
    ].join("\n"),
    { headers: { "Content-Type": "application/xml; charset=utf-8" } },
  );
};
