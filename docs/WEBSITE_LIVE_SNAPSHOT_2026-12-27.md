# Live website snapshot, 27 Dec 2026

`website-live/` is an exact copy of the package served at https://doctine.com, saved on 30 Dec 2026.

- Source: `Doctine-Live-6b64f9ce.zip` (390 files), the owner's local copy of the package named for Cloudflare Pages
  deployment 6b64f9ce of `doctine-website`. It was uploaded directly and never went through GitHub.
- MD5 of the zip: `b2bdee9cf9a15b7dd7f4b9007ffd26a4`.

## What was checked against doctine.com (30 Dec 2026)

- All 42 pages in the live sitemap and the 404 page: identical. Twelve pages show an email address that Cloudflare masks when it serves them;
  they were compared after undoing that masking (and ignoring the `email_off` markers and encoded spaces).
- The two main stylesheets, the main scripts, `robots.txt` and `sitemap.xml`: identical.
- 316 photos and videos: same file sizes. Their contents were not compared byte by byte.
- `_headers`, `_redirects`, fonts, `home.css`, `dna.js`, `assets/site.css` and brand/product images: saved, not compared.

## Important

- `website/` still holds the older 19 December site. `npm run build:website` packages `website/`, **not** this folder.
  Uploading that package to `doctine-website` would replace the current site with the old one.
- This is a finished build, not editable source: it doesn't use `website/_partials/` or `website/status.json`.
- `/.well-known/security.txt` is not in the package and returns 404 on the live site.
- No source or licence is recorded in this package for the photos and videos. The owner should confirm the rights.
