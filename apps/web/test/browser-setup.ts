// 画面の部品のテストでは D1 がないので、ルームの画面が名前を引く API（ADR 0062）に空の答えを返す。
// 引けなかった名前は、未設定の名前の形で出る。fetch を差し替えるテストは、この上から差し替える。
const realFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (new URL(url, location.href).pathname === "/api/players") {
    return Promise.resolve(Response.json({}));
  }
  return realFetch(input, init);
};
