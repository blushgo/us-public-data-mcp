/**
 * Minimal dependency-free XML -> object parser covering the subset of
 * fast-xml-parser behaviour used by the SEC Form D / Form 4 parsers:
 *  - elements become objects keyed by tag name; repeated tags become arrays
 *    (plus any tag listed in forceArray)
 *  - text-only elements become strings (never coerced to numbers/booleans)
 *  - elements with attributes and text become { "@_attr": ..., "#text": ... } when keepAttributes
 *  - comments, processing instructions, DOCTYPE and CDATA are handled
 */

export interface MiniXmlOptions {
  keepAttributes?: boolean;
  forceArray?: string[];
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decode(s: string): string {
  if (!s.includes("&")) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, e: string) => {
    if (e[0] === "#") {
      const cp = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return String.fromCodePoint(cp); } catch { return m; }
    }
    return ENTITIES[e] ?? m;
  });
}

type Node = Record<string, any>;

export function parseXml(xml: string, opts: MiniXmlOptions = {}): Node {
  const force = new Set(opts.forceArray ?? []);
  const root: Node = {};
  const stack: { name: string; node: Node; text: string; attrs: Record<string, string> | null }[] = [
    { name: "#root", node: root, text: "", attrs: null },
  ];
  let i = 0;
  const n = xml.length;

  const addChild = (parent: Node, name: string, value: any) => {
    if (Object.prototype.hasOwnProperty.call(parent, name)) {
      const cur = parent[name];
      if (Array.isArray(cur)) cur.push(value);
      else parent[name] = [cur, value];
    } else {
      parent[name] = force.has(name) ? [value] : value;
    }
  };

  while (i < n) {
    const lt = xml.indexOf("<", i);
    const top = stack[stack.length - 1];
    if (lt === -1) { top.text += decode(xml.slice(i)); break; }
    if (lt > i) top.text += decode(xml.slice(i, lt));
    if (xml.startsWith("<!--", lt)) { const e = xml.indexOf("-->", lt + 4); i = e === -1 ? n : e + 3; continue; }
    if (xml.startsWith("<![CDATA[", lt)) {
      const e = xml.indexOf("]]>", lt + 9);
      top.text += xml.slice(lt + 9, e === -1 ? n : e);
      i = e === -1 ? n : e + 3;
      continue;
    }
    if (xml.startsWith("<?", lt)) { const e = xml.indexOf("?>", lt + 2); i = e === -1 ? n : e + 2; continue; }
    if (xml.startsWith("<!", lt)) {
      // DOCTYPE (may contain an internal subset in brackets)
      let e = xml.indexOf(">", lt);
      const b = xml.indexOf("[", lt);
      if (b !== -1 && b < e) { const eb = xml.indexOf("]", b); e = xml.indexOf(">", eb); }
      i = e === -1 ? n : e + 1;
      continue;
    }
    const gt = xml.indexOf(">", lt);
    if (gt === -1) break;
    const inner = xml.slice(lt + 1, gt).trim();
    i = gt + 1;
    if (inner.startsWith("/")) {
      const frame = stack.pop()!;
      if (stack.length === 0) { stack.push(frame); continue; }
      const parent = stack[stack.length - 1];
      const text = frame.text.trim();
      let value: any;
      const hasAttrs = frame.attrs && Object.keys(frame.attrs).length > 0;
      const hasChildren = Object.keys(frame.node).length > 0;
      if (!hasChildren && !hasAttrs) value = text;
      else {
        value = frame.node;
        if (hasAttrs) for (const [k, v] of Object.entries(frame.attrs!)) value["@_" + k] = v;
        if (text) value["#text"] = text;
      }
      addChild(parent.node, frame.name, value);
      continue;
    }
    const selfClosing = inner.endsWith("/");
    const body = selfClosing ? inner.slice(0, -1).trim() : inner;
    const m = body.match(/^([^\s/>]+)/);
    if (!m) continue;
    const name = m[1];
    let attrs: Record<string, string> | null = null;
    if (opts.keepAttributes && body.length > name.length) {
      attrs = {};
      const re = /([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
      let a: RegExpExecArray | null;
      const rest = body.slice(name.length);
      while ((a = re.exec(rest))) attrs[a[1]] = decode(a[3] ?? a[4] ?? "");
    }
    if (selfClosing) {
      let value: any = "";
      if (attrs && Object.keys(attrs).length) { value = {}; for (const [k, v] of Object.entries(attrs)) value["@_" + k] = v; }
      else if (force.has(name)) value = "";
      addChild(top.node, name, value);
    } else {
      stack.push({ name, node: {}, text: "", attrs });
    }
  }
  return root;
}
