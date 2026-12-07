# WOV setup creator

A static page for building Wolvesville game setups, served by a Cloudflare Worker.
The Worker also proxies the Wolvesville role catalog, so the API key stays on the server.

## Layout

| Path | Contents |
| --- | --- |
| `src/index.template.html` | Page markup. `__STYLE__` and `__SCRIPT__` are filled in by the build. |
| `src/styles.css` | Page styles. |
| `src/app.js` | Page script (role picker, setup grid, points, export). |
| `src/icons/` | Role icons (`.webp`). Served at `/icons/<file>`. |
| `worker/index.js` | Worker: page, icons, images, `/api/roles` and `/api/role-image`. |
| `scripts/build-worker.mjs` | Builds `dist/index.html` and the deployable `dist/server/index.js`. |
| `dist/` | Build output. It is committed because the hosting deploys from it. Regenerate it with the build; don't edit it by hand. |
| `test/worker.test.mjs` | Worker tests (Node built-ins only). |

## Workflow

```powershell
npm run build   # regenerates dist/
npm test        # runs the worker tests against dist/server/index.js
```

Edit files under `src/` and `worker/`, never `dist/`. Then build and test.

## Configuration

- `WOLVESVILLE_API_KEY`: Worker secret for the Wolvesville API. Without it, `/api/roles` returns 503 and the page uses the icons bundled in `src/`.
- Failed catalog requests are remembered for 60 seconds per isolate, so an upstream outage doesn't turn into one upstream call per visitor.

## Shared PHP hosting (static site + API)

Cloudflare Workers can't run on a shared PHP host, so there is a PHP port of the same endpoints in `php/`.

- `npm run build` also writes `dist/static/`: `index.html`, the images, `icons/`, `.htaccess` and `api/*.php`. Upload the **contents** of that folder to the site's web folder.
- `api/roles.php` and `api/role-image.php` call the Wolvesville API with the key from `wov-config.php`.
- Create `wov-config.php` in the **home directory**, one level above `www/`, not in the site folder:

  ```php
  <?php
  return ['wolvesville_api_key' => 'YOUR_KEY'];
  ```

  `api/_common.php` looks for it three levels up from `api/`. If your hosting puts the home directory somewhere else, change `wov_config()`.
- Without the key, `/api/roles` returns 503 and the page keeps the bundled icons.
- The PHP files have not been run against a live PHP server yet. Test them after uploading.
