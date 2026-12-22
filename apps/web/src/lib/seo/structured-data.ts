import { rulesPath } from "#lib/how-to-play/pages.ts";
import type { LobbyGame } from "#lib/lobby/catalog.ts";

export const rulesBreadcrumbName = "ルールと遊び方";

export function websiteJsonLd(origin: string) {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "TetraBoard",
    url: `${origin}/`,
  };
}

export function rulesBreadcrumbJsonLd(origin: string, game: LobbyGame) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { name: game.name, item: `${origin}/games/${game.id}` },
      { name: rulesBreadcrumbName, item: `${origin}${rulesPath(game.id)}` },
    ].map((item, index) => ({ "@type": "ListItem", position: index + 1, ...item })),
  };
}

export function jsonLdScript(value: object) {
  const json = JSON.stringify(value).replaceAll("<", "\\u003c");
  return `<script type="application/ld+json">${json}</script>`;
}
