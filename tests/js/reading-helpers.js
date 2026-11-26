/** Fixtures for the live-reading tile tests. */
const H = require("./helpers");
const { NOW_S, REST, dataResponse, installFetch, makeFakeUPlot } = H;
const { DEFAULT_ATTRS } = require("../../src/reading/block-model");

const ENV = { rest: REST, ratedKw: 4200, liveRefresh: 2, tz: "UTC" };

/** Block config (attributes + site settings). */
const config = (over) => Object.assign({}, DEFAULT_ATTRS, ENV, over || {});

const isTile = (c) => c.path === "data" && c.params.limit;

/**
 * A fetch handler answering tile requests with the given newest readings, e.g.
 * readings({ aggregate_active_power: 1234.4, wec_rotor_speed: 12 }, { age: 0 }).
 * Fields not mentioned come back as nulls. The newest of the 5 rows carries the value.
 */
function readings(values, opts) {
  opts = opts || {};
  return (c) => {
    if (!isTile(c)) return undefined;
    const fields = c.params.fields.split(",");
    const col = (f) => {
      const v = values[f];
      return Array.isArray(v)
        ? v
        : [null, null, null, null, v === undefined ? null : v];
    };
    const series = {};
    fields.forEach((f) => {
      series[f] = col(f);
    });
    return dataResponse(c.params.family, c.params.resolution, fields, {
      rows: 5,
      end: NOW_S - (opts.age || 0),
      values: series,
    });
  };
}

/** Load a fresh copy of the reading modules and mount one tile into a new host element. */
function mountTile(cfgOver, handler, doc) {
  const d = doc || document;
  const host = d.createElement("div");
  host.className = "acewd-reading";
  d.body.appendChild(host);
  const fetch = installFetch(handler);
  let api;
  jest.isolateModules(() => {
    api = Object.assign({}, require("../../src/reading/reading-view"), {
      hubs: require("../../src/reading/readings"),
    });
  });
  const mounted = api.mountReading(host, config(cfgOver));
  return {
    host,
    fetch,
    api,
    mounted,
    root: () => host.querySelector(".acewd-r"),
  };
}

/** Text helpers for a mounted tile. */
const text = (host, cls) => {
  const e = host.querySelector(".acewd-r__" + cls);
  return e ? e.textContent : null;
};
const valueText = (host) => {
  const e = host.querySelector(".acewd-r__value");
  return e ? e.firstChild.textContent : null;
};
const unitText = (host) => {
  const e = host.querySelector(".acewd-r__unit");
  return e ? e.textContent : null;
};
const iconVar = (host, name) => {
  const i = host.querySelector(".acewd-r__icon");
  return i ? i.style.getPropertyValue(name) : null;
};

module.exports = {
  ENV,
  config,
  readings,
  mountTile,
  isTile,
  text,
  valueText,
  unitText,
  iconVar,
};

/* ---------- Web Animations API and matchMedia fakes (jsdom has neither) ---------- */

/**
 * Install a fake Element.prototype.animate that records every animation and how its playbackRate changes.
 * It refuses the operations that would restart or jump an animation (setting currentTime/startTime, finish).
 */
function installWaapi() {
  const anims = [];
  Element.prototype.animate = function (keyframes, options) {
    const history = [];
    let rate = 1;
    const forbid = (what) => () => {
      throw new Error("An icon animation must never " + what);
    };
    const a = {
      target: this,
      keyframes,
      options,
      history,
      cancel: jest.fn(),
      finish: forbid("be finished"),
      reverse: forbid("be reversed"),
    };
    Object.defineProperty(a, "playbackRate", {
      get: () => rate,
      set: (v) => {
        rate = v;
        history.push(v);
      },
    });
    Object.defineProperty(a, "currentTime", {
      get: () => 0,
      set: forbid("have its position set (that restarts the cycle)"),
    });
    Object.defineProperty(a, "startTime", {
      get: () => 0,
      set: forbid("have its start time set (that restarts the cycle)"),
    });
    anims.push(a);
    return a;
  };
  return {
    anims,
    /** Animations on elements matching a selector (e.g. '.acewd-blades'). */
    on: (root, selector) =>
      anims.filter(
        (a) => a.target.matches(selector) && root.contains(a.target),
      ),
    live: () => anims.filter((a) => a.cancel.mock.calls.length === 0),
  };
}

/** Install a fake window.matchMedia for prefers-reduced-motion; returns a controller. */
function installReducedMotion(initial) {
  let matches = !!initial;
  const listeners = [];
  const mql = {
    get matches() {
      return matches;
    },
    addEventListener: jest.fn((t, f) => listeners.push(f)),
    removeEventListener: jest.fn((t, f) => {
      const i = listeners.indexOf(f);
      if (i >= 0) listeners.splice(i, 1);
    }),
  };
  window.matchMedia = jest.fn(() => mql);
  return {
    mql,
    listeners,
    set(v) {
      matches = !!v;
      listeners.slice().forEach((f) => f({ matches }));
    },
  };
}

module.exports.installWaapi = installWaapi;
module.exports.installReducedMotion = installReducedMotion;
