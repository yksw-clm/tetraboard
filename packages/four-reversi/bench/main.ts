const command = process.argv.splice(2, 1)[0];
switch (command) {
  case "match":
    await import("./match.ts");
    break;
  case "timing":
    await import("./timing.ts");
    break;
  default:
    console.log("Usage: bun run --cwd packages/four-reversi bench <match|timing> [--help]");
    if (command && command !== "--help") process.exitCode = 1;
}
