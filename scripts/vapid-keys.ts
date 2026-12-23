interface VapidKeys {
  publicKey: string;
  privateKey: string;
}

type Run = (argv: string[], stdin?: string) => Promise<string>;

export async function createVapidKeys(): Promise<VapidKeys> {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ]);
  const [raw, jwk] = await Promise.all([
    crypto.subtle.exportKey("raw", pair.publicKey),
    crypto.subtle.exportKey("jwk", pair.privateKey),
  ]);
  if (!jwk.d) throw new Error("秘密鍵を作れませんでした。");
  return {
    publicKey: new Uint8Array(raw).toBase64({ alphabet: "base64url", omitPadding: true }),
    privateKey: jwk.d,
  };
}

export async function storeVapidKeys(keys: VapidKeys, env: string, run: Run) {
  try {
    await run(["gh", "secret", "set", "VAPID_PRIVATE_KEY", "--env", env], keys.privateKey);
  } catch {
    throw new Error(
      "VAPID_PRIVATE_KEY の保存を確認できませんでした。VAPID_PUBLIC_KEY は更新していません。",
    );
  }
  try {
    await run([
      "gh",
      "variable",
      "set",
      "VAPID_PUBLIC_KEY",
      "--env",
      env,
      "--body",
      keys.publicKey,
    ]);
  } catch {
    throw new Error(
      "VAPID_PRIVATE_KEY は保存しました。VAPID_PUBLIC_KEY の保存を確認できませんでした。",
    );
  }
}

export async function configureVapidKeys(env: string, rotate: boolean, run: Run) {
  try {
    await run(["gh", "--version"]);
    await run(["gh", "auth", "status"]);
  } catch {
    throw new Error("GitHub CLI を用意して gh auth login を実行してください。");
  }
  let secrets: { name: string }[];
  let variables: { name: string }[];
  try {
    secrets = JSON.parse(await run(["gh", "secret", "list", "--env", env, "--json", "name"]));
    variables = JSON.parse(await run(["gh", "variable", "list", "--env", env, "--json", "name"]));
  } catch {
    throw new Error("環境のシークレットと変数を確認できませんでした。");
  }
  if (
    !rotate &&
    (secrets.some(({ name }) => name === "VAPID_PRIVATE_KEY") ||
      variables.some(({ name }) => name === "VAPID_PUBLIC_KEY"))
  ) {
    throw new Error(
      "もうあります。替えると今の購読がすべて使えなくなります。替えるときだけ --rotate を付けてください。",
    );
  }
  await storeVapidKeys(await createVapidKeys(), env, run);
}

function parseArgs(args: string[]) {
  let env = "staging";
  let rotate = false;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === "--rotate") rotate = true;
    else if (arg === "--env" && args[index + 1] && !args[index + 1]?.startsWith("-"))
      env = args[++index]!;
    else throw new Error("使い方: bun scripts/vapid-keys.ts [--env staging] [--rotate]");
  }
  return { env, rotate };
}

const runGh: Run = async (argv, stdin) => {
  const child = Bun.spawn(argv, {
    stdin: stdin === undefined ? "ignore" : new Blob([stdin]),
    stdout: "pipe",
    stderr: "ignore",
  });
  const [status, output] = await Promise.all([child.exited, child.stdout.text()]);
  if (status !== 0) throw new Error("GitHub CLI の実行に失敗しました。");
  return output;
};

if (import.meta.main) {
  try {
    const { env, rotate } = parseArgs(Bun.argv.slice(2));
    await configureVapidKeys(env, rotate, runGh);
    console.log(
      `鍵の組を作り、${env} の VAPID_PRIVATE_KEY（secret）と VAPID_PUBLIC_KEY（variable）に入れました。次のデプロイで有効になります。`,
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : "鍵の設定に失敗しました。");
    process.exitCode = 1;
  }
}
