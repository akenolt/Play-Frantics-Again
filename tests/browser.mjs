// As much of a browser as a page needs to show its first screen. For everything else, it takes a real one.

import { Script } from 'node:vm';

/** Stands for everything that a test doesn't look at. */
export const anything = new Proxy(function () {}, {
  get: (_, name) => (name === Symbol.toPrimitive ? () => '' : name === Symbol.iterator ? function* () {} : anything),
  set: () => true,
  apply: () => anything,
  construct: () => anything,
});

class Node {
  remove() { this.parent.childNodes.splice(this.parent.childNodes.indexOf(this), 1); }
  replaceWith(node) { this.parent.childNodes[this.parent.childNodes.indexOf(this)] = Object.assign(node, { parent: this.parent }); }
}
class Text extends Node {
  constructor(text) { super(); this.nodeValue = text; }
  get textContent() { return this.nodeValue; }
}
class Element extends Node {
  childNodes = [];
  #attributes = new Map();
  constructor(name) { super(); this.localName = name; }
  get id() { return this.getAttribute('id') ?? ''; }
  get dataset() { return Object.fromEntries([...this.#attributes].filter(([name]) => name.startsWith('data-')).map(([name, value]) => [name.slice(5), value])); }
  get textContent() { return this.childNodes.map((node) => node.textContent).join(' '); }
  set textContent(text) { this.childNodes = []; this.append(new Text(text)); }
  get lastChild() { return this.childNodes.at(-1); }
  append(node) { this.childNodes.push(Object.assign(node, { parent: this })); }
  replaceChildren() { this.childNodes = []; }
  getAttributeNames() { return [...this.#attributes.keys()]; }
  getAttribute(name) { return this.#attributes.get(name) ?? null; }
  setAttribute(name, value) { this.#attributes.set(name, value); }
  removeAttribute(name) { this.#attributes.delete(name); }
  /** Only knows the names of elements, and IDs like "#name". */
  matches(what) { return what === this.localName || what === `#${this.id}`; }
  closest(what) { return this.matches(what) ? this : this.parent?.closest(what) ?? null; }
  querySelectorAll(what) { return this.childNodes.flatMap((node) => (node instanceof Element ? [...(node.matches(what) ? [node] : []), ...node.querySelectorAll(what)] : [])); }
  querySelector(what) { return this.querySelectorAll(what)[0] ?? null; }
  animate() {}
  blur() {}
}
class HTMLInputElement extends Element {}
class HTMLSelectElement extends Element {}
/** Shows something as soon as a test calls `onplaying`. */
class HTMLVideoElement extends Element { async play() {} }
const KINDS = { input: HTMLInputElement, select: HTMLSelectElement, video: HTMLVideoElement };

/** A canvas that only tells if it shows a photo or a drawing, and the first colour of the drawing. */
function canvas() {
  let content = '';
  const pen = new Proxy({}, {
    get: (_, name) => (name === 'drawImage' ? () => { content = 'a photo'; } : anything),
    set(_, name, value) {
      if (name === 'fillStyle') content ||= `a drawing in ${value}`;
      return true;
    },
  });
  return { getContext: () => pen, toDataURL: () => `data:image/jpeg;base64,${btoa(content)}` };
}

/** Opens a page. `stored` is the browser's memory. Everything in `more` is there for the script, too. */
export function openBrowser(page, { languages = ['en-US'], stored = {}, ...more } = {}) {
  const [, script] = /<script type="module">(.*?)<\/script>/s.exec(page);
  const main = new Element('main');
  main.textContent = 'This browser is too old';
  const parts = { main };
  const listeners = [];
  const addEventListener = (type, listener) => { listeners.push({ type, listener }); };
  const document = {
    title: '', documentElement: { lang: 'en' }, body: anything,
    getElementById: (id) => (parts[id] ??= new Element(id)),
    querySelector: (what) => Object.values(parts).map((part) => (part.matches(what) ? part : part.querySelector(what))).find(Boolean) ?? null,
    createElement: (name) => (name === 'canvas' ? canvas() : new (KINDS[name] ?? Element)(name)),
    createTextNode: (text) => new Text(text),
    addEventListener,
  };
  const localStorage = { getItem: (name) => stored[name] ?? null, setItem: (name, text) => { stored[name] = text; } };
  new Script(script).runInNewContext({
    document, navigator: { languages }, localStorage, location: { hash: '', protocol: 'http:', host: 'play.example.com', pathname: '/' }, performance, crypto, AbortSignal,
    Element, Text, HTMLInputElement, HTMLSelectElement, addEventListener, setInterval() {}, setTimeout() {}, ...more,
  });
  /** Something happens on the page. */
  const fire = (type, event = {}) => { for (const known of listeners) if (known.type === type) known.listener(event); };
  /** Somebody picks this from the list of languages. */
  const choose = (language) => fire('change', { target: Object.assign(new HTMLSelectElement('select'), { value: language }) });
  return { main, document, fire, choose };
}
