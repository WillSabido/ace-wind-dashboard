/** The live-reading tile: markup, layouts, icons, live updates, and failure states. */
const H = require("./helpers");
const { settle, tick, jsonResponse, NOW_S } = H;
const R = require("./reading-helpers");
const { mountTile, readings, config, text, valueText, unitText, iconVar } = R;

const POWER = { aggregate_active_power: 1234.4 };

describe("markup", () => {
  test("builds label, value and detail, with a placeholder dash until the first reading", async () => {
    const t = mountTile({}, readings(POWER));
    expect(t.root().className).toBe("acewd-r acewd-r--left");
    expect(text(t.host, "label")).toBe("Power output");
    expect(valueText(t.host)).toBe("–");
    await settle();
    expect(valueText(t.host)).toBe("1,234");
    expect(unitText(t.host)).toBe("kW");
    expect(text(t.host, "detail")).toBe("29% of 4.2 MW rated output");
  });

  test("the value is not announced to screen readers on every update", () => {
    const t = mountTile({}, readings(POWER));
    expect(
      t.host.querySelector(".acewd-r__value").getAttribute("aria-live"),
    ).toBe("off");
  });

  test.each(["left", "right", "top", "background"])(
    "layout %s sets the layout class and puts the icon first",
    (layout) => {
      const t = mountTile({ layout }, readings(POWER));
      expect(t.root().classList.contains("acewd-r--" + layout)).toBe(true);
      expect(t.root().firstChild.className).toBe("acewd-r__icon");
    },
  );

  test("showLabel, showDetail and showUpdated switch their lines on and off", async () => {
    let t = mountTile(
      { showLabel: false, showDetail: false, showUpdated: false },
      readings(POWER),
    );
    await settle();
    ["label", "detail", "updated"].forEach((c) =>
      expect(t.host.querySelector(".acewd-r__" + c)).toBeNull(),
    );
    expect(valueText(t.host)).toBe("1,234");

    t = mountTile({ showUpdated: true }, readings(POWER));
    await settle();
    expect(text(t.host, "updated")).toBe("Updated 12:00:00");
  });

  test("the unit element is hidden when there is no unit text", async () => {
    const t = mountTile(
      { metric: "wind_direction", directionFormat: "compass" },
      readings({ aggregate_wind_direction: 22 }),
    );
    await settle();
    expect(t.host.querySelector(".acewd-r__unit").style.display).toBe("none");
  });

  test("a custom label replaces the default", () => {
    expect(
      text(mountTile({ label: "Right now" }, readings(POWER)).host, "label"),
    ).toBe("Right now");
  });

  test("the host carries the icon size, colour and animation flag", () => {
    const t = mountTile(
      { iconSize: 80, iconColor: "#e07b00", animate: false },
      readings(POWER),
    );
    expect(t.host.style.getPropertyValue("--acewd-icon-size")).toBe("80px");
    expect(t.host.style.getPropertyValue("--acewd-icon-color")).toBe("#e07b00");
    expect(t.host.getAttribute("data-animate")).toBe("0");
    expect(
      mountTile({}, readings(POWER)).host.getAttribute("data-animate"),
    ).toBe("1");
    expect(
      mountTile({}, readings(POWER)).host.style.getPropertyValue(
        "--acewd-icon-color",
      ),
    ).toBe("");
  });
});

describe("icons", () => {
  const iconOf = (t) => {
    const i = t.host.querySelector(".acewd-r__icon svg");
    return (
      i && Array.from(i.classList).find((c) => c.startsWith("acewd-ico--"))
    );
  };

  test.each([
    ["power", "bolt"],
    ["power_pct", "gauge"],
    ["wind_speed", "wind"],
    ["wind_direction", "compass"],
    ["rotor_speed", "turbine"],
  ])("automatic icon for %s is %s", (metric, icon) => {
    expect(iconOf(mountTile({ metric }, readings({})))).toBe(
      "acewd-ico--" + icon,
    );
  });

  test("an explicit built-in icon overrides automatic", () => {
    expect(iconOf(mountTile({ icon: "turbine" }, readings({})))).toBe(
      "acewd-ico--turbine",
    );
  });

  test("an unrecognised icon name draws no icon rather than failing", () => {
    const t = mountTile({ icon: "bogus" }, readings({}));
    expect(t.host.querySelector(".acewd-r__icon")).toBeNull();
    expect(text(t.host, "label")).toBe("Power output");
  });

  test('"none" draws no icon', () => {
    const t = mountTile({ icon: "none" }, readings({}));
    expect(t.host.querySelector(".acewd-r__icon")).toBeNull();
  });

  test("a custom image is an <img> with the given URL, no alt text (decorative)", () => {
    const t = mountTile(
      {
        icon: "image",
        iconUrl: "https://example.org/wp-content/uploads/turbine.svg",
      },
      readings({}),
    );
    const img = t.host.querySelector(".acewd-r__icon img");
    expect(img.getAttribute("src")).toBe(
      "https://example.org/wp-content/uploads/turbine.svg",
    );
    expect(img.getAttribute("alt")).toBe("");
    expect(t.host.querySelector(".acewd-r__icon svg")).toBeNull();
  });

  test.each([
    ["javascript:alert(1)"],
    ["data:image/svg+xml;base64,AAAA"],
    [""],
    ["//evil.example/x.svg"],
  ])(
    "a custom image with an unsafe or empty URL (%p) shows no icon at all",
    (iconUrl) => {
      const t = mountTile({ icon: "image", iconUrl }, readings({}));
      expect(t.host.querySelector(".acewd-r__icon")).toBeNull();
      expect(t.host.querySelector("img")).toBeNull();
    },
  );
});

describe("icon animations follow the live data without ever restarting", () => {
  const W = () => R.installWaapi();
  const rate = (a) => a.history[a.history.length - 1];

  /** Mount one tile, let its animation settle, and return the rate of the animation matching `selector`. */
  async function settledRate(cfg, values, selector, opts) {
    const w = W();
    const t = mountTile(cfg, readings(values, opts));
    await tick(15000);
    const a = w.on(t.host, selector)[0];
    const r = a ? rate(a) : undefined;
    t.mounted.destroy();
    delete Element.prototype.animate;
    return r;
  }

  test("turbine: revolutions per second equal rpm / 60 (seconds per turn = 60 / rpm)", async () => {
    expect(
      await settledRate(
        { metric: "rotor_speed" },
        { wec_rotor_speed: 15 },
        ".acewd-blades",
      ),
    ).toBe(0.25);
    expect(
      await settledRate(
        { metric: "rotor_speed" },
        { wec_rotor_speed: 12 },
        ".acewd-blades",
      ),
    ).toBe(0.2);
  });

  test("a stopped rotor glides to a halt", async () => {
    expect(
      await settledRate(
        { metric: "rotor_speed" },
        { wec_rotor_speed: 0 },
        ".acewd-blades",
      ),
    ).toBe(0);
  });

  test("bolt: pulses faster and glows brighter at high power", async () => {
    const cfg = { metric: "power" };
    expect(
      await settledRate(cfg, { aggregate_active_power: 4000 }, ".acewd-bolt"),
    ).toBeGreaterThan(
      await settledRate(cfg, { aggregate_active_power: 100 }, ".acewd-bolt"),
    );
    const glowFor = async (kw) => {
      const t = mountTile(cfg, readings({ aggregate_active_power: kw }));
      await tick(15000);
      const g = parseFloat(iconVar(t.host, "--acewd-glow"));
      t.mounted.destroy();
      return g;
    };
    R.installWaapi();
    expect(await glowFor(4000)).toBeGreaterThan(await glowFor(100));
  });

  test("wind lines flow faster in stronger wind", async () => {
    const cfg = { metric: "wind_speed" };
    expect(
      await settledRate(cfg, { aggregate_wind_speed: 20 }, ".acewd-flow path"),
    ).toBeGreaterThan(
      await settledRate(cfg, { aggregate_wind_speed: 2 }, ".acewd-flow path"),
    );
  });

  test("stale data glides every animation to a halt", async () => {
    expect(
      await settledRate(
        { metric: "rotor_speed" },
        { wec_rotor_speed: 15 },
        ".acewd-blades",
        { age: 400 },
      ),
    ).toBe(0);
    expect(
      await settledRate(
        { metric: "wind_speed" },
        { aggregate_wind_speed: 9 },
        ".acewd-flow path",
        { age: 400 },
      ),
    ).toBe(0);
    expect(
      await settledRate(
        { metric: "power" },
        { aggregate_active_power: 900 },
        ".acewd-bolt",
        { age: 400 },
      ),
    ).toBe(0);
  });

  test("THE FIX, end to end: when the measured value changes the same animation keeps running and just changes speed", async () => {
    const w = W();
    let rpm = 10;
    const t = mountTile({ metric: "rotor_speed" }, (c) =>
      readings({ wec_rotor_speed: rpm })(c),
    );
    await tick(5000);
    const [blades] = w.on(t.host, ".acewd-blades");
    expect(rate(blades)).toBeCloseTo(10 / 60, 10);

    for (const next of [14, 8, 16, 3, 12]) {
      rpm = next;
      await tick(2000); // a new reading arrives (every 2 s)
    }
    await tick(15000);
    expect(
      w.anims.filter((a) => a.target.classList.contains("acewd-blades")),
    ).toHaveLength(1); // never recreated
    expect(w.on(t.host, ".acewd-blades")[0]).toBe(blades);
    expect(blades.cancel).not.toHaveBeenCalled(); // never cancelled
    expect(rate(blades)).toBeCloseTo(12 / 60, 10); // ...but speed followed the data
    expect(blades.options.duration).toBe(1000); // duration constant: no CSS-style jump
    // and it never jumped: consecutive rate changes are tiny compared with the 0.05-0.27 cycles/s range travelled
    blades.history.forEach((r, i) => {
      if (i) expect(Math.abs(r - blades.history[i - 1])).toBeLessThan(0.01);
    });
  });

  test("the compass needle and gauge move through CSS variables (transitions), not restarting animations", async () => {
    const w = W();
    let deg = 22;
    const t = mountTile({ metric: "wind_direction" }, (c) =>
      readings({ aggregate_wind_direction: deg })(c),
    );
    await tick(500);
    expect(iconVar(t.host, "--acewd-deg")).toBe("202deg");
    deg = 90;
    await tick(2000);
    expect(iconVar(t.host, "--acewd-deg")).toBe("270deg");
    deg = 5; // 90 -> 5: turn back 85 degrees, not 275 the long way
    await tick(2000);
    expect(iconVar(t.host, "--acewd-deg")).toBe("185deg");
    expect(w.anims).toHaveLength(0);
  });

  test("gauge: fraction follows the value", async () => {
    const t = mountTile(
      { metric: "power", icon: "gauge" },
      readings({ aggregate_active_power: 2100 }),
    );
    await settle();
    expect(iconVar(t.host, "--acewd-frac")).toBe("0.5");
  });

  test('"Animate the icon" off and custom images never start animations', async () => {
    const w = W();
    mountTile(
      { animate: false, metric: "rotor_speed" },
      readings({ wec_rotor_speed: 15 }),
    );
    mountTile(
      {
        icon: "image",
        iconUrl: "https://example.org/a.svg",
        metric: "rotor_speed",
      },
      readings({ wec_rotor_speed: 15 }),
    );
    await tick(5000);
    expect(w.anims).toHaveLength(0);
  });

  test("destroying a tile cancels its animations and stops the easing loop", async () => {
    const w = W();
    const t = mountTile(
      { metric: "rotor_speed" },
      readings({ wec_rotor_speed: 15 }),
    );
    await tick(3000);
    expect(w.live().length).toBeGreaterThan(0);
    t.mounted.destroy();
    expect(w.live()).toHaveLength(0);
    await tick(10000);
    expect(t.fetch.tiles().length).toBeLessThan(5);
  });

  test("remounting with new settings starts fresh animations and cancels the old ones", async () => {
    const w = W();
    const t = mountTile(
      { metric: "rotor_speed" },
      readings({ wec_rotor_speed: 15 }),
    );
    await tick(2000);
    const first = w.anims.slice();
    t.mounted.destroy();
    t.api.mountReading(t.host, config({ metric: "rotor_speed", icon: "wind" }));
    await tick(2000);
    first.forEach((a) => expect(a.cancel).toHaveBeenCalled());
    expect(w.live().every((a) => a.target.matches(".acewd-flow path"))).toBe(
      true,
    );
  });

  test("a visitor who prefers reduced motion sees still icons", async () => {
    const w = W();
    R.installReducedMotion(true);
    mountTile({ metric: "rotor_speed" }, readings({ wec_rotor_speed: 15 }));
    await tick(5000);
    expect(w.anims).toHaveLength(0);
  });

  test("the old per-reading CSS animation variables are gone", async () => {
    const t = mountTile(
      { metric: "rotor_speed" },
      readings({ wec_rotor_speed: 15 }),
    );
    await tick(3000);
    const style =
      t.host.querySelector(".acewd-r__icon").getAttribute("style") || "";
    ["--acewd-spin", "--acewd-flow", "--acewd-pulse"].forEach((v) =>
      expect(style).not.toContain(v),
    );
  });
});

describe("sampling rate", () => {
  const tilesIn = (t) => t.fetch.tiles().length;

  test("with no setting of its own a tile refreshes at the site rate", async () => {
    const t = mountTile({ sampleSeconds: 0, liveRefresh: 3 }, readings(POWER));
    await settle();
    await tick(2999);
    expect(tilesIn(t)).toBe(1);
    await tick(1);
    expect(tilesIn(t)).toBe(2);
  });

  test.each([
    [1, 1000],
    [10, 10000],
    [30, 30000],
    [60, 60000],
  ])("a tile set to %p s refreshes every %p ms", async (sec, ms) => {
    const t = mountTile(
      { sampleSeconds: sec, liveRefresh: 2 },
      readings(POWER),
    );
    await settle();
    await tick(ms - 1);
    expect(tilesIn(t)).toBe(1);
    await tick(1);
    expect(tilesIn(t)).toBe(2);
  });

  test("the value on screen changes only as often as it is sampled", async () => {
    let kw = 100;
    const t = mountTile({ sampleSeconds: 10 }, (c) =>
      readings({ aggregate_active_power: kw })(c),
    );
    await settle();
    expect(valueText(t.host)).toBe("100");
    kw = 500;
    await tick(9000);
    expect(valueText(t.host)).toBe("100"); // not sampled yet
    await tick(1000);
    expect(valueText(t.host)).toBe("500");
  });

  test("a slow tile and a fast tile on the same data set share requests; each shows updates at its own rate", async () => {
    let kw = 100;
    document.body.innerHTML = "";
    const hosts = [{ sampleSeconds: 1 }, { sampleSeconds: 10 }].map((c) => {
      const el = document.createElement("div");
      el.className = "acewd-reading";
      el.setAttribute("data-config", JSON.stringify(config(c)));
      document.body.appendChild(el);
      return el;
    });
    const f = H.installFetch((c) =>
      readings({ aggregate_active_power: kw })(c),
    );
    let api;
    jest.isolateModules(() => {
      api = require("../../src/reading/reading-view");
    });
    api.initReadings();
    await settle();
    kw = 700;
    await tick(5000);
    expect(valueText(hosts[0])).toBe("700"); // fast tile already shows the new value
    expect(valueText(hosts[1])).toBe("100"); // slow tile still on its last sample
    await tick(5000);
    expect(valueText(hosts[1])).toBe("700");
    expect(f.tiles().length).toBeGreaterThanOrEqual(10); // one shared request per second, not two
    expect(f.tiles().length).toBeLessThanOrEqual(12);
  });
});

describe("measurements", () => {
  test("wind speed in the chosen unit", async () => {
    const t = mountTile(
      { metric: "wind_speed", unit: "mph" },
      readings({ aggregate_wind_speed: 5 }),
    );
    await settle();
    expect([
      valueText(t.host),
      unitText(t.host),
      text(t.host, "detail"),
    ]).toEqual(["11.2", "mph", "5 m/s"]);
  });

  test("wind direction: compass point large, degrees small", async () => {
    const t = mountTile(
      { metric: "wind_direction" },
      readings({ aggregate_wind_direction: 22 }),
    );
    await settle();
    expect([
      valueText(t.host),
      unitText(t.host),
      text(t.host, "detail"),
    ]).toEqual(["NNE", "22°", "Wind blowing from the NNE"]);
  });

  test("rotor speed", async () => {
    const t = mountTile(
      { metric: "rotor_speed" },
      readings({ wec_rotor_speed: 12.34 }),
    );
    await settle();
    expect([
      valueText(t.host),
      unitText(t.host),
      text(t.host, "detail"),
    ]).toEqual(["12.3", "rpm", "Rotor turning"]);
    expect(t.fetch.tiles()[0].params).toMatchObject({
      family: "wec_instantaneous",
      asset: "wec1",
    });
  });

  test("share of rated output", async () => {
    const t = mountTile(
      { metric: "power_pct" },
      readings({ aggregate_active_power: 2100 }),
    );
    await settle();
    expect([
      valueText(t.host),
      unitText(t.host),
      text(t.host, "detail"),
    ]).toEqual(["50", "%", "2,100 kW"]);
  });

  test("updates live every refresh interval", async () => {
    let kw = 100;
    const t = mountTile({}, (c) => readings({ aggregate_active_power: kw })(c));
    await settle();
    expect(valueText(t.host)).toBe("100");
    kw = 250;
    await tick(2000);
    expect(valueText(t.host)).toBe("250");
  });

  test("no reading leaves the dash and an empty detail", async () => {
    const t = mountTile({}, readings({ aggregate_active_power: null }));
    await settle();
    expect(valueText(t.host)).toBe("–");
    expect(text(t.host, "detail")).toBe("");
  });
});

describe("other measurement (custom)", () => {
  test("takes its label and unit from the catalogue and reads that field", async () => {
    const t = mountTile(
      { metric: "custom", family: "wecstd", field: "wind_speed_mean" },
      readings({ wind_speed_mean: 6.789 }),
    );
    await settle();
    expect(text(t.host, "label")).toBe("Mean wind speed");
    expect([valueText(t.host), unitText(t.host)]).toEqual(["6.8", "m/s"]);
    expect(t.fetch.tiles()[0].params).toMatchObject({
      family: "wecstd",
      fields: "wind_speed_mean",
      asset: "wec1",
    });
  });

  test("a custom label overrides the catalogue label", async () => {
    const t = mountTile(
      {
        metric: "custom",
        family: "wecstd",
        field: "wind_speed_mean",
        label: "Average wind",
      },
      readings({ wind_speed_mean: 5 }),
    );
    await settle();
    expect(text(t.host, "label")).toBe("Average wind");
  });

  test('an unknown field or data set shows "Measurement unavailable" and makes no data request', async () => {
    for (const over of [{ field: "nope" }, { family: "nope" }]) {
      const t = mountTile(
        Object.assign(
          { metric: "custom", family: "wecstd", field: "wind_speed_mean" },
          over,
        ),
        readings({}),
      );
      await settle();
      expect(text(t.host, "label")).toBe("Measurement unavailable");
      expect(t.root().classList.contains("is-error")).toBe(true);
      expect(t.fetch.tiles()).toHaveLength(0);
    }
  });

  test("an unfinished custom measurement prompts for a choice (shown in the editor preview)", async () => {
    const t = mountTile(
      { metric: "custom", family: "", field: "" },
      readings({}),
    );
    await settle();
    expect(text(t.host, "label")).toBe("Choose a measurement");
    expect(t.root().classList.contains("is-error")).toBe(true);
    expect(t.fetch.calls).toHaveLength(0);
  });

  test("an unknown preset key behaves like an unfinished one", async () => {
    const t = mountTile({ metric: "bogus" }, readings({}));
    await settle();
    expect(text(t.host, "label")).toBe("Choose a measurement");
  });
});

describe("stale and failed data", () => {
  test("data older than 3 minutes is dimmed and says when the last reading was", async () => {
    const t = mountTile({}, readings(POWER, { age: 200 }));
    await settle();
    expect(t.root().classList.contains("is-stale")).toBe(true);
    expect(text(t.host, "detail")).toBe("Data delayed – last reading 11:56:40");
    expect(valueText(t.host)).toBe("1,234"); // the last known value is still shown
  });

  test("fresh data clears the stale state again", async () => {
    let age = 400;
    const t = mountTile({}, (c) => readings(POWER, { age })(c));
    await settle();
    expect(t.root().classList.contains("is-stale")).toBe(true);
    age = 0;
    await tick(2000);
    expect(t.root().classList.contains("is-stale")).toBe(false);
  });

  test('a failed request shows the error state and "Data unavailable", then recovers', async () => {
    let fail = true;
    const t = mountTile({}, (c) =>
      R.isTile(c) && fail
        ? jsonResponse({ error: "down" }, 502)
        : readings(POWER)(c),
    );
    await settle();
    expect(t.root().classList.contains("is-error")).toBe(true);
    expect(text(t.host, "detail")).toBe("Data unavailable");
    fail = false;
    await tick(4000);
    expect(t.root().classList.contains("is-error")).toBe(false);
    expect(valueText(t.host)).toBe("1,234");
  });
});

describe("lifecycle", () => {
  test("destroy empties the host and stops all requests and updates", async () => {
    const t = mountTile({}, readings(POWER));
    await settle();
    const n = t.fetch.tiles().length;
    t.mounted.destroy();
    expect(t.host.innerHTML).toBe("");
    await tick(20000);
    expect(t.fetch.tiles()).toHaveLength(n);
  });

  test("destroying before the catalogue arrives (custom) does not start polling", async () => {
    const t = mountTile(
      { metric: "custom", family: "wecstd", field: "wind_speed_mean" },
      readings({ wind_speed_mean: 5 }),
    );
    t.mounted.destroy();
    await settle();
    expect(t.fetch.tiles()).toHaveLength(0);
  });

  test("remounting with new settings replaces the old tile cleanly", async () => {
    const t = mountTile(
      {},
      readings({ aggregate_active_power: 1, aggregate_wind_speed: 8 }),
    );
    await settle();
    t.mounted.destroy();
    const again = t.api.mountReading(t.host, config({ metric: "wind_speed" }));
    await settle();
    expect(t.host.querySelectorAll(".acewd-r")).toHaveLength(1);
    expect(valueText(t.host)).toBe("8");
    again.destroy();
  });

  test("works inside another document, such as the block editor iframe", async () => {
    const frame = document.implementation.createHTMLDocument("editor");
    const t = mountTile({}, readings(POWER), frame);
    await settle();
    expect(t.root().ownerDocument).toBe(frame);
    expect(t.host.querySelector(".acewd-r__value").ownerDocument).toBe(frame);
    expect(valueText(t.host)).toBe("1,234");
  });
});

describe("several tiles on one page", () => {
  function page(configs, handler) {
    document.body.innerHTML = "";
    const hosts = configs.map((c) => {
      const el = document.createElement("div");
      el.className = "acewd-reading";
      el.setAttribute("data-config", JSON.stringify(config(c)));
      document.body.appendChild(el);
      return el;
    });
    const fetch = H.installFetch(handler);
    let api;
    jest.isolateModules(() => {
      api = require("../../src/reading/reading-view");
    });
    const mounted = api.initReadings();
    return { hosts, fetch, mounted, api };
  }

  test("initReadings mounts every container once and marks it", async () => {
    const p = page(
      [{}, { metric: "wind_speed" }],
      readings({ aggregate_active_power: 5, aggregate_wind_speed: 6 }),
    );
    await settle();
    expect(p.mounted).toHaveLength(2);
    p.hosts.forEach((h) => expect(h.getAttribute("data-mounted")).toBe("1"));
    expect(p.api.initReadings()).toHaveLength(0); // second call finds nothing new
    expect(p.hosts.map((h) => valueText(h))).toEqual(["5", "6"]);
  });

  test("tiles on the same data set share one request however many there are", async () => {
    const p = page(
      [
        {},
        { metric: "wind_speed" },
        { metric: "wind_direction" },
        { metric: "power_pct" },
      ],
      readings({
        aggregate_active_power: 1,
        aggregate_wind_speed: 2,
        aggregate_wind_direction: 3,
      }),
    );
    await settle();
    expect(p.fetch.tiles()).toHaveLength(1);
    expect(p.fetch.tiles()[0].params.fields.split(",").sort()).toEqual([
      "aggregate_active_power",
      "aggregate_wind_direction",
      "aggregate_wind_speed",
    ]);
    await tick(2000);
    expect(p.fetch.tiles()).toHaveLength(2); // one request per refresh for all four tiles
  });

  test("a turbine tile adds one more request, not one per tile", async () => {
    const p = page(
      [{}, { metric: "rotor_speed" }, { metric: "rotor_speed", layout: "top" }],
      readings({ aggregate_active_power: 1, wec_rotor_speed: 9 }),
    );
    await settle();
    expect(
      p.fetch
        .tiles()
        .map((c) => c.params.family)
        .sort(),
    ).toEqual(["site_instantaneous", "wec_instantaneous"]);
  });

  test("containers with missing or broken config are ignored without errors", () => {
    document.body.innerHTML =
      '<div class="acewd-reading"></div><div class="acewd-reading" data-config="{not json"></div>';
    H.installFetch();
    let api;
    jest.isolateModules(() => {
      api = require("../../src/reading/reading-view");
    });
    expect(api.initReadings()).toHaveLength(0);
  });
});

describe("front-end entry point", () => {
  const load = () =>
    jest.isolateModules(() => {
      require("../../src/reading/view-main");
    });
  const container = () => {
    document.body.innerHTML =
      '<div class="acewd-reading" data-config=\'' +
      JSON.stringify(config({})) +
      "'></div>";
    return document.querySelector(".acewd-reading");
  };

  test("mounts immediately when the document is already loaded", async () => {
    const el = container();
    H.installFetch(readings(POWER));
    load();
    await settle();
    expect(el.getAttribute("data-mounted")).toBe("1");
    expect(valueText(el)).toBe("1,234");
  });

  test("waits for DOMContentLoaded while the document is still loading", async () => {
    const el = container();
    const f = H.installFetch(readings(POWER));
    const state = jest
      .spyOn(document, "readyState", "get")
      .mockReturnValue("loading");
    load();
    await settle();
    expect(f.calls).toHaveLength(0);
    expect(el.getAttribute("data-mounted")).toBeNull();
    state.mockReturnValue("interactive");
    document.dispatchEvent(new Event("DOMContentLoaded"));
    await settle();
    expect(el.getAttribute("data-mounted")).toBe("1");
  });
});
