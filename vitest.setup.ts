// Component tests only (jsdom); the node ones skip all of it.
if (typeof document !== "undefined") {
  const { configure } = await import("@testing-library/react");
  // The default second is too short on a busy machine. Only a test that is
  // going to fail waits this long.
  configure({ asyncUtilTimeout: 10_000 });
  answerDisplayAndVisibilityCheaply();
}

// getByRole reads `display` and `visibility` for every element it considers,
// and jsdom resolves the element's whole style (each border colour included)
// for each read: 60% of the slowest component test. With no stylesheet on the
// page, both come from inline styles, the hidden attribute and the tag, so
// they are answered from those. Any other property, and any page with a
// stylesheet, still goes to jsdom.
function answerDisplayAndVisibilityCheaply(): void {
  const view = document.defaultView!;
  const real = view.getComputedStyle.bind(view);
  const tagDisplay = new Map<string, string>();

  const display = (element: HTMLElement): string => {
    if (element.style?.display) return element.style.display;
    if (element.hasAttribute("hidden")) return "none";
    const tag = element.localName;
    let value = tagDisplay.get(tag);
    if (value === undefined) {
      value = real(document.createElement(tag)).display;
      tagDisplay.set(tag, value);
    }
    return value;
  };
  const visibility = (element: Element): string => {
    for (let node: Element | null = element; node; node = node.parentElement) {
      const own = (node as HTMLElement).style?.visibility;
      if (own && own !== "inherit") return own;
    }
    return "visible";
  };

  const cheap = (element: Element, pseudo?: string | null): CSSStyleDeclaration => {
    if (pseudo || document.styleSheets.length > 0 || !(element instanceof view.HTMLElement)) return real(element, pseudo);
    let full: CSSStyleDeclaration | undefined;
    return new Proxy({} as CSSStyleDeclaration, {
      get(_target, key) {
        if (key === "display") return display(element);
        if (key === "visibility") return visibility(element);
        if (key === "getPropertyValue") {
          return (name: string) => (name === "display" ? display(element) : name === "visibility" ? visibility(element) : (full ??= real(element)).getPropertyValue(name));
        }
        full ??= real(element);
        const value = Reflect.get(full, key, full) as unknown;
        return typeof value === "function" ? value.bind(full) : value;
      },
    });
  };
  view.getComputedStyle = cheap;
  globalThis.getComputedStyle = cheap;
}

export {};
