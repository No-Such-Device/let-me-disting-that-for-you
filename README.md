# Let me disting that for you

A search site for the latest English user manuals from Expert Sleepers,
with a playful share link that types and runs the search for its recipient.

The catalogue maps each product to its official manual and resolves current
PDF links and multi-page web manuals.

## Run locally

Use Node.js 22.19 or later. From a fresh checkout run

```sh
npm ci
npm run refresh
npm start
```

Open [the local site](http://127.0.0.1:8080). Subsequent starts reuse the
saved data. For a local session without background downloads, use
`npm run preview` after the first build.

Run `npm test` for the offline tests. After building the catalogue, install
Chromium once with `npx playwright install chromium` and run
`npm run test:browser`. The suite starts its own preview on port 4173
and exercises every product filter on desktop and phone layouts in both
Ice (light) and Graphite (dark).

## Inspect the catalogue

Run `npm run --silent catalogue` to read the official listings. It writes one
JSON record per manual to standard output, in catalogue order. Each record
contains a stable manual ID, its type, the products it serves and the current
page URLs. A PDF has one URL. Its published version comes from the cover.
A failed lookup goes to standard error and sets a nonzero exit status while
other lookups continue.

## Build or refresh search data

Run `npm run refresh` once to build the catalogue and again to check for
changes. Set `DATA_DIR` to a persistent directory (default `data/`). Run
one refresh at a time. The command reports failures by manual ID and exits
nonzero if any check fails.

Serve only `manuals.json` from this directory. It contains the array for
`createSearch`, in catalogue order. A first build needs all manuals before
this file appears. Later builds can use a failed manual's last good index
alongside successful updates. Each changed file is replaced by atomic rename.
Keep the individual ID-named JSON files and `checks.json` between runs.
The latter records successful check times in Unix milliseconds, index hashes
and PDF download markers.

PDF checks use conditional requests for the same URL and compare SHA-256
on download. Web checks compare the extracted sections, links and metadata
so unrelated markup changes leave the index alone. Validation includes
version order, attribution, section links and sample heading searches.
As a guard against partial downloads, a missing web page or a drop of more
than 20% in PDF pages, heading count or text length keeps the previous
index in place. Review the source and parser before accepting a genuine
reduction.

## Maintain the product list

Add newly confirmed manuals to `src/catalogue.js`. Keep existing IDs stable for
shared links. Use the official English source page and a precise path pattern
for each PDF. For web manuals, include all companion pages in reading order.
When two products officially share a manual, add the other product's ID and
name to the same entry's `products` array. Update the coverage tests when the
catalogue changes.

## Index a web manual

Pass the resolved web manual and an array of response buffers in page order
to `indexWeb(manual, pages)` in `src/web.js`. Keep the original bytes so the
parser can use each page's declared encoding.

The result keeps the catalogue fields and adds ordered `sections`. Each has a
`heading`, its `parents` from outermost to innermost, body `text`, named
`parameters` and an official `url`. Use the heading alongside the snippet so
readers can find the section even when a browser ignores text fragments.
The manual's `version` and `copyright` fields are present only when published.

## Index a PDF manual

Pass a resolved PDF manual and its response bytes to
`await indexPdf(manual, bytes)` in `src/pdf.js`. It checks the product,
cover version, copyright and heading destinations before returning the same
section format as the web index. Bookmarks supply the heading hierarchy.
Older software manuals use their indented contents instead.

The index includes `pageCount`. Each section has a one-based PDF `page` and
a link ending in `#page=N`. A section spanning pages has a separate entry
for each page with text. When `continued` is true, the heading is inherited
from a previous page. Parameter names belong to the page and section where
they appear. Front matter and page numbers stay out of the searchable text.

## Search in the browser

Import `createSearch` from `src/search.js` and call it once with the array of
indexed manuals in catalogue order. Include each shared manual once.

```js
const search = createSearch(manuals)
const all = search('Granulator')
const filtered = search('Granulator', 'disting-ex')
```

Search ignores case and treats punctuation as word boundaries. Each query
word must start a word in the heading or body. An exact parent name also
finds its subsections. Exact headings rank first, then exact parameters,
inherited names, whole phrases in headings and bodies, prefix phrases and
finally words apart. Ties follow catalogue and section order.

Each result carries `products`, `parents`, `heading`, `snippet`, `count` and
`url`, plus `page`, `version` and `copyright` when available. Show the heading
path alongside the plain-text snippet. A shared result lists all applicable
products or just the selected one. The count includes adjacent phrase
matches (including prefixes) in the printed heading and body. A match
through inheritance or separated words alone counts once.

## Share a search

**Copy link** shares the current search using `?q=Granulator&product=disting-ex`.
An empty product value searches all products. **Preview shared link** plays
the animation locally. Choose **Skip** or press Escape to finish it immediately.
Opening a link records the query and product in
session storage before replay starts, so skipping or using reduced motion
also counts as an opening. When storage is disabled, browser history
remembers the opening for that entry on reload and return.

Link previews work without JavaScript or a loaded index. The server includes
short search terms and recognized product names in the Open Graph preview,
so consider the search public when sharing. Long queries, control characters
and unknown products get the general site preview. URLs with parameters
are marked `noindex` and `no-store`; the canonical page is always `/`.

## Serve with daily updates

Run `npm start` to serve the same page with background checks enabled.
The default address is http://127.0.0.1:8080. Set `HOST`, `PORT` and
`DATA_DIR` for the runtime environment. Use one server per data directory.
Stop it before running a manual refresh on that directory.

The server opens immediately and starts one worker if a check is overdue.
The next check runs 24 hours after the worker finishes. The modification
time of `checks.json` records the last completed pass, including passes
where some downloads failed. Preserve modification times when restoring
the directory. A stopped server has no external timer. After any number
of missed days, startup runs just one check. An interrupted pass can retry
on restart. If the directory has no complete catalogue, the server starts
a build immediately and returns 503 for `/manuals.json` until it succeeds.
Build the initial catalogue before accepting traffic.

The container expects a writable volume at `/data`. To test it locally
with a new volume, run these commands from the project directory.

```sh
docker build -t manual-search .
docker volume create manuals
docker run --rm -v manuals:/data manual-search npm run refresh
docker run --rm -p 127.0.0.1:8080:8080 -v manuals:/data manual-search
```

The Fly.io configuration targets a single Machine with a persistent
`manuals` volume, automatic start on traffic and idle stop. The image
contains no manual data. Populate the volume as above or restore a
complete data directory before first use. The app name is supplied
separately. Check the configuration locally with
`fly config validate --strict --app let-me-disting-that-for-you`.
