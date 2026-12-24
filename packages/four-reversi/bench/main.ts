const command = process.argv.splice(2, 1)[0];
switch (command) {
  case "match":
    await import("./match.ts");
    break;
  case "rated-match":
    await import("./rated-match.ts");
    break;
  case "rated-timing":
    await import("./rated-timing.ts");
    break;
  case "workerd-timing":
    await import("./workerd-timing.ts");
    break;
  case "timing":
    await import("./timing.ts");
    break;
  default:
    console.log(
      "Usage: bun run --cwd packages/four-reversi bench <match|rated-match|timing|rated-timing|workerd-timing> [--help]",
    );
    if (command && command !== "--help") process.exitCode = 1;
}
