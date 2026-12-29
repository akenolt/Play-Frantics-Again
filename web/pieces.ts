// A very small way to describe what the page shows. Screens return pieces, and `patch` makes the page look like them.

/** A text, or an element with what is inside it. */
export type Piece = string | { readonly tag: string; readonly attributes: Readonly<Record<string, string>>; readonly pieces: readonly Piece[] };

/** Describes an element. Attributes that are false are left out. */
export function piece(tag: string, attributes: Readonly<Record<string, string | number | boolean>> = {}, ...pieces: readonly Piece[]): Piece {
  const kept = Object.entries(attributes).filter(([, value]) => value !== false).map(([name, value]) => [name, value === true ? '' : String(value)]);
  return { tag, attributes: Object.fromEntries(kept), pieces };
}

/** Changes only what is different. Everything else stays, so that no tap gets lost when something else changes at the same time. */
export function patch(parent: Element, pieces: readonly Piece[]): void {
  for (const [i, wanted] of pieces.entries()) {
    const old = parent.childNodes[i];
    let node: ChildNode;
    if (typeof wanted === 'string') {
      node = old instanceof Text ? old : document.createTextNode('');
      if (node.nodeValue !== wanted) node.nodeValue = wanted;
    } else {
      const element = old instanceof Element && old.localName === wanted.tag ? old : document.createElement(wanted.tag);
      for (const name of element.getAttributeNames()) if (!Object.hasOwn(wanted.attributes, name)) element.removeAttribute(name);
      for (const [name, value] of Object.entries(wanted.attributes)) if (element.getAttribute(name) !== value) element.setAttribute(name, value);
      patch(element, wanted.pieces);
      node = element;
    }
    if (!old) parent.append(node);
    else if (old !== node) old.replaceWith(node);
  }
  while (parent.childNodes.length > pieces.length) parent.lastChild!.remove();
}
