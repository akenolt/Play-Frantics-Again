// Puts the page for the phones together. It's a single file, so it works the same from the relay and from any web server, no matter at which
// address. A web server also gets a small file that keeps a copy of the page on the phones. The page for the relay's own screen is made in
// the same way, but it only ever comes from the relay.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { TEXTS } from '../web/language.ts';

const ROOT = new URL('../', import.meta.url);
/** What page and relay have to agree on. */
export const AGREEMENT = ['relay/messages.ts', 'relay/invitation.ts', 'relay/channels.ts'];
const IMPORT = /^import \{([^}]*)\} from '(\.[^']+)';$/gm;
const EXPORT = /^export (?=(?:async )?(?:function|class|const) (\w+))/gm;
/** Some web servers send rules like these with every page. The page has its own. Without "microphone", an iPhone on silent doesn't ring. */
const RULES = /(default|script|style|img|media|worker)-src|sandbox|webrtc|accelerometer|gyroscope|wake-lock|camera|microphone/;

const read = (path: string): string => readFileSync(new URL(path, ROOT), 'utf8');
const sha256 = (text: string): Buffer => createHash('sha256').update(text).digest();

/** Changes whenever page and relay may no longer understand each other. */
export const version = (): number => sha256(AGREEMENT.map(read).join('')).readUInt16BE();

/** The page for the phones. It also starts the keeper. */
export const buildPage = (): string => assemble('web/index.html', 'web/page.ts', ['web/style.css'], "worker-src 'self'; connect-src 'self' ws:");

/** The file that keeps a copy of the page on the phones. On a web server, the page looks for it next to itself, under this name. */
export const KEEPER = 'keeper.js';
export const buildKeeper = (): string => bundle('web/keeper.ts');

/** The page for the relay's own screen, see relay/board.ts. */
export const buildBoard = (): string => assemble('web/board.html', 'web/board.ts', ['web/style.css', 'web/board.css'], "connect-src 'self'");

/**
 * Makes a single file out of a page, its script and its styles. The browser runs only this script, and loads nothing from anywhere else.
 * `more` says which connections it may open. This can also make a page of your own that should look like ours.
 */
export function assemble(html: string, start: string, sheets: readonly string[], more: string): string {
  const [style, script] = [sheets.map(read).join('\n'), bundle(start)].map((code) => `\n${code}`) as [string, string];
  const [styleOnly, scriptOnly] = [style, script].map((code) => `'sha256-${sha256(code).toString('base64')}'`);
  const parts = {
    POLICY: `default-src 'none'; script-src ${scriptOnly}; style-src ${styleOnly}; img-src data:; ${more}; base-uri 'none'; form-action 'none'`,
    VERSION: String(version()),
    STYLE: style,
    SCRIPT: script,
    OLD: Object.entries(TEXTS).map(([code, { oldBrowser }]) => `\n<p lang="${code}">${oldBrowser}</p>`).join(''),
  };
  return Object.entries(parts).reduce((page, [name, part]) => page.replace(`{{${name}}}`, () => part), read(html));
}

/**
 * Where this project offers the page to everybody, see tools/build-site.mjs. Each version has a folder of its own there. So somebody who
 * hasn't updated the relay for a while still gets a page that understands it.
 */
export const publicPage = (home: string = (JSON.parse(read('package.json')) as { homepage: string }).homepage): string => new URL(`${version()}/`, home).href;

/** What the relay has found on the web server. */
export interface Finding {
  readonly isRight: boolean;
  readonly text: string;
  /** Where the page really is. */
  readonly address: string;
}

const ask = (address: string): Promise<Response> => fetch(address, { signal: AbortSignal.timeout(10_000) });
const COPY = 'Run "node tools/build-page.mjs" and copy both files in dist/ to the web server.';
const failed = (address: string, { message, cause }: Error): Finding => ({ isRight: false, address, text: `I can't open ${address} from this computer: ${cause instanceof Error ? cause.message : message}` });

/** The public page may be newer than this relay. It only has to be a page of the same version. */
export async function checkPublicPage(address: string): Promise<Finding> {
  const found = (text: string, isRight = false): Finding => ({ isRight, address, text });
  try {
    const response = await ask(address);
    if (response.status === 404) return found(`There's no page for this version of the project at ${address}. Get the newest version of the project. If that doesn't help, you need the page on a web server of your own, see docs/hosting.md.`);
    if (!response.ok) return found(`${address} doesn't work: the web server answers with the error ${response.status}.`);
    if (!(await response.text()).includes(` data-version="${version()}"`)) return found(`${address} has some other page. Does this network want you to log in first?`);
    return found(`${address} has the right page.`, true);
  } catch (error) {
    return failed(address, error as Error);
  }
}

/**
 * Phones can only play if the page on the web server belongs to this relay. This also finds its exact address. Many web servers lead from a
 * folder to the same address with a slash at the end. Others don't, and then phones wouldn't find the keeper in this folder.
 */
export async function checkPage(address: string, ours: string): Promise<Finding> {
  try {
    const first = await lookAt(address, ours);
    if (first.isRight || first.address.endsWith('/')) return first;
    const second = await lookAt(`${first.address}/`, ours);
    return second.isRight ? second : first;
  } catch (error) {
    return failed(address, error as Error);
  }
}

async function lookAt(asked: string, ours: string): Promise<Finding> {
  const response = await ask(asked);
  const theirs = await response.text();
  const address = response.url; // the web server may have led us somewhere else
  const wrong = (text: string): Finding => ({ isRight: false, address, text });
  if (theirs === ours) {
    const rules = ['content-security-policy', 'permissions-policy'].filter((name) => RULES.test(response.headers.get(name) ?? ''));
    if (rules.length > 0) return wrong(`${address} has the right page, but the web server sends rules with it that may block a part of it: ${rules.join(' and ')}.`);
    if (!await hasKeeper(address)) return wrong(`${address} has the right page, but ${KEEPER} next to it is missing or old. So a reload may fail while the internet is down. ${COPY}`);
    return { isRight: true, address, text: `${address} has the right page.` };
  }
  if (!response.ok) return wrong(`${asked} doesn't work: the web server answers with the error ${response.status}.`);
  const [script] = /<script.*<\/script>/s.exec(ours) ?? [];
  if (script && theirs.includes(script)) return wrong(`${asked} has the right page, but something changes it on the way, maybe an option of the web server or of a service in front of it. Phones can probably still play.`);
  if (theirs.includes(' data-version="')) return wrong(`${asked} has the page of another version than this relay. ${COPY}`);
  return wrong(`${asked} has some other page. Is ours in a folder there? Then start me with --page and the whole address.`);
}

async function hasKeeper(page: string): Promise<boolean> {
  const response = await ask(new URL(KEEPER, page).href);
  // Browsers only accept it with the right type.
  return await response.text() === buildKeeper() && /javascript/.test(response.headers.get('content-type') ?? '');
}

/** Joins the scripts. Each one sits in a function, so it keeps its own names to itself. This only knows the kinds of imports and exports that we use. */
function bundle(start: string): string {
  const names = new Map<string, string>();
  const parts: string[] = [];
  const add = (path: string): string => {
    const known = names.get(path);
    if (known) return known;
    const name = `script${names.size}`;
    names.set(path, name);
    const exported: string[] = [];
    const code = toJavaScript(read(path))
      .replace(IMPORT, (_, what: string, from: string) => `const {${what}} = ${add(new URL(from, new URL(path, ROOT)).href.slice(ROOT.href.length))};`)
      .replace(EXPORT, (_, what: string) => { exported.push(what); return ''; });
    if (/^(import|export)\b/m.test(code) || code.includes('</script')) throw new Error(`I can't put ${path} into the page.`);
    parts.push(`// ${path}\nconst ${name} = (() => {\n${code}\nreturn { ${exported.join(', ')} };\n})();\n`);
    return name;
  };
  add(start);
  return parts.join('\n');
}

/** Node.js still calls this function experimental and says so on every start. Our tests notice if it changes. */
function toJavaScript(code: string): string {
  const { emitWarning } = process;
  process.emitWarning = () => {};
  try {
    return stripTypeScriptTypes(code);
  } finally {
    process.emitWarning = emitWarning;
  }
}
