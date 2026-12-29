// Keeps a copy of the page on the phone, so that a reload also works without internet. On the web server, this is a file of its own next to
// the page. The browser runs it as a "service worker": from the second visit on, it asks this file for the page. We pass the question on to
// the web server, and only step in if there's no good answer.

/** What the browser stores the copy under. Other pages may come from the same web server. */
const SHELF = 'frantics';
/** How long the web server may take if there's a copy. Without internet, browsers can go on trying for a minute. */
const PATIENCE = 3000; // milliseconds

// TypeScript only knows what a page can use. This is what we need of the rest.
interface Task extends Event { waitUntil(work: Promise<unknown>): void }
interface Visit extends Task { readonly request: Request; respondWith(answer: Promise<Response>): void }
declare const registration: ServiceWorkerRegistration;
declare function skipWaiting(): Promise<void>;

const pathOf = (address: string): string => new URL(address).pathname;

addEventListener('install', (event) => {
  // A new version of this file takes over at once.
  (event as Task).waitUntil(Promise.all([load().then(keep), skipWaiting()]));
});

addEventListener('fetch', (event) => {
  const visit = event as Visit;
  // The browser also asks for everything else whose address starts like the page's. At the start of a domain, that's every page there.
  if (visit.request.mode !== 'navigate' || pathOf(visit.request.url) !== pathOf(registration.scope)) return;
  const page = load();
  visit.waitUntil(page.then(keep).catch(() => {})); // also if it comes too late for this visit
  visit.respondWith(choose(page, visit.request));
});

/** Gets the page from the web server. It waits for the end, because the connection may break in the middle. */
async function load(): Promise<Response> {
  // Not through the browser's own cache: while one request hangs there, Chrome lets the next one wait for 20 seconds.
  const answer = await fetch(registration.scope, { cache: 'no-store' });
  if (!answer.ok) throw new Error(`The web server answers with the error ${answer.status}.`);
  // Some web servers lead to another address first. Browsers only accept that as a new answer.
  return new Response(await answer.arrayBuffer(), answer);
}

async function keep(page: Response): Promise<void> {
  const copy = page.clone(); // before the browser reads it
  await (await caches.open(SHELF)).put(registration.scope, copy);
}

/** Takes the page from the web server if it comes in time, and otherwise the copy. */
async function choose(page: Promise<Response>, request: Request): Promise<Response> {
  const late = new Promise<undefined>((done) => { setTimeout(done, PATIENCE); });
  return await Promise.race([page.catch(() => undefined), late])
    ?? await caches.match(registration.scope).catch(() => undefined) // only now, because an earlier visit may just have renewed it
    ?? page.catch(() => fetch(request)); // shows what's wrong, as it would without this file
}
