# Contributing

Bugs and ideas go in the [issues](https://github.com/ittracks/ittracks/issues). To change the code, start here.

ittracks is SvelteKit (TypeScript), SQLite through Drizzle ORM, and Vitest. It ships as one Docker container, and as a desktop app.

## Run it

```sh
make up            # install, migrate, start; prints http://localhost:5173 once it answers
make live          # like make up, and follows main: pulls it every 5 minutes and restarts
make seed          # add example habits and a few weeks of history to the database
make mcp           # copy the AI assistant script to ~/.ittracks/ and print the Claude Desktop config
npm test           # schedule, fill and streak rules
npm run test:sync  # the server's tests again, with a second database that follows by sync
npm run check      # type check
npm run site       # the landing page (site/README.md)
npm run desktop    # build, then open the app in the desktop shell (desktop/README.md)
```

- `make up`, `make live` and `make seed` take `PORT`, `HOST` and `DATABASE_PATH` (default `./data/ittracks.db`), e.g. `make up PORT=5180 DATABASE_PATH=./data/try.db`.
- `make live` starts only on a clean `main`, never pulls over uncommitted changes, and checks every `LIVE_EVERY` seconds (300). The open page reloads itself after each restart.
- `make seed` makes an account first on a database with none yet: `demo` / `demo1234`, or `SEED_USER` and `SEED_PASSWORD`.
- `make mcp` puts the address from `PORT` and `HOST` in the config, and copies to `MCP_DIR` (default `~/.ittracks`).
- Without make: `npm install`, then `npm run dev`.

## Change the database

After changing `src/lib/server/db/schema.ts`, run `npm run db:generate` to create a migration. Migrations run automatically on startup.

## Where things are

- **Actions** behind the keys and the MCP server (`GET /api/v1/actions`, `POST /api/v1/actions/<name>`): `src/lib/server/core/`. They are internal for now: they may still change, and they are not documented for other uses.
- **Statistics**: `src/lib/engine/statistics.ts`, built on simple-statistics and jStat, and checked against SciPy in its tests.
- **Templates**: the `.ittracks.json` format is defined in `src/lib/template.ts`, with its version and the older ones that still import. The Gallery's own are in `src/lib/gallery/`, where `{weight}` stands for the user's weight unit.
- **MCP server**: `static/ittracks-mcp.mjs`, one file with no dependencies.
- **Desktop app**: [desktop/](desktop/README.md), and the design in [Desktop app and sync](docs/design/desktop-and-sync.md).

## Pictures in the README

They are in `docs/images`, taken from the app with the example data from `make seed`, never your own logs. Today is shown **by time**.
