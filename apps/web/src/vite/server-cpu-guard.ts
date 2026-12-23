import type { Plugin } from "vite";

/** サーバーの出力に入れないモジュール。将棋の CPU は練習の画面と Worker だけが使う（ADR 0061 の決定 1、ADR 0146）。 */
const forbidden = [/\/packages\/shogi\/src\/cpu\//];

/** 出力に残ったモジュールの ID のうち、サーバーに入れないものを返す。 */
export function forbiddenServerModules(ids: Iterable<string>): string[] {
  return [...ids].filter((id) =>
    forbidden.some((pattern) => pattern.test(id.replaceAll("\\", "/"))),
  );
}

/** SSR のビルドで、出力に将棋の CPU が残っていたらビルドを落とす。 */
export function serverCpuGuard(): Plugin {
  return {
    name: "tetraboard:server-cpu-guard",
    apply: "build",
    applyToEnvironment: (environment) => environment.config.consumer === "server",
    generateBundle(_options, bundle) {
      const rendered = Object.values(bundle).flatMap((output) =>
        output.type === "chunk"
          ? Object.entries(output.modules)
              .filter(([, module]) => module.renderedLength > 0)
              .map(([id]) => id)
          : [],
      );
      const found = forbiddenServerModules(rendered);
      if (found.length > 0) {
        this.error(
          `サーバーの出力に将棋の CPU が入っています（ADR 0061 の決定 1）: ${found.join(", ")}`,
        );
      }
    },
  };
}
