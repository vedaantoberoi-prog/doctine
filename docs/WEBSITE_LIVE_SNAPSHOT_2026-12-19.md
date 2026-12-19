# Live website snapshot, 19 Dec 2026

The public site was redesigned in ChatGPT/Codex and uploaded straight to Cloudflare Pages `doctine-website`:
- deployment **d159f64b** at 13:40 IST;
- deployment **bca81017** at 13:46 IST.

Neither upload went through GitHub. This branch puts that live site into `website/` so the repository matches what is served and the website tests run against it. The previous version, deployment **e99fd0a9** (16 Dec), is still in Cloudflare for rollback.

## How the files were captured
- Every page in the live sitemap, and every file those pages, their CSS and their JavaScript reference, was downloaded from https://doctine.com on 19 Dec 2026. Each file was checked against a size and CRC32 manifest, with 0 mismatches.
- `assets/hero3d/hero3d.js` is the **live** bundle (fingerprint c6294fb667), not a build of `bolt-3d/`. The source it was built from was not provided.
- **Warning:** a push that changes `bolt-3d/` runs `.github/workflows/hero3d.yml`, which would replace this bundle with one built from the older source.

## Changes made on top of the live files
1. The `<!--email_off-->` markers around support addresses are put back. Cloudflare strips them when it serves a page, so the downloaded copies didn't have them.
2. `tools/build-website.mjs` now ships `.well-known/security.txt`. The site never served it before, because the zip left out every dotfile.

No wording, image or layout was changed.

## Open items for the owner
- **Media provenance.** The site uses 49 photos and 44 short videos (`assets/field/`, `assets/motion/`) with no recorded source or licence. The files carry no source information: every video was re-encoded the same way, as 7-second 720p clips. Fill in `docs/WEBSITE_MEDIA_REGISTER_2026-12-19.csv` before relying on them.
- **Doctor imagery.** Six photos show doctors (white coats, stethoscopes): 172, 174, 179, 18, 180 and 22. Doctine has no verified doctors yet.
- **3D source.** The source of the live 3D bundle is not in the repository.
