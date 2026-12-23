# Manhwa Shelf — isolated development site

This repository is a separate development copy of [Manhwa Shelf](https://github.com/remiuko/Manhwa-tracker).

- **Source snapshot:** `feature/performance-architecture-v1-16`
- **Source commit:** `1045e4d61949c183ab32e6dca8a930f48efb087a`
- **Hosting:** GitHub Pages, deployed by `.github/workflows/deploy-pages.yml`
- **Site URL:** https://remiuko.github.io/Manhwa-tracker-dev/

## Isolation safeguards

- Browser library data uses a development-only local-storage key.
- Workspace/customiser settings use development-only keys.
- The service worker uses a separate cache namespace and only removes its own development caches.
- Supabase cloud sync is disabled on this development Pages path. Do not enable it here; the primary site and this copy must not share a cloud library.

## Deployment

Push changes to `main` to run the GitHub Pages workflow. In repository Settings → Pages, set **Build and deployment → Source** to **GitHub Actions**.
