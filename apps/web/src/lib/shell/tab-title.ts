let active: ReturnType<typeof overrideTabTitle> | undefined;

/** タブの名前を上書きする。base は <svelte:head> が付けた元の名前。 */
export function overrideTabTitle(render: (base: string) => string): {
  update(render: (base: string) => string): void;
  clear(): void;
} {
  active?.clear();
  let base = document.title;
  let shown = base;

  function apply() {
    if (active !== override) return;
    if (document.title !== shown) base = document.title;
    shown = render(base);
    if (document.title !== shown) document.title = shown;
  }

  const observer = new MutationObserver(apply);
  const override = {
    update(next: typeof render) {
      render = next;
      apply();
    },
    clear() {
      if (active !== override) return;
      active = undefined;
      observer.disconnect();
      if (document.title === shown && shown !== base) document.title = base;
    },
  };
  active = override;
  observer.observe(document.head, { childList: true, subtree: true, characterData: true });
  apply();
  return override;
}
