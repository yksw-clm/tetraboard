import { fileURLToPath } from "node:url";
import { build } from "rolldown";
import type { Plugin } from "vite";

const id = "virtual:client-errors-script";
const resolvedId = "\0" + id;
const source = (name: string) =>
  fileURLToPath(new URL("../lib/client-errors/" + name + ".ts", import.meta.url));

export function clientErrorsScript(): Plugin {
  return {
    name: "client-errors-script",
    resolveId: (request) => (request === id ? resolvedId : null),
    async load(request) {
      if (request !== resolvedId) return;
      for (const name of ["early", "capture", "scrub"]) this.addWatchFile(source(name));
      const { output } = await build({
        input: source("early"),
        write: false,
        transform: { target: "es2017" },
        output: { format: "iife", minify: true },
      });
      const script = output[0].code.replace(/<\/script/gi, "<\\/script");
      return "export default " + JSON.stringify(script);
    },
  };
}
