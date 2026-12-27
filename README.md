# Let me disting that for you

A search site for the latest English user manuals from Expert Sleepers,
with a playful share link that types and runs the search for its recipient.

The catalogue maps each product to its official manual and resolves current
PDF links and multi-page web manuals.

## Run the catalogue

Use Node.js 22.19 or later. Run `npm ci` to install dependencies and `npm test`
for the offline tests.

Run `npm run --silent catalogue` to read the official listings. It writes one
JSON record per manual to standard output, in catalogue order. Each record
contains a stable manual ID, its type, the products it serves and the current
page URLs. A PDF has one URL. Its published version comes from the cover.
A failed lookup goes to standard error and sets a nonzero exit status while
other lookups continue.

## Maintain the product list

Add newly confirmed manuals to `src/catalogue.js`. Keep existing IDs stable for
shared links. Use the official English source page and a precise path pattern
for each PDF. For web manuals, include all companion pages in reading order.
When two products officially share a manual, add the other product's ID and
name to the same entry's `products` array. Update the coverage tests when the
catalogue changes.
