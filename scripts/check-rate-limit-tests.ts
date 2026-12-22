// テストが本物のレート制限の binding を直に数えて上限まで埋めないことを確かめる（TB-95）。
// 本物の binding は壁時計の分にそろえた窓で数えるため、埋める途中で分をまたぐと数が戻り、
// 「上限を超えたら断る」のテストがまれに落ちる。テストでは数える limiter を `withEnv` で差し替える。
import { Glob } from "bun";

const direct = /\benv\.[A-Z_]+_RATE_LIMITER\.limit\(/;
const problems: string[] = [];

for (const file of new Glob("{apps,packages}/*/{src,test}/**/*.{test,spec}.ts").scanSync()) {
  if (file.includes("/node_modules/")) continue;
  const lines = (await Bun.file(file).text()).split("\n");
  lines.forEach((line, index) => {
    if (direct.test(line)) problems.push(`${file}:${index + 1}: ${line.trim()}`);
  });
}

if (problems.length > 0) {
  console.error(
    [
      "テストで本物のレート制限を直に数えています。分の境目で数が戻るので、キーごとに数える limiter を withEnv で差し替えてください（TB-95）。",
      ...problems,
    ].join("\n"),
  );
  process.exit(1);
}
