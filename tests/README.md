# Tests

Two independent suites, neither needs a database, a WordPress install or network access.

| Suite | Covers | Run |
| --- | --- | --- |
| **PHPUnit** (`tests/Unit`) | REST proxy, catalogue, caching, rate-limit handling, settings sanitising, shortcode, uninstall | `composer install && vendor/bin/phpunit` (or just `phpunit`) |
| **Jest** (`tests/js`) | `assets/js/dashboard.js`: helpers, menus, requests, chart rendering, live refresh, tiles, status chip, CSV export | `npm install && npm test` |

Requirements: PHP 7.4+ / PHPUnit 9.6, and Node 18+ (Jest 29 with jsdom, ts-jest). See `DEVELOPMENT.md` for the TypeScript build.

## PHP suite

Uses lightweight WordPress stubs (`wp-stubs.php`) and a fake ACE API (`TestCase.php`).

- `bootstrap.php`  loads the stubs, base test case and the plugin
- `wp-stubs.php`   WordPress stand-ins + `ACE_Test_Env` (all mutable state)
- `TestCase.php`   fake API router and helpers (`data()`, `live_params()`, `last_call()` …)
- `Unit/`          CatalogueTest, DataValidationTest, DataLatestTest, DataRangeTest, UpstreamTest, SettingsTest, ShortcodeTest, RegistrationTest, TypeContractTest

Tweak `$this->families`, `$this->assets`, `$this->range_pages` or install a custom `ACE_Test_Env::$http` callback, then call `$this->data([...])` or `$this->plugin->rest_catalogue()`.

## JavaScript suite

Tests are plain CommonJS JavaScript that import the **TypeScript sources** (`src/`) through ts-jest, so the code is
type-checked as it is tested. Each test loads a fresh copy of the modules into jsdom. uPlot is replaced by a fake that
records its options and data; `fetch` is scripted. Jest fake timers drive the refresh loops (system time is fixed at
2026-10-29T12:00:00Z).

- `helpers.js`  fixtures (`catalogue()`, `dataResponse()`), `mount()`, `settle()`, `tick(ms)`, `choose()`, `control()`
- `setup.js`    fake timers + per-test cleanup (also removes document listeners the script adds)
- `utils.test.js` (pure helpers) · `api.test.js` (fetch wrapper, errors, catalogue cache) · `init.test.js` · `controls.test.js` ·
  `chart.test.js` · `tiles.test.js` · `csv.test.js` · `initial-view.test.js`
- `build.test.js`  the **shipped bundle** (`assets/js/dashboard.js`): fails if it is stale relative to `src/`, and runs it
  end to end as a classic script. Fix a stale bundle with `npm run build`.

`mount(cfg, handler, { built: true })` runs the bundle instead of the sources.

ACE Live Reading block: `metrics.test.js` (formatting/animation inputs), `icons.test.js`, `readings-hub.test.js` (shared poller),
`icon-motion.test.js` (smooth speed changes; uses a fake Web Animations API that throws if anything restarts an animation), `reading-view.test.js` (tile markup, layouts, live updates, sampling rates, failure states), `block-model.test.js` (also checks block.json against
the TypeScript defaults and the PHP whitelists), `block-editor.test.js` (inspector UI against a fake `wp` global); `reading-helpers.js`
has the fixtures. PHP side: `tests/Unit/LiveReadingBlockTest.php`.

Typical test:

    const m = mount({ range: 86400 });                // config overrides, optional fetch handler
    await settle();                                   // let catalogue + first data load finish
    choose(control(m.el, 'Data'), 'wecstd');          // use a menu by its label
    await settle();
    expect(m.fetch.chart().pop().params.family).toBe('wecstd');
    await tick(2000);                                 // advance the refresh timer

`TypeContractTest` (PHP) fails if a method loses its docblock or return type, or a parameter loses its native type, unless the exception is listed with a reason.
