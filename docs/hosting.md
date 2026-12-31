# The page on your own web server

**You probably don't need this.** Without any set-up, phones get the page from [GitHub Pages](how-it-works.md#why-the-page-comes-from-the-internet). Your own web server helps if you don't want to depend on that, or if you have changed the page.

Any web server for plain files will do, and any address on it. No program of ours runs there, and the game itself never goes this way.

## Put it there

1. On the computer with this project, run `node tools/build-page.mjs`. It writes two files into `dist/`:

   | File | What it is |
   |---|---|
   | `index.html` | The whole page |
   | `keeper.js` | A small script that keeps a copy of the page on the phones, so that they can reload it [without internet](how-it-works.md#if-something-breaks-off) |

2. Copy both files into the same folder on the web server. The page can have a domain to itself, as at `https://play.example.com`, or share it with others, as at `https://example.com/games/party/`.
3. Tell the relay the address:

   ```sh
   node relay/main.ts --demo --page https://play.example.com
   ```

   The relay looks if the web server has the right files, and says so if something is wrong. Its QR code now leads to this page. It remembers the address, so later it doesn't need `--page`. To go back to the public page, use `--page default` once.

   If you start the relay with `npx play-frantics-again`, it has [a memory of its own](how-it-works.md#what-is-stored-where). So use `--page` there once, too.

A phone can't know where the relay is until it has scanned the QR code. So whoever opens the page in another way is only told to do that.

## Where it can be

- **A host for plain files,** such as GitHub Pages, Netlify or Cloudflare Pages. That's the simplest way, because it has HTTPS from the start, and there's nothing to look after.
- **Web space that you already have.** The page gets along with others there: what it stores on the phones has names of its own, and its script leaves all other pages alone.
- **Your own server at home.** For parties elsewhere, phones have to reach it over the internet. Give the page a port that your private services don't use. A reverse proxy tells services apart only by their names, so behind a port that all of them share, strangers can reach all of them.

If you have a copy of this project on GitHub, a "fork", it can publish its own page: in its settings, choose "GitHub Actions" as the source under "Pages". Then put the address of your page into `homepage` in [package.json](../package.json). GitHub Pages tells capital and small letters apart there. From then on, your relay leads phones there by default.

## What the web server has to do

Most web servers do all of this by themselves. The relay checks everything but the first point:

- **Use HTTPS,** with a certificate that phones accept. Otherwise, their browsers don't let the page use tilt or the camera.
- **Deliver both files as they are.** Some services add a script of their own to every page. The browser doesn't run it, but the relay can't tell any more if the page is the right one. At Cloudflare, the header `Cache-Control: no-transform` prevents that.
- **Send `keeper.js` as JavaScript,** so with a type such as `text/javascript`.
- **Send no rules that block a part of the page,** such as a strict `Content-Security-Policy` or a `Permissions-Policy` without the camera. The page has its own rules.

`index.html` may have another name, such as `party.html`, but `keeper.js` has to keep its name.

Many web servers lead from `/party` to `/party/`, and others show the page at both. Phones only find `keeper.js` from the address with the slash. So the relay tries that one too, and puts it into the QR code.

## Put a new version there

After an update of this project, the relay says at the start if your web server still has the old page. Then run `node tools/build-page.mjs` and copy both files again.

## What we know

- **On a PC,** the page works at the start of a domain, in a folder, and as a file with another name (**confirmed** on 2026-12-27, with Chrome 159). Each time, a player joined, and was back after a reload while the web server was off. Another page on the same web server stayed as it was.
- **GitHub Pages:** on the same PC, a player joined from there too, and the page came back without the internet. For a relay whose version has no page, it said so (**confirmed** on 2026-12-29).
- **On an iPhone,** the page has played from a web server at home, and on 2026-12-29 from GitHub Pages, against our fake console (**confirmed**). A reload without the internet worked there too, but that was before `keeper.js` had its own place next to the page.
