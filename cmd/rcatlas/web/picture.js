// Atlas.picture(board, size) returns the map on the board as an SVG document. The document holds
// lines, boxes, and text with the colours of the current theme, and it contains the fonts that it uses.
(() => {
  const Atlas = (window.Atlas = window.Atlas || {});
  const escaped = (text) => String(text).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const tag = (name, props, inner = "") => `<${name}${Object.entries(props).filter(([, v]) => v !== "" && v !== undefined).map(([k, v]) => ` ${k}="${escaped(typeof v === "number" ? Math.round(v * 100) / 100 : v)}"`).join("")}${inner ? `>${inner}</${name}>` : "/>"}`;
  const pen = document.createElement("canvas").getContext("2d", { willReadFrequently: true });

  // Not every program that reads SVG knows the colour functions of CSS, so each colour becomes a hexadecimal value and an opacity.
  const colours = new Map();
  const colour = (value) => {
    if (!colours.has(value)) {
      pen.clearRect(0, 0, 1, 1);
      pen.fillStyle = value;
      pen.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
      colours.set(value, { hex: `#${[r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("")}`, alpha: a / 255 });
    }
    return colours.get(value);
  };
  const paint = (name, value) => { const { hex, alpha } = colour(value); return { [name]: hex, [`${name}-opacity`]: alpha < 1 ? alpha : "" }; };

  // The rules of the style sheets that declare the used fonts, each with the font as a data URI.
  const embedded = async (fonts) => {
    const plain = (name) => name.replace(/["']/g, "").trim(), rules = [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules].filter((r) => r instanceof CSSFontFaceRule).map((r) => ({ sheet, style: r.style })));
    const wanted = rules.filter(({ style }) => fonts.has(`${plain(style.getPropertyValue("font-family"))}|${style.getPropertyValue("font-weight") || 400}|${style.getPropertyValue("font-style") || "normal"}`));
    const read = async ({ sheet, style }) => {
      let [, url] = /url\(\s*["']?([^"')]+)/.exec(style.getPropertyValue("src"));
      if (!url.startsWith("data:")) {
        const answer = await fetch(new URL(url, sheet.href || document.baseURI));
        if (!answer.ok) throw new Error(`The font ${url} is not available`);
        const file = new FileReader(), done = new Promise((good, bad) => { file.onload = good; file.onerror = bad; });
        file.readAsDataURL(new Blob([await answer.arrayBuffer()], { type: "font/woff2" }));
        await done;
        url = file.result;
      }
      return `@font-face { font-family: "${plain(style.getPropertyValue("font-family"))}"; font-weight: ${style.getPropertyValue("font-weight") || 400}; font-style: ${style.getPropertyValue("font-style") || "normal"}; src: url(${url}) format("woff2"); }`;
    };
    return (await Promise.all(wanted.map(read))).join("\n");
  };

  // `size` holds the width, the height, and the title of the map. The document has no background. The board has no transform during the call.
  // The first part of the work reads the page and does not wait, so that the page can restore the board after the call.
  Atlas.picture = (board, { width, height, title }) => {
    const origin = board.getBoundingClientRect(), fonts = new Set();
    const place = (r) => ({ x: r.left - origin.left, y: r.top - origin.top, w: r.width, h: r.height });
    const box = ({ x, y, w, h }, grow, radius, props) => tag("rect", { x: x - grow, y: y - grow, width: w + 2 * grow, height: h + 2 * grow, rx: Math.max(0, Math.min(radius + grow, h / 2 + grow)), ...props });

    const text = (node, style) => {
      const all = node.data, start = all.length - all.trimStart().length, end = all.trimEnd().length;
      if (start >= end) return "";
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, end);
      const { x, y, w, h } = place(range.getBoundingClientRect()), family = style.fontFamily.split(",")[0].replace(/"/g, "");
      if (!w) return "";
      fonts.add(`${family}|${style.fontWeight}|${style.fontStyle}`);
      pen.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const m = pen.measureText("x"), up = m.fontBoundingBoxAscent, down = m.fontBoundingBoxDescent;
      return tag("text", { x, y: y + h * up / (up + down), "font-family": style.fontFamily.replace(/"/g, "'"), "font-size": parseFloat(style.fontSize), "font-weight": style.fontWeight === "400" ? "" : style.fontWeight, textLength: w, lengthAdjust: "spacingAndGlyphs", ...paint("fill", style.color) }, escaped(all.slice(start, end)));
    };
    const line = (n, at) => {
      const style = getComputedStyle(n), move = `translate(${Math.round(at.x * 100) / 100},${Math.round(at.y * 100) / 100})`, own = n.getAttribute("transform");
      if (n.classList.contains("head")) return tag("path", { d: n.getAttribute("d"), transform: own ? `${move} ${own}` : move, ...paint("fill", style.fill) });
      const dashes = style.strokeDasharray === "none" ? "" : style.strokeDasharray.replace(/px/g, "");
      return tag("path", { d: n.getAttribute("d"), transform: move, fill: "none", "stroke-width": parseFloat(style.strokeWidth), "stroke-linecap": style.strokeLinecap === "butt" ? "" : style.strokeLinecap, "stroke-dasharray": dashes, "stroke-dashoffset": dashes && parseFloat(style.strokeDashoffset) ? parseFloat(style.strokeDashoffset) : "", ...paint("stroke", style.stroke) });
    };
    const element = (n) => {
      if (n instanceof SVGElement) {
        const at = place(n.getBoundingClientRect());
        const label = n.getAttribute("aria-label");
        return tag("g", { class: n.getAttribute("class") }, (label ? tag("title", {}, escaped(label)) : "") + [...n.children].filter((g) => getComputedStyle(g).visibility !== "hidden").flatMap((g) => g.matches(".line") ? [g] : [...g.querySelectorAll(".line, .head")]).filter((p) => getComputedStyle(p).visibility !== "hidden").map((p) => line(p, at)).join(""));
      }
      const style = getComputedStyle(n), at = place(n.getBoundingClientRect()), radius = parseFloat(style.borderTopLeftRadius) || 0, out = [];
      const edge = parseFloat(style.borderTopWidth) || 0, under = parseFloat(style.borderBottomWidth) || 0, ring = /^(.+?) 0px 0px 0px ([\d.]+)px( inset)?$/.exec(style.boxShadow);
      if (colour(style.backgroundColor).alpha || edge) out.push(box(at, -edge / 2, radius, { ...(colour(style.backgroundColor).alpha ? paint("fill", style.backgroundColor) : { fill: "none" }), ...(edge ? { "stroke-width": edge, ...paint("stroke", style.borderTopColor) } : {}) }));
      if (ring) out.push(box(at, (ring[3] ? -1 : 1) * ring[2] / 2, radius, { fill: "none", "stroke-width": Number(ring[2]), ...paint("stroke", ring[1]) }));
      if (under && !edge) out.push(tag("path", { d: `M${at.x},${at.y + at.h - under / 2}h${at.w}`, "stroke-width": under, ...paint("stroke", style.borderBottomColor) }));
      const dot = getComputedStyle(n, "::before");
      if (n.classList.contains("title") && dot.display !== "none") out.push(tag("circle", { cx: at.x + parseFloat(dot.width) / 2, cy: at.y + at.h / 2, r: parseFloat(dot.width) / 2, ...paint("fill", dot.backgroundColor) }));
      for (const kid of n.childNodes) out.push(kid.nodeType === Node.TEXT_NODE ? text(kid, style) : element(kid));
      return n.dataset.module ? tag("g", { id: `module-${n.dataset.module}` }, out.join("")) : out.join("");
    };

    // The parts are in the order in which the page stacks them.
    const parts = [...board.children].map((n) => [Number(getComputedStyle(n).zIndex) || 0, n]).sort((a, b) => a[0] - b[0]).map(([, n]) => element(n)).join("\n");
    return embedded(fonts).then((rules) => `<?xml version="1.0" encoding="UTF-8"?>\n${tag("svg", { xmlns: "http://www.w3.org/2000/svg", width, height, viewBox: `0 0 ${width} ${height}` }, `\n<title>${escaped(title)}</title>\n<style>\n${rules}\n</style>\n${parts}\n`)}\n`);
  };
})();
