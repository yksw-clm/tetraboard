import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export default function setup(): void {
  execFileSync("bun", ["run", "build", "--mode", "test"], {
    cwd: fileURLToPath(new URL("../../realtime", import.meta.url)),
    stdio: "inherit",
  });
}
