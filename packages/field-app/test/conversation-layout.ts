// HR-V5 — the shared conversation view draws only the rows its window reaches, measured by the scroller's box (its
// `offsetHeight`, as the view's virtualizer reads it) and each row's. The test DOM lays nothing out, so every box is 0
// and the window reaches no row. This gives the view's scroller a box (2000 tall, as wide as the thread's column) and
// every other element a row's height, for a test's life; it answers the restore.

const SCROLLER = "tr-conv__scroll";

function sizeOf(element: Element): { width: number; height: number } {
  const scroller = element instanceof HTMLElement && element.classList.contains(SCROLLER);
  return { width: 640, height: scroller ? 2000 : 40 };
}

export function standConversationLayout(): () => void {
  const real = Element.prototype.getBoundingClientRect;
  const proto = HTMLElement.prototype;
  const realWidth = Object.getOwnPropertyDescriptor(proto, "offsetWidth");
  const realHeight = Object.getOwnPropertyDescriptor(proto, "offsetHeight");
  Element.prototype.getBoundingClientRect = function rect(this: Element): DOMRect {
    const { width, height } = sizeOf(this);
    return {
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      width,
      height,
      right: width,
      bottom: height,
      toJSON: () => ({}),
    } as DOMRect;
  };
  Object.defineProperty(proto, "offsetWidth", {
    configurable: true,
    get(this: HTMLElement) {
      return sizeOf(this).width;
    },
  });
  Object.defineProperty(proto, "offsetHeight", {
    configurable: true,
    get(this: HTMLElement) {
      return sizeOf(this).height;
    },
  });
  return () => {
    Element.prototype.getBoundingClientRect = real;
    if (realWidth === undefined) delete (proto as { offsetWidth?: number }).offsetWidth;
    else Object.defineProperty(proto, "offsetWidth", realWidth);
    if (realHeight === undefined) delete (proto as { offsetHeight?: number }).offsetHeight;
    else Object.defineProperty(proto, "offsetHeight", realHeight);
  };
}
