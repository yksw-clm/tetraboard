import { logError } from "@tetraboard/error-log";

export const STRIPE_API_VERSION = "2026-12-16.endive";

type FormValue = string | number | boolean | null | undefined | FormParams | readonly FormValue[];
type FormParams = { [key: string]: FormValue };
type WriteOptions = { idempotencyKey?: string };

export class StripeApiError extends Error {
  constructor(
    readonly status: number,
    readonly type?: string,
    readonly code?: string,
  ) {
    super();
    this.name = "StripeApiError";
  }
}

function encode(params: FormParams) {
  const form = new URLSearchParams();
  function append(key: string, value: FormValue) {
    if (value === undefined) return;
    if (Array.isArray(value)) {
      value.forEach((item: FormValue, index) => {
        append(typeof item === "object" && item !== null ? `${key}[${index}]` : `${key}[]`, item);
      });
    } else if (typeof value === "object" && value !== null) {
      for (const [child, item] of Object.entries(value)) append(`${key}[${child}]`, item);
    } else {
      form.append(key, value === null ? "" : String(value));
    }
  }
  for (const [key, value] of Object.entries(params)) append(key, value);
  return form;
}

export function createStripe({
  secretKey,
  fetch: send = fetch,
  deadline,
}: {
  secretKey: string;
  fetch?: typeof fetch;
  // 何回か続けて呼ぶときの、待つ時間の合計の上限。
  deadline?: AbortSignal;
}) {
  async function request(
    method: string,
    path: string,
    params?: FormParams,
    options?: WriteOptions,
  ): Promise<unknown> {
    const url = new URL(path, "https://api.stripe.com");
    if (url.origin !== "https://api.stripe.com") throw new StripeApiError(0);
    const headers = new Headers({
      Authorization: `Bearer ${secretKey}`,
      "Stripe-Version": STRIPE_API_VERSION,
    });
    if (options?.idempotencyKey) headers.set("Idempotency-Key", options.idempotencyKey);
    const form = params && encode(params);
    let body: URLSearchParams | undefined;
    if (method === "GET") {
      form?.forEach((value, key) => url.searchParams.append(key, value));
    } else {
      body = form;
      if (body) headers.set("Content-Type", "application/x-www-form-urlencoded");
    }

    let response: Response;
    try {
      response = await send(url.href, {
        method,
        headers,
        body,
        redirect: "manual",
        signal: deadline
          ? AbortSignal.any([deadline, AbortSignal.timeout(10_000)])
          : AbortSignal.timeout(10_000),
      });
    } catch {
      logError("premium_stripe_failed", { status: 0 });
      throw new StripeApiError(0);
    }
    let payload: unknown;
    try {
      payload = await response.json();
    } catch (error) {
      const status = error instanceof SyntaxError ? response.status : 0;
      logError("premium_stripe_failed", { status });
      throw new StripeApiError(status);
    }
    if (!response.ok) {
      const error = (payload as { error?: { type?: unknown; code?: unknown } } | null)?.error;
      logError("premium_stripe_failed", { status: response.status });
      throw new StripeApiError(
        response.status,
        typeof error?.type === "string" ? error.type : undefined,
        typeof error?.code === "string" ? error.code : undefined,
      );
    }
    return payload;
  }

  return {
    get: (path: string, query?: FormParams) => request("GET", path, query),
    post: (path: string, params: FormParams, options?: WriteOptions) =>
      request("POST", path, params, options),
    // Stripe は DELETE の Idempotency-Key を使わないので、受けない。
    del: (path: string, params?: FormParams) => request("DELETE", path, params),
  };
}
