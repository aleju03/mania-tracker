// Turning a mounted DOM subtree into pixels, for the parts of an export that
// are HTML rather than canvas (the score screens).
//
// The subtree is serialized into an SVG foreignObject with every font, image
// and style rule it uses inlined, since an SVG drawn as an image can load
// nothing from outside itself.

type Size = { width: number; height: number };

const SVG_NS = "http://www.w3.org/2000/svg";

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("Couldn't read an asset."));
    reader.readAsDataURL(blob);
  });
}

async function loadImage(url: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}

function svgUrl(svg: string): string {
  // A data: URL on purpose: Chrome taints a canvas that draws a foreignObject
  // SVG from a blob: URL.
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** Stands in for an image that cannot be read, so no broken-image icon is drawn. */
const BLANK_IMAGE = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

/**
 * The same picture no larger than it is drawn: every frame carries its own
 * copy of every image, so a 1 MB profile cover behind a panel adds up.
 */
async function fitBlob(blob: Blob, box: Size | undefined): Promise<Blob> {
  if (!box || blob.size < 30_000 || !/^image\/(?:png|jpe?g|webp)/.test(blob.type)) return blob;
  const bitmap = await createImageBitmap(blob);
  try {
    const scale = Math.max(box.width / bitmap.width, box.height / bitmap.height);
    if (!(scale > 0) || scale > 0.7) return blob;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return blob;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve) => canvas.toBlob((small) => resolve(small ?? blob), "image/webp", 0.92));
  } finally {
    bitmap.close();
  }
}

let support: Promise<boolean> | null = null;

/** Safari taints the canvas on any foreignObject, so it is asked, not assumed. */
export function supportsDomRaster(): Promise<boolean> {
  support ??= (async () => {
    try {
      const svg = `<svg xmlns="${SVG_NS}" width="4" height="4"><foreignObject width="4" height="4"><div xmlns="http://www.w3.org/1999/xhtml" style="width:4px;height:4px;background:#f00"></div></foreignObject></svg>`;
      const canvas = document.createElement("canvas");
      canvas.width = 4;
      canvas.height = 4;
      const ctx = canvas.getContext("2d");
      if (!ctx) return false;
      ctx.drawImage(await loadImage(svgUrl(svg)), 0, 0);
      return ctx.getImageData(1, 1, 1, 1).data[0] > 200;
    } catch {
      return false;
    }
  })();
  return support;
}

function matchesWithin(root: Element, selector: string): boolean {
  try {
    return root.matches(selector) || root.querySelector(selector) !== null;
  } catch {
    return false;
  }
}

function usedRules(rules: CSSRuleList, root: Element): string {
  let css = "";
  for (const rule of rules) {
    if (rule instanceof CSSStyleRule) {
      if (/:root\b/.test(rule.selectorText)) css += `:root{${rule.style.cssText}}\n`;
      else if (matchesWithin(root, rule.selectorText)) css += `${rule.cssText}\n`;
    } else if (rule instanceof CSSMediaRule) {
      if (window.matchMedia(rule.conditionText).matches) css += usedRules(rule.cssRules, root);
    } else if (rule instanceof CSSSupportsRule) {
      if (CSS.supports(rule.conditionText)) css += usedRules(rule.cssRules, root);
    } else if (typeof CSSLayerBlockRule !== "undefined" && rule instanceof CSSLayerBlockRule) {
      css += `@layer ${rule.name}{${usedRules(rule.cssRules, root)}}\n`;
    } else if (typeof CSSLayerStatementRule !== "undefined" && rule instanceof CSSLayerStatementRule) {
      css += `${rule.cssText}\n`;
    }
  }
  return css;
}

const familyName = (value: string) => value.trim().replace(/^["']|["']$/g, "");

/** Draws one DOM subtree, again and again as it changes. */
export class DomRasterizer {
  private readonly assets = new Map<string, Promise<string>>();
  /** Largest box each `<img>` fills, in output pixels. */
  private readonly boxes = new Map<string, Size>();
  private css = "";

  private constructor(
    private readonly root: HTMLElement,
    private readonly viewport: Size,
    private readonly output: Size,
    private readonly readableUrl: (url: string) => string,
  ) {}

  /**
   * `root` must be in the document, showing every kind of element it ever will.
   * `readableUrl` turns a URL the page can only show into one it can read.
   */
  static async create(root: HTMLElement, viewport: Size, output: Size, readableUrl: (url: string) => string): Promise<DomRasterizer> {
    const raster = new DomRasterizer(root, viewport, output, readableUrl);
    raster.measureImages();
    raster.css = await raster.inlineUrls(raster.collectCss());
    return raster;
  }

  private measureImages(): void {
    const scale = this.output.width / this.viewport.width;
    for (const image of this.root.querySelectorAll("img")) {
      const rect = image.getBoundingClientRect();
      const known = this.boxes.get(image.src);
      this.boxes.set(image.src, {
        width: Math.max(known?.width ?? 0, rect.width * scale),
        height: Math.max(known?.height ?? 0, rect.height * scale),
      });
    }
  }

  private collectCss(): string {
    const families = new Set<string>();
    for (const element of [this.root, ...this.root.querySelectorAll("*")]) {
      for (const family of getComputedStyle(element).fontFamily.split(",")) families.add(familyName(family));
    }
    let css = "";
    for (const sheet of document.styleSheets) {
      let rules: CSSRuleList;
      try {
        rules = sheet.cssRules;
      } catch {
        // Another origin's stylesheet (a browser extension's, usually).
        continue;
      }
      for (const rule of rules) {
        if (!(rule instanceof CSSFontFaceRule)) continue;
        if (!families.has(familyName(rule.style.getPropertyValue("font-family")))) continue;
        if (!this.fontIsLoaded(rule)) continue;
        css += `${this.absoluteUrls(rule.cssText, sheet.href)}\n`;
      }
      css += this.absoluteUrls(usedRules(rules, this.root), sheet.href);
    }
    return css;
  }

  // A face the page never had to load is one nothing on screen uses.
  private fontIsLoaded(rule: CSSFontFaceRule): boolean {
    const family = familyName(rule.style.getPropertyValue("font-family"));
    const weight = rule.style.getPropertyValue("font-weight") || "normal";
    const range = rule.style.getPropertyValue("unicode-range");
    for (const face of document.fonts) {
      if (familyName(face.family) !== family || face.status !== "loaded") continue;
      if (face.weight === weight && (!range || face.unicodeRange.toLowerCase() === range.toLowerCase())) return true;
    }
    return false;
  }

  private absoluteUrls(css: string, base: string | null): string {
    return css.replace(/url\((["']?)([^"')]+)\1\)/g, (match, _quote, url: string) =>
      /^(?:data:|#)/.test(url) ? match : `url("${new URL(url, base ?? document.baseURI).href}")`);
  }

  private asset(url: string): Promise<string> {
    let pending = this.assets.get(url);
    if (!pending) {
      // An image that cannot be read is left out, as it would be on the page.
      pending = fetch(this.readableUrl(url))
        .then((response) => (response.ok ? response.blob() : Promise.reject(new Error(String(response.status)))))
        .then((blob) => fitBlob(blob, this.boxes.get(url)))
        .then(blobToDataUrl)
        .catch(() => BLANK_IMAGE);
      this.assets.set(url, pending);
    }
    return pending;
  }

  /** Replaces every outside `url()` and `src` in serialized markup or CSS. */
  private async inlineUrls(text: string): Promise<string> {
    const pattern = /url\((&quot;|["']?)([^"')&]+(?:&amp;[^"')&]+)*)\1\)|\ssrc="([^"]+)"/g;
    const found = new Map<string, string>();
    for (const match of text.matchAll(pattern)) {
      const raw = match[2] ?? match[3];
      if (raw && !/^(?:data:|#)/.test(raw)) found.set(raw, "");
    }
    await Promise.all([...found.keys()].map(async (raw) => {
      found.set(raw, await this.asset(new URL(raw.replaceAll("&amp;", "&"), document.baseURI).href));
    }));
    return text.replace(pattern, (match, quote: string | undefined, url: string | undefined, src: string | undefined) => {
      const data = found.get(url ?? src ?? "");
      if (data == null) return match;
      return src != null ? ` src="${data}"` : `url(${quote}${data}${quote})`;
    });
  }

  async render(): Promise<HTMLImageElement> {
    const markup = await this.inlineUrls(new XMLSerializer().serializeToString(this.root));
    const { width, height } = this.viewport;
    return loadImage(svgUrl(
      `<svg xmlns="${SVG_NS}" width="${this.output.width}" height="${this.output.height}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none">`
      + `<style><![CDATA[${this.css}]]></style>`
      + `<foreignObject x="0" y="0" width="${width}" height="${height}">${markup}</foreignObject></svg>`,
    ));
  }
}
