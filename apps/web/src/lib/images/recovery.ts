// 盤や駒の絵（SVG の <image>）が読めなかったとき、隠して、URL ごとに 1 本だけ読み直す（ADR 0218）。
//
// 失敗した <image> には印（data-image-failed）を付けて隠す。読み直しは new Image() で同じ URL を読み、
// 読めたら印のある <image> に同じ href を入れ直す（メモリのキャッシュから出るので要求は増えない）。
// 印は DOM に置くので、駒が動いて消えた <image> は数え直しのときに自然に外れる。
// 正常なときにするのは、error と load を聞くことと、取り付けたときの decode() だけにする。

export type ImageTrouble = "none" | "loading" | "failed";

type Box = {
  container: Element;
  delays: readonly number[];
  onChange?: (trouble: ImageTrouble) => void;
  optional?: (image: Element) => boolean;
  trouble: ImageTrouble;
  observer?: MutationObserver;
};
/**
 * URL ごとの読み直し。timer も probing も restoring もなければ、あきらめている。
 * restoring は、読めたあと <image> に入れ直して load を待っている間。
 */
type Retry = {
  delays: readonly number[];
  attempts: number;
  timer?: number;
  probing?: boolean;
  restoring?: boolean;
};

const failed = "data-image-failed";
const boxes = new Set<Box>();
const retries = new Map<string, Retry>();

const urlOf = (image: Element) => new URL(image.getAttribute("href") ?? "", document.baseURI).href;
const gaveUp = (retry: Retry) => retry.timer === undefined && !retry.probing && !retry.restoring;

function failedImages(url?: string) {
  const images: SVGImageElement[] = [];
  for (const { container } of boxes) {
    for (const image of container.querySelectorAll<SVGImageElement>(`image[${failed}]`)) {
      if (url === undefined || urlOf(image) === url) images.push(image);
    }
  }
  return images;
}

function hide(image: SVGImageElement, url: string, delays: readonly number[]) {
  image.style.visibility = "hidden";
  image.setAttribute(failed, "");
  let retry = retries.get(url);
  if (!retry) retries.set(url, (retry = { delays, attempts: 0 }));
  // 入れ直した絵がまた失敗したときは、予算を戻さずに続ける（止まらない輪にしない）。
  if (retry.restoring) retry.restoring = false;
  if (gaveUp(retry)) schedule(url, retry);
}

function schedule(url: string, retry: Retry) {
  const delay = retry.delays[retry.attempts++];
  if (delay !== undefined) retry.timer = window.setTimeout(() => probe(url, retry), delay);
}

function probe(url: string, retry: Retry) {
  retry.timer = undefined;
  // 隠している絵がもうなければ（駒が動いた、着せ替えた）、読み直さない。
  if (failedImages(url).length === 0) return forget(url);
  retry.probing = true;
  report();
  const image = new Image();
  image.addEventListener("load", () => {
    retry.probing = false;
    retry.restoring = true;
    // 予算は、入れ直した <image> がすべて読めて、記録を消すときに戻る。
    for (const target of failedImages(url))
      target.setAttribute("href", target.getAttribute("href")!);
  });
  image.addEventListener("error", () => {
    retry.probing = false;
    schedule(url, retry);
    report();
  });
  image.src = url;
}

function forget(url: string) {
  window.clearTimeout(retries.get(url)?.timer);
  retries.delete(url);
  report();
}

/** 箱ごとに、必要な絵（optional でないもの）の状態を数え直す。失敗の間だけ DOM の変化を見る。 */
function report() {
  for (const box of boxes) {
    let next: ImageTrouble = "none";
    for (const image of box.container.querySelectorAll(`image[${failed}]`)) {
      const retry = retries.get(urlOf(image));
      if (!retry || box.optional?.(image)) continue;
      next = gaveUp(retry) ? "failed" : "loading";
      if (next === "failed") break;
    }
    const watching = box.container.querySelector(`image[${failed}]`) !== null;
    if (watching && !box.observer) {
      box.observer = new MutationObserver(report);
      box.observer.observe(box.container, { subtree: true, childList: true });
    } else if (!watching) {
      box.observer?.disconnect();
      box.observer = undefined;
    }
    if (next !== box.trouble) box.onChange?.((box.trouble = next));
  }
}

/** あきらめた URL を、それぞれ 1 回だけ読み直す（ボタン、オンラインに戻ったとき、画面に戻ったとき）。 */
export function retryFailedImages(): void {
  for (const [url, retry] of retries) if (gaveUp(retry)) probe(url, retry);
}

/**
 * decode() が拒否したとき。WebKit は、絵が読めていてもメモリの事情や裏のページで拒否することがあるので、
 * 拒否だけでは隠さない。待たずに new Image() で 1 回読み、読めたら隠さずに href を入れ直すだけにする
 * （本当に失敗していた絵はこれで戻り、読めていた絵はメモリのキャッシュから出る）。読めなければ隠して読み直す。
 */
function recheck(box: Box, url: string) {
  const targets = () =>
    [...box.container.querySelectorAll<SVGImageElement>("image")].filter(
      (image) => image.isConnected && !image.hasAttribute(failed) && urlOf(image) === url,
    );
  // 読み込み中に失敗した絵は、error も届く。その処理（隠して読み直す）が先に済むよう、1 タスク待ってから確かめる。
  window.setTimeout(() => {
    if (!boxes.has(box) || targets().length === 0) return;
    const image = new Image();
    image.addEventListener("load", () => {
      for (const target of targets()) target.setAttribute("href", target.getAttribute("href")!);
    });
    image.addEventListener("error", () => {
      if (!boxes.has(box)) return;
      for (const target of targets()) hide(target, url, box.delays);
      report();
    });
    image.src = url;
  });
}

function onLoad({ target }: Event) {
  if (!(target instanceof SVGImageElement) || !target.hasAttribute(failed)) return;
  target.style.removeProperty("visibility");
  target.removeAttribute(failed);
  const url = urlOf(target);
  if (failedImages(url).length === 0) forget(url);
  else report();
}

function onVisible() {
  if (document.visibilityState === "visible") retryFailedImages();
}

export function recoverImages({
  delays = [1000, 3000, 8000],
  onChange,
  optional,
}: {
  delays?: readonly number[];
  /** 箱の中の必要な絵の状態が変わったとき。 */
  onChange?: (trouble: ImageTrouble) => void;
  /** 読めなくても困らない絵（盤の絵など）。隠して読み直すが、onChange の状態には数えない。 */
  optional?: (image: Element) => boolean;
} = {}) {
  return (container: Element) => {
    const box: Box = { container, delays, onChange, optional, trouble: "none" };
    if (boxes.size === 0) {
      window.addEventListener("online", retryFailedImages);
      document.addEventListener("visibilitychange", onVisible);
    }
    boxes.add(box);
    // error と load は浮き上がらないので、捕捉の段階で聞く。アバターの <img> は Avatar が扱う。
    const onError = ({ target }: Event) => {
      if (target instanceof SVGImageElement && target.isConnected) {
        hide(target, urlOf(target), delays);
        report();
      }
    };
    container.addEventListener("error", onError, true);
    container.addEventListener("load", onLoad, true);
    // 取り付ける前（hydration の前や、後から読むまでの間）に失敗した絵は error を聞き逃すので、
    // URL ごとに 1 つ decode() で確かめる。読めた絵と読み込み中の絵では、要求は増えない。
    // decode() のないブラウザでは、この確かめだけを飛ばす。
    const checked = new Set<string>();
    for (const image of container.querySelectorAll("image")) {
      const url = urlOf(image);
      // TypeScript の DOM の型には、SVG の decode() がまだない。
      const { decode } = image as SVGImageElement & { decode?: () => Promise<void> };
      if (checked.has(url) || typeof decode !== "function") continue;
      checked.add(url);
      decode.call(image).catch(() => recheck(box, url));
    }
    return () => {
      container.removeEventListener("error", onError, true);
      container.removeEventListener("load", onLoad, true);
      box.observer?.disconnect();
      boxes.delete(box);
      if (boxes.size === 0) {
        window.removeEventListener("online", retryFailedImages);
        document.removeEventListener("visibilitychange", onVisible);
      }
    };
  };
}
