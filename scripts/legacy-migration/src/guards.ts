import { violation } from "./errors.ts";
import { invalid } from "./jsonl.ts";
import type { Location } from "./jsonl.ts";

export function checkSubject(synthetic: boolean, subject: string, input: Location): void {
  if (subject.startsWith("synthetic-") !== synthetic)
    invalid(input, "本人 ID の synthetic- と manifest の synthetic が一致すること");
}
export function checkWriteTarget(synthetic: boolean, remoteName: string | undefined): void {
  if (remoteName !== undefined && synthetic !== (remoteName === "tetraboard-staging-apac"))
    violation(
      "D1",
      1,
      "作り物は tetraboard-staging-apac にだけ投入し、実データは tetraboard-staging-apac に入れない",
    );
}
export function checkCleanup(synthetic: boolean): void {
  if (!synthetic) violation("manifest.json", 1, "後片付けは作り物に限る");
}
