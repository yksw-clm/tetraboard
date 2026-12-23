import { fileURLToPath } from "node:url";
import { Glob } from "bun";

const group = Bun.argv[2];
if (group !== "unit" && group !== "browser") {
  console.error("使い方: bun scripts/ci/run-tests.ts unit|browser");
  process.exit(1);
}

const root = new URL("../../", import.meta.url);
const cwd = fileURLToPath(root);
const { workspaces } = (await Bun.file(new URL("package.json", root)).json()) as {
  workspaces: string[];
};
const manifests = new Set(
  workspaces.flatMap((workspace) => [...new Glob(`${workspace}/package.json`).scanSync({ cwd })]),
);
const filters: string[] = [];
for (const manifest of manifests) {
  const { name, scripts = {} } = (await Bun.file(`${cwd}${manifest}`).json()) as {
    name: string;
    scripts?: Record<string, string>;
  };
  if ("test" in scripts && "test:webkit" in scripts === (group === "browser")) {
    filters.push("--filter", name);
  }
}
if (filters.length === 0) {
  console.error(`test:${group} の対象パッケージがありません。`);
  process.exit(1);
}

const unitScripts =
  group === "unit"
    ? Bun.spawn(["bun", "test", "scripts/ci"], { cwd, stdout: "inherit", stderr: "inherit" })
    : undefined;
const child = Bun.spawn(["bun", "run", "--parallel", "--no-exit-on-error", ...filters, "test"], {
  cwd,
  stdin: "inherit",
  stdout: "inherit",
  stderr: "inherit",
});
const [workspaceStatus, scriptStatus] = await Promise.all([child.exited, unitScripts?.exited]);
process.exit(workspaceStatus || scriptStatus || 0);
