const command = process.argv.splice(2, 1)[0];
switch (command) {
  case "match":
    await import("./match.ts");
    break;
  case "rated-match":
    await import("./rated-match.ts");
    break;
  case "length":
    await import("./length.ts");
    break;
  case "tune":
    await import("./tune.ts");
    break;
  case "timing":
    await import("./timing.ts");
    break;
  case "workerd-timing":
    await import("./workerd-timing.ts");
    break;
  default:
    console.log(
      "Usage: bun run --cwd packages/four-shogi bench <match|rated-match|timing|workerd-timing|length|tune> [--help]",
    );
    if (command && command !== "--help") process.exitCode = 1;
}
