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
