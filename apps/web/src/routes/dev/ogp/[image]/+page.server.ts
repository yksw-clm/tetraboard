import { dev } from "$app/env";
import { error } from "@sveltejs/kit";
import { lobbyGame } from "#lib/lobby/catalog.ts";
import type { PageServerLoad } from "./$types";

export const csr = false;

export const load: PageServerLoad = ({ params, setHeaders }) => {
  if (!dev) error(404);
  setHeaders({ "X-Robots-Tag": "noindex, nofollow" });

  if (params.image === "tetraboard") return { game: null };
  const game = lobbyGame(params.image);
  if (!game) error(404);
  return { game };
};
