# Development

The front end is written in **TypeScript** (`src/`) and bundled with **esbuild** into classic scripts WordPress loads:
`assets/js/dashboard.js` (the shortcode) and `blocks/live-reading/` (the ACE Live Reading block). The generated files are
committed so the plugin works straight from a zip with no build step.

## Layout

| Path | Purpose |
| --- | --- |
| `src/types.ts` | Interfaces: shortcode config, catalogue, API data, UI state (and the `window.uPlot` global) |
| `src/constants.ts` | Time ranges, colours, compass points, resolution limits, thresholds |
| `src/util.ts` | Pure helpers: `pickRes`, `nf`, `clock`, `lastVal`, `fieldLabel`, DOM builder `h` |
| `src/errors.ts` | `explainError`: decides if a failure is retryable and writes the visitor-facing message, hint and reference |
| `src/api.ts` | Typed `request()`, `ApiError`, `errorInfo()`, shared `catalogue()` fetch |
| `src/dashboard.ts` | The `Dash` class (menus, tiles/status chip, chart, live refresh, CSV) |
| `src/main.ts` | Entry point; bundled to `assets/js/dashboard.js` |
| `src/reading/metrics.ts` | Live-reading measurements: units, formatting, gauge fraction and every animation input (`computeDisplay`) |
| `src/reading/icon-motion.ts` | `IconMotion`: eases the looping icon animations' speed (Web Animations API `playbackRate`) without ever restarting them |
| `src/reading/icons.ts` | Built-in animated SVG icons and `safeImageUrl` |
| `src/reading/readings.ts` | `ReadingHub`: one shared poller per data set, back-off, visibility handling |
| `src/reading/reading-view.ts` | `mountReading` builds and updates a tile (front end *and* editor preview); `initReadings` |
| `src/reading/block-model.ts` | Editor options, defaults, attribute changes, `buildConfig` (pure, unit-tested) |
| `src/reading/editor.ts` | `registerBlock(wp)`: the inspector UI; `view-main.ts` / `editor-main.ts` are the entry points |
| `src/reading/style.css`, `editor.css` | Block styles and the CSS animations (copied to `blocks/live-reading/`) |
| `blocks/live-reading/block.json` | Hand-written block metadata (attributes, supports). Defaults must match `DEFAULT_ATTRS` and PHP `defaults()`; tests enforce it |
| `includes/class-ace-wind-live-reading.php` | Registers the block, whitelists/clamps every attribute, prints the container |
| `scripts/build.mjs` | esbuild script for all generated files (`--verify` fails if any is stale) |
| `assets/vendor/` | uPlot (MIT), loaded by WordPress as a separate script; `src/` only imports its *types* |

## Commands

    npm install
    npm run typecheck   # tsc --noEmit (strict)
    npm test            # Jest (against src/ and the built bundle)
    npm run build       # regenerate assets/js/dashboard.js and blocks/live-reading/*
    npm run check       # typecheck + tests + verify the bundle is current

Always run `npm run build` after editing `src/` and commit the regenerated bundle; the test suite
fails ("Stale bundle") if you forget.

## Deployment

    composer install --no-dev --prefer-dist --optimize-autoloader

If installing node_packages within a production environment ensure NPM_ENV is configured for production or omit dev dependencies with `--omit=dev`. Shouldn't be needed though, not tested, build probably won't run. TODO: Maybe configure this in future.

    npm install --omit=dev

## Notes

- Target is ES2018 (all evergreen browsers). The old script was ES5-style; neither ever supported IE11 (`fetch`, `Intl`).
- The PHP side is unchanged; the shortcode still writes a `data-config` JSON attribute that `Config` in `types.ts` describes.
  If you add a config key in PHP, add it to `Config` too.
- PHP tests: `composer install && vendor/bin/phpunit`. See `tests/README.md`.

## Adding a measurement to the ACE Live Reading block

1. Add an entry to `METRICS` in `src/reading/metrics.ts` (family, field, units) and a branch in `computeDisplay` for its detail line and animation inputs.
2. Add its key to `METRICS`/`LABELS` in `includes/class-ace-wind-live-reading.php` (a test compares both lists).
3. `npm run build`, then `npm run check` and `phpunit`.

Anything else the API offers is already available through "Other measurement...", which needs no code.

## Static analysis (PHP)

`ACE_Wind_Dashboard` is fully typed: native parameter, return and property types (PHP 7.4 compatible) plus PHPDoc array
shapes defined once in the class docblock (`@phpstan-type Options`, `Catalogue`, `Diagnosis`, ...). It is checked with
[PHPStan](https://phpstan.org) at **level 8** using the WordPress stubs:

    composer install
    composer analyse        # phpstan analyse (config: phpstan.neon.dist)

A few parameters/returns intentionally have no native type because PHP 7.4 has no union types or `mixed`
(for example `shortcode( $atts )`, which WordPress calls with `''` or an array, and `upstream()`, which returns an
array or a `WP_Error`). They are documented with `@param`/`@return`, and `tests/Unit/TypeContractTest.php` keeps the list
explicit: adding an untyped parameter or return type fails that test unless it is listed there with a reason.

Level 9 additionally flags every use of `mixed`, almost all of it in the code that walks decoded API JSON
(`get_catalogue()`). That code is already defensive (`??`, casts); making it provably typed would mean validating each
field explicitly, which is a possible future hardening rather than missing type information.

## Icon animation: why not CSS?

The turbine blades, wind lines and bolt pulse are looping animations whose speed follows live data. A CSS animation can't
change speed smoothly: changing `animation-duration` mid-cycle keeps the elapsed time but re-computes progress against the
new duration, so the icon jumps (a flicker). Instead `IconMotion` creates each loop once with the Web Animations API at a
fixed duration and only ever changes `playbackRate`, which keeps the current position. A small `requestAnimationFrame`
loop eases the rate toward each new target and stops itself when everything has settled. `style.css` deliberately contains
no `animation` or `@keyframes` (a test enforces this); the compass needle and gauge are positions, so CSS transitions move them.

## Sampling rate

Each block has `sampleSeconds` (0 = use the site's *Live refresh* setting, otherwise 1-60). `ReadingHub` polls a data set at
the fastest rate any of its blocks asks for (never faster than the data changes) and delivers data to each block no more
often than it asked.
