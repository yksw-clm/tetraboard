type StripeRequest = { method: string; path: string; headers: Headers; body: string };

function live(row: object | undefined) {
  return row !== undefined && !(row as { deleted?: boolean }).deleted;
}

export function fakeStripe() {
  const schedules = new Map<string, object>();
  const subscriptions = new Map<string, object>();
  const customers = new Map<string, object>();
  const invoices = new Map<string, object>();
  const sessions = new Map<string, object>();
  const refunds = new Set<string>();
  const createdCustomers = new Map<string, string>();
  const requests: StripeRequest[] = [];
  let hold: (() => Promise<void>) | undefined;
  let nextResponse: { response: Response; path?: string } | undefined;

  function reply({ method, headers, body }: StripeRequest, url: URL): Response {
    const path = url.pathname;
    const id = path.split("/").at(-1)!;
    if (nextResponse && (!nextResponse.path || nextResponse.path === path)) {
      const { response } = nextResponse;
      nextResponse = undefined;
      return response;
    }
    if (method === "GET") {
      if (path === "/v1/checkout/sessions") {
        const customer = url.searchParams.get("customer");
        const status = url.searchParams.get("status");
        if (customer && !customers.has(customer)) {
          return Response.json(
            { error: { type: "invalid_request_error", code: "resource_missing" } },
            { status: 404 },
          );
        }
        const rows = [...sessions.values()].filter((row) => {
          const session = row as { customer?: string; status?: string };
          return session.customer === customer && (!status || session.status === status);
        });
        return Response.json({ data: rows, has_more: false });
      }
      if (path === "/v1/subscriptions") {
        const customer = url.searchParams.get("customer");
        const rows = [...subscriptions.entries()].filter(
          ([, row]) => (row as { customer?: string }).customer === customer,
        );
        const after = url.searchParams.get("starting_after");
        const start =
          after === null ? 0 : rows.findIndex(([subscriptionId]) => subscriptionId === after) + 1;
        const end = start + Number(url.searchParams.get("limit") ?? 10);
        return Response.json({
          data: rows.slice(start, end).map(([, row]) => row),
          has_more: rows.length > end,
        });
      }
      const records = path.startsWith("/v1/subscriptions/")
        ? subscriptions
        : path.startsWith("/v1/subscription_schedules/")
          ? schedules
          : path.startsWith("/v1/customers/")
            ? customers
            : path.startsWith("/v1/invoices/")
              ? invoices
              : sessions;
      const row = records.get(id);
      if (row) return Response.json(row);
    }
    if (method === "DELETE" && path.startsWith("/v1/customers/") && live(customers.get(id))) {
      // Stripe は顧客を消すと、その顧客の契約をすぐに止める。消した顧客は deleted: true で返す。
      customers.set(id, { id, deleted: true });
      for (const [subscriptionId, row] of subscriptions) {
        const subscription = row as { customer?: string; status?: string };
        if (subscription.customer === id && subscription.status !== "canceled") {
          subscriptions.set(subscriptionId, { ...row, status: "canceled", ended_at: 1 });
        }
      }
      return Response.json({ id, deleted: true });
    }
    if (method === "DELETE" && path.startsWith("/v1/subscriptions/")) {
      const row = subscriptions.get(id) as { status?: string } | undefined;
      if (row?.status === "canceled")
        return Response.json({ error: { type: "invalid_request_error" } }, { status: 400 });
      if (row) {
        const canceled = { ...row, status: "canceled" };
        subscriptions.set(id, canceled);
        return Response.json(canceled);
      }
    }
    if (method === "POST") {
      const key = headers.get("Idempotency-Key");
      const params = new URLSearchParams(body);
      if (path === "/v1/customers" && key) {
        const customer = createdCustomers.get(key) ?? `cus_fake${createdCustomers.size + 1}`;
        createdCustomers.set(key, customer);
        const created = { id: customer, preferred_locales: params.getAll("preferred_locales[]") };
        customers.set(customer, created);
        return Response.json(created);
      }
      if (path.startsWith("/v1/customers/") && live(customers.get(id))) {
        const updated = {
          ...customers.get(id),
          preferred_locales: params.getAll("preferred_locales[]"),
        };
        customers.set(id, updated);
        return Response.json(updated);
      }
      if (path === "/v1/checkout/sessions") {
        return Response.json({
          id: "cs_test_created",
          url: "https://checkout.stripe.com/c/pay/fake",
          amount_total: params.get("line_items[0][price]") === "price_year" ? 4800 : 480,
          currency: "jpy",
        });
      }
      if (path === "/v1/checkout/sessions/cs_test_created/expire") {
        return Response.json({ id: "cs_test_created", status: "expired" });
      }
      const expiring = /^\/v1\/checkout\/sessions\/([^/]+)\/expire$/.exec(path)?.[1];
      const session = expiring ? (sessions.get(expiring) as { status?: string }) : undefined;
      if (expiring && session?.status === "open") {
        const expired = { ...session, status: "expired" };
        sessions.set(expiring, expired);
        return Response.json(expired);
      }
      if (path === "/v1/billing_portal/sessions") {
        return Response.json({ url: "https://billing.stripe.com/p/session/fake" });
      }
      if (path === "/v1/refunds" && key && params.get("payment_intent")) {
        refunds.add(key);
        return Response.json({ id: "re_fake" });
      }
    }
    return Response.json(
      { error: { type: "invalid_request_error", code: "resource_missing" } },
      { status: 404 },
    );
  }

  const send: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const recorded = {
      method: request.method,
      path: url.pathname + url.search,
      headers: request.headers,
      body: await request.text(),
    };
    requests.push(recorded);
    const response = reply(recorded, url);
    const wait = hold;
    hold = undefined;
    await wait?.();
    return response;
  };

  return {
    fetch: send,
    requests,
    subscriptions,
    schedules,
    customers,
    invoices,
    sessions,
    refunds,
    respondNext(response: Response, path?: string) {
      nextResponse = { response, path };
    },
    holdNext() {
      const { promise: started, resolve: markStarted } = Promise.withResolvers<void>();
      const { promise: held, resolve: release } = Promise.withResolvers<void>();
      hold = () => {
        markStarted();
        return held;
      };
      return { started, release };
    },
  };
}
