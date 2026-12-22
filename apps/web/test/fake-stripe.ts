type StripeRequest = { method: string; path: string; headers: Headers; body: string };

export function fakeStripe() {
  const subscriptions = new Map<string, object>();
  const customers = new Map<string, object>();
  const requests: StripeRequest[] = [];
  let hold: (() => Promise<void>) | undefined;
  let nextResponse: Response | undefined;

  const send: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const { pathname, search } = new URL(request.url);
    requests.push({
      method: request.method,
      path: pathname + search,
      headers: request.headers,
      body: await request.text(),
    });
    const [, , resource, id] = pathname.split("/");
    const records =
      resource === "subscriptions"
        ? subscriptions
        : resource === "customers"
          ? customers
          : undefined;
    const record = id && records?.get(id);
    const response =
      nextResponse ??
      (request.method === "GET" && record
        ? Response.json(record)
        : Response.json(
            { error: { type: "invalid_request_error", code: "resource_missing" } },
            { status: 404 },
          ));
    nextResponse = undefined;
    const wait = hold;
    hold = undefined;
    await wait?.();
    return response;
  };

  return {
    fetch: send,
    requests,
    subscriptions,
    customers,
    respondNext(response: Response) {
      nextResponse = response;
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
