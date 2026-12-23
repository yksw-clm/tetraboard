import { commands } from "vitest/browser";
import { expect, test } from "vitest";

declare module "vitest/browser" {
  interface BrowserCommands {
    checkPageCsp(): Promise<{
      status?: number;
      policy?: string | null;
      clientErrorsInstalled: boolean;
      errors: string[];
    }>;
  }
}

test("練習の画面は CSP を守って起動する", async () => {
  const { status, policy, clientErrorsInstalled, errors } = await commands.checkPageCsp();
  expect(status).toBe(200);
  expect(policy).toMatch(/script-src 'self' 'nonce-[^']+'/);
  expect(clientErrorsInstalled).toBe(true);
  expect(errors).toEqual([]);
}, 45000);
