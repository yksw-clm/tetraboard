import { installClientErrors } from "./capture";

installClientErrors(window, {
  route: window["__tbRoute"] || "",
  // フォームを送った結果のページを開き直すと、もう一度送ってしまう（ADR 0213）。
  reload: !window["__tbNoReload"],
});
