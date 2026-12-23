// Card tests: `node --test tests/*.mjs` – no npm dependencies.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const SOURCE = readFileSync(new URL("../dist/house-lights-card.js", import.meta.url), "utf8");

// ------------------------------------------------------------ minimal DOM stub

class FakeEl {
  constructor(tag = "div") {
    this.tagName = tag.toUpperCase();
    this.className = "";
    this._text = "";
    this.attributes = {};
    this.children = [];
    this.listeners = {};
    const props = {};
    this.style = { setProperty: (k, v) => (props[k] = v), getPropertyValue: (k) => props[k] || "", _props: props };
  }
  set textContent(v) { this._text = String(v); this.children = []; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(""); }
  set innerHTML(v) { this.children = []; this._text = ""; }
  setAttribute(k, v) { this.attributes[k] = String(v); }
  getAttribute(k) { return this.attributes[k]; }
  addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
  click() { (this.listeners.click || []).forEach((fn) => fn({})); }
  appendChild(c) { this.children.push(c); return c; }
  matches(sel) {
    if (sel.startsWith(".")) return sel.slice(1).split(".").every((c) => this.className.split(" ").includes(c));
    return this.tagName === sel.toUpperCase();
  }
  querySelectorAll(sel) {
    const out = [];
    const walk = (n) => n.children.forEach((c) => { if (c.matches(sel)) out.push(c); walk(c); });
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}

function makeContext(extra = {}) {
  const registry = new Map();
  class HTMLElement {
    constructor() { this.dispatched = []; this.children = []; }
    attachShadow() { this.shadowRoot = new FakeEl("#shadow"); return this.shadowRoot; }
    dispatchEvent(ev) { this.dispatched.push(ev); return true; }
    appendChild(c) { this.children.push(c); return c; }
  }
  const ctx = {
    console: { info() {}, error(...a) { ctx.__errors.push(a); }, warn() {} },
    __errors: [],
    HTMLElement,
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
    customElements: {
      get: (t) => registry.get(t),
      define: (t, c) => { if (registry.has(t)) throw new Error(`already defined: ${t}`); registry.set(t, c); },
      whenDefined: () => new Promise(() => {}),
    },
    document: { createElement: (t) => { const C = registry.get(t); return C ? new C() : new FakeEl(t); } },
    setInterval: () => 1,
    setTimeout: (fn, ms) => { ctx.__timeouts.push({ fn, ms }); return ctx.__timeouts.length; },
    clearTimeout: () => {},
    __timeouts: [],
    clearInterval: () => {},
    Intl, Date, Math, JSON, Number, String, Object, Array, Promise, Error, RegExp, Set, parseFloat, isFinite,
    ...extra,
  };
  ctx.window = ctx;
  return vm.createContext(ctx);
}

function loadCard() {
  const ctx = makeContext({ module: { exports: {} } });
  vm.runInContext(SOURCE, ctx, { filename: "house-lights-card.js" });
  return ctx;
}

// ------------------------------------------------------------ mock hass

// ------------------------------------------------------------ mock hass

const NOW = Date.parse("2026-11-28T18:00:00Z");
const ago = (min) => new Date(NOW - min * 60000).toISOString();
const AREAS = { flur: "Flur", kueche: "Küche", wohnen: "Wohnzimmer", keller: "Keller", buero: "Büro" };

// items: [entity_id, area, state, attributes, { minutes, device, deviceInfo, entity }]
function mkHass(items, opts = {}) {
  const hass = {
    locale: { language: opts.lang || "de" }, language: opts.lang || "de",
    areas: {}, devices: {}, entities: {}, states: {},
    calls: [],
    callService(domain, service, data) {
      hass.calls.push({ domain, service, data });
      return opts.callResult ? opts.callResult() : Promise.resolve();
    },
  };
  for (const [a, name] of Object.entries(AREAS)) hass.areas[a] = { area_id: a, name };
  for (const [id, area, state, attributes = {}, extra = {}] of items) {
    const dev = extra.device || `dev_${id}`;
    if (!hass.devices[dev]) hass.devices[dev] = { id: dev, area_id: area || null, ...(extra.deviceInfo || {}) };
    hass.entities[id] = { entity_id: id, device_id: dev, platform: "zha", ...(extra.entity || {}) };
    hass.states[id] = { entity_id: id, state, attributes, last_changed: ago(extra.minutes || 0) };
  }
  return hass;
}

const light = (id, area, state, name, minutes, attrs = {}, extra = {}) =>
  [`light.${id}`, area, state, { friendly_name: name, ...attrs }, { minutes, ...extra }];
const plug = (id, area, state, name, minutes, extra = {}) =>
  [`switch.${id}`, area, state, { device_class: "outlet", friendly_name: name }, { minutes, ...extra }];

const HOUSE_ITEMS = () => [
  light("flur_decke", "flur", "on", "Flur Deckenlicht", 3, {}),
  light("kueche_decke", "kueche", "on", "Küche Deckenlicht", 40, { brightness: 128 }),
  light("kueche_insel", "kueche", "off", "Küche Kochinsel", 90),
  light("wohnen_stehlampe", "wohnen", "off", "Wohnzimmer Stehlampe", 120),
  plug("kueche_kaffee", "kueche", "on", "Küche Kaffeemaschine", 25),
  ["sensor.kueche_kaffee_power", "kueche", "1250", { device_class: "power", unit_of_measurement: "W" }, { device: "dev_switch.kueche_kaffee" }],
  plug("keller_repeater", "keller", "on", "Keller Repeater", 9000),
  light("keller_bewegung", "keller", "on", "Keller Licht", 1),
  ["automation.alles_aus", null, "on", { friendly_name: "Alles aus" }, {}],
];
const HOUSE = () => mkHass(HOUSE_ITEMS());

function render(ctx, config, hass, now = NOW) {
  const Card = ctx.customElements.get("house-lights-card");
  const card = new Card();
  const realNow = ctx.Date.now;
  ctx.Date.now = () => now;
  try {
    card.setConfig(config);
    card.hass = hass;
  } finally {
    ctx.Date.now = realNow;
  }
  return snapshot(card);
}

function snapshot(card) {
  const r = card.shadowRoot;
  const all = (s) => r.querySelectorAll(s);
  const one = (s) => r.querySelector(s);
  const txt = (s) => one(s) && one(s).textContent;
  return {
    card,
    root: r,
    text: r.textContent,
    badge: txt(".badge"),
    badgeClass: one(".badge") && one(".badge").className,
    rows: all(".row").map((e) => ({
      icon: e.children[0].getAttribute("icon"),
      title: e.querySelector(".row-title").textContent,
      meta: e.querySelector(".row-meta") ? e.querySelector(".row-meta").textContent : "",
      time: e.querySelector(".row-time").textContent,
      el: e,
    })),
    button: one(".off"),
    buttonText: txt(".off"),
    allOff: txt(".all-off"),
    hiddenOn: txt(".hidden-on"),
    error: txt(".off-error"),
    warning: txt(".warning"),
    empty: txt(".hint-empty"),
  };
}

// A context whose Date.now is swappable (the vm context gets its own Date wrapper)
function loadCardNow() {
  const D = class extends Date {};
  D.now = () => NOW;
  const ctx = makeContext({ module: { exports: {} }, Date: D });
  vm.runInContext(SOURCE, ctx, { filename: "house-lights-card.js" });
  return ctx;
}

const plain = (v) => JSON.parse(JSON.stringify(v));
const flush = () => new Promise((r) => setImmediate(r));

// ------------------------------------------------------------ old WebViews

test("card evaluates as a classic script in one shared context, twice", () => {
  const ctx = makeContext();
  vm.runInContext(SOURCE, ctx);
  vm.runInContext(SOURCE, ctx);
  assert.ok(ctx.customElements.get("house-lights-card"));
  assert.ok(ctx.customElements.get("house-lights-card-editor"));
  assert.equal(ctx.window.customCards.filter((c) => c.type === "house-lights-card").length, 1);
});

test("source uses no syntax newer than ES2019", () => {
  const code = SOURCE.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  const forbidden = [
    [/\?\.(?!\d)/, "optional chaining ?."],
    [/\?\?/, "nullish coalescing ??"],
    [/(\|\||&&)=/, "logical assignment"],
    [/\.at\(/, ".at()"],
    [/\.replaceAll\(/, "replaceAll"],
    [/\.replaceChildren\(/, "replaceChildren"],
    [/this\.#\w|^\s*(static\s+)?#\w+\s*[=(;]/m, "#private class members"],
    [/\(\?<[=!]/, "regex lookbehind"],
  ];
  for (const [re, name] of forbidden) assert.doesNotMatch(code, re, `forbidden syntax: ${name}`);
});

test("whole file is wrapped in its own function scope", () => {
  const code = SOURCE.replace(/^\s*\/\*[\s\S]*?\*\/\s*/, "").trim();
  assert.match(code, /^\(function \(\) \{/);
  assert.match(code, /\}\)\(\);$/);
});

test("every color-mix() has a plain fallback right before it, no gap/inset", () => {
  const lines = SOURCE.split(";").map((s) => s.trim());
  lines.forEach((l, i) => {
    if (!/background:\s*color-mix/.test(l)) return;
    assert.match(lines[i - 1], /background:\s*rgba?\(/, `missing fallback before: ${l}`);
  });
  assert.doesNotMatch(SOURCE, /[\s{;]gap\s*:/);
  assert.doesNotMatch(SOURCE, /[\s{;]inset\s*:/);
});

// ------------------------------------------------------------ helpers

test("power states, durations, watts, names, off services", () => {
  const { powerState, duration, formatWatts, shortName, offService } = loadCard().module.exports;
  const h = mkHass([light("a", "flur", "on", "A"), light("b", "flur", "off", "B"), light("c", "flur", "unavailable", "C")]);
  assert.deepEqual(["a", "b", "c", "x"].map((x) => powerState(h, `light.${x}`)), ["on", "off", "unknown", "unknown"]);
  const t = { just_now: "gerade eben" };
  assert.deepEqual([0.5, 5, 70, 120, 1500].map((m) => duration(m * 60000, t)), ["gerade eben", "5 min", "1 h 10 min", "2 h", "1 d 1 h"]);
  assert.deepEqual([undefined, 4.4, 1250, 2000].map(formatWatts), ["", "4 W", "1.3 kW", "2 kW"]);
  assert.equal(shortName("Küche Deckenlicht", "Küche"), "Deckenlicht");
  assert.equal(shortName("Küche", "Küche"), "Küche");
  assert.deepEqual(JSON.parse(JSON.stringify(offService("automation.alles_aus"))),
    { domain: "automation", service: "trigger", data: { entity_id: "automation.alles_aus" } });
  assert.equal(offService("script.x").service, "turn_on");
  assert.equal(offService("scene.x").service, "turn_on");
  assert.equal(offService("button.x").service, "press");
  assert.equal(offService("light.x"), undefined);
  assert.equal(offService(""), undefined);
});

// ------------------------------------------------------------ discovery

test("lights: every light in the registry, no groups, no hidden or config entities", () => {
  const { candidates } = loadCard().module.exports;
  const h = mkHass([
    light("decke", "flur", "on", "Decke"),
    light("gruppe", "flur", "on", "Gruppe", 0, { entity_id: ["light.decke"] }),
    light("helper", "flur", "on", "Helper-Gruppe", 0, {}, { entity: { platform: "group" } }),
    light("versteckt", "flur", "on", "Versteckt", 0, {}, { entity: { hidden_by: "user" } }),
    light("status_led", "flur", "on", "Status-LED", 0, {}, { entity: { entity_category: "config" } }),
  ]);
  delete h.states["light.nur_registry"];
  h.entities["light.nur_registry"] = { entity_id: "light.nur_registry" };
  assert.deepEqual(plain(candidates(h, {}).map((c) => c.entity)), ["light.decke"]);
});

test("outlets: device class outlet, or a plug-like name or model; other switches not", () => {
  const { candidates } = loadCard().module.exports;
  const h = mkHass([
    plug("kaffee", "kueche", "on", "Kaffee"),
    ["switch.tv", "wohnen", "on", { friendly_name: "TV" }, { deviceInfo: { name: "Steckdose TV" } }],
    ["switch.shelly", "buero", "on", { friendly_name: "Shelly" }, { deviceInfo: { model: "Shelly Plug S" } }],
    ["switch.zwischen", "buero", "on", { friendly_name: "Zwischenstecker Drucker" }],
    ["switch.kindersicherung", "kueche", "off", { friendly_name: "Kaffee Kindersicherung" }, { device: "dev_switch.kaffee", entity: { entity_category: "config" } }],
    ["switch.rasen_automatik", "wohnen", "on", { friendly_name: "Rasen Automatik" }],
    ["switch.vpn", null, "on", { friendly_name: "Fritz!Box VPN" }],
  ]);
  assert.deepEqual(plain(candidates(h, {}).map((c) => [c.entity, c.kind])), [
    ["switch.kaffee", "outlet"], ["switch.tv", "outlet"], ["switch.shelly", "outlet"], ["switch.zwischen", "outlet"],
  ]);
});

test("lights, outlets and extra_entities lists replace or extend discovery", () => {
  const { candidates } = loadCard().module.exports;
  const h = HOUSE();
  h.states["switch.relais_garten"] = { state: "on", attributes: { friendly_name: "Garten" } };
  const got = candidates(h, { lights: ["light.flur_decke"], outlets: [], extra_entities: ["switch.relais_garten", "light.flur_decke"] });
  assert.deepEqual(plain(got.map((c) => [c.entity, c.kind])), [["light.flur_decke", "light"], ["switch.relais_garten", "other"]]);
});

// ------------------------------------------------------------ card

test("whole house: on devices by area, lights first, brightness and power", () => {
  const r = render(loadCardNow(), { off_entity: "automation.alles_aus" }, HOUSE());
  assert.equal(r.badge, "5 an");
  assert.match(r.badgeClass, /\bon\b/);
  assert.deepEqual(r.rows.map((x) => [x.title, x.meta, x.time]), [
    ["Flur", "Deckenlicht", "3 min"],
    ["Keller", "Licht", "1 min"],
    ["Keller", "Repeater", "6 d 6 h"],
    ["Küche", "Deckenlicht · 50 %", "40 min"],
    ["Küche", "Kaffeemaschine", "25 min1.3 kW"],
  ]);
  assert.equal(r.rows[4].icon, "mdi:power-socket-de");
  assert.equal(r.rows[0].icon, "mdi:lightbulb-on");
  assert.equal(r.buttonText, "Alles ausschalten");
});

test("motion lights and repeater plugs are hidden with exclude_entities", () => {
  const cfg = { exclude_entities: ["light.keller_bewegung", "switch.keller_repeater"] };
  const r = render(loadCardNow(), cfg, HOUSE());
  assert.equal(r.badge, "3 an");
  assert.ok(!/Keller/.test(r.text));
  assert.equal(r.hiddenOn, null);
  const r2 = render(loadCardNow(), { ...cfg, show_hidden: true }, HOUSE());
  assert.equal(r2.hiddenOn, "2 ausgeblendet an");
});

test("areas and exclude_areas", () => {
  assert.deepEqual(render(loadCardNow(), { areas: ["kueche"] }, HOUSE()).rows.map((x) => x.meta),
    ["Deckenlicht · 50 %", "Kaffeemaschine"]);
  assert.equal(render(loadCardNow(), { exclude_areas: ["keller", "kueche"] }, HOUSE()).badge, "1 an");
});

test("all off: green badge, one summary line, no button", () => {
  const h = HOUSE();
  for (const id of Object.keys(h.states)) if (/^(light|switch)\./.test(id)) h.states[id].state = "off";
  h.states["light.flur_decke"].state = "unavailable";
  const r = render(loadCardNow(), { off_entity: "automation.alles_aus" }, h);
  assert.equal(r.badge, "Alles aus");
  assert.match(r.badgeClass, /good/);
  assert.equal(r.allOff, "Alle 6 Lichter und Steckdosen aus");
  assert.equal(r.button, null);
  assert.equal(r.rows.length, 0);
});

test("no off_entity: no button", () => {
  assert.equal(render(loadCardNow(), {}, HOUSE()).button, null);
});

test("off button triggers the automation and waits until everything is off", async () => {
  const ctx = loadCardNow();
  const h = HOUSE();
  const r = render(ctx, { off_entity: "automation.alles_aus" }, h);
  r.button.click();
  assert.deepEqual(JSON.parse(JSON.stringify(h.calls)),
    [{ domain: "automation", service: "trigger", data: { entity_id: "automation.alles_aus" } }]);
  let s = snapshot(r.card);
  assert.equal(s.buttonText, "Wird ausgeschaltet …");
  s.button.click();
  assert.equal(h.calls.length, 1, "no second call while pending");

  // the automation turned everything off
  const off = HOUSE();
  for (const id of Object.keys(off.states)) if (/^(light|switch)\./.test(id)) off.states[id].state = "off";
  r.card.hass = off;
  s = snapshot(r.card);
  assert.equal(s.badge, "Alles aus");
  assert.equal(s.button, null);

  // something is switched on again later: the button is back to normal
  r.card.hass = HOUSE();
  assert.equal(snapshot(r.card).buttonText, "Alles ausschalten");
  await flush();
});

test("pending ends after a timeout even if something stays on", () => {
  const ctx = loadCardNow();
  const r = render(ctx, { off_entity: "script.alles_aus" }, HOUSE());
  r.button.click();
  assert.equal(snapshot(r.card).buttonText, "Wird ausgeschaltet …");
  const last = ctx.__timeouts[ctx.__timeouts.length - 1];
  assert.ok(last.ms >= 15000);
  ctx.Date.now = () => NOW + last.ms;
  last.fn();
  assert.equal(snapshot(r.card).buttonText, "Alles ausschalten");
});

test("confirm: first tap arms, second tap runs, arming runs out", () => {
  const ctx = loadCardNow();
  const h = HOUSE();
  const r = render(ctx, { off_entity: "automation.alles_aus", confirm: true }, h);
  r.button.click();
  assert.equal(h.calls.length, 0);
  let s = snapshot(r.card);
  assert.equal(s.buttonText, "Nochmal tippen zum Ausschalten");
  assert.match(s.button.className, /armed/);

  const t = ctx.__timeouts[ctx.__timeouts.length - 1];
  ctx.Date.now = () => NOW + t.ms;
  t.fn();
  s = snapshot(r.card);
  assert.equal(s.buttonText, "Alles ausschalten");
  s.button.click();
  snapshot(r.card).button.click();
  assert.equal(h.calls.length, 1);
});

test("a failed call is shown and the button is usable again", async () => {
  const h = HOUSE();
  const failing = mkHass([], { callResult: () => Promise.reject(new Error("Automation ist deaktiviert")) });
  h.callService = failing.callService;
  const r = render(loadCardNow(), { off_entity: "automation.alles_aus" }, h);
  r.button.click();
  await flush();
  const s = snapshot(r.card);
  assert.equal(s.error, "Ausschalten fehlgeschlagen: Automation ist deaktiviert");
  assert.equal(s.buttonText, "Alles ausschalten");
});

test("English strings", () => {
  const r = render(loadCardNow(), { off_entity: "automation.alles_aus", show_hidden: true, exclude_entities: ["switch.keller_repeater"] },
    mkHass(HOUSE_ITEMS(), { lang: "en" }));
  assert.equal(r.badge, "4 on");
  assert.equal(r.buttonText, "Turn everything off");
  assert.equal(r.hiddenOn, "1 hidden on");
  assert.match(r.text, /Lights & outlets/);
});

test("nothing found shows a hint, not an empty card", () => {
  const r = render(loadCardNow(), {}, mkHass([]));
  assert.match(r.empty, /Keine Lichter oder Steckdosen/);
});

test("names are set as text, never parsed as HTML", () => {
  const h = mkHass([light("x", null, "on", "<img src=x onerror=alert(1)>")]);
  const r = render(loadCardNow(), {}, h);
  assert.equal(r.rows[0].title, "<img src=x onerror=alert(1)>");
  assert.equal(r.root.querySelectorAll("img").length, 0);
});

test("room view: one row per room with the number of devices on", () => {
  const r = render(loadCardNow(), { view: "rooms", off_entity: "automation.alles_aus" }, HOUSE());
  assert.equal(r.badge, "5 an");
  assert.deepEqual(r.rows.map((x) => [x.title, x.meta, x.time]), [
    ["Flur", "", "1 an"],
    ["Keller", "", "2 an"],
    ["Küche", "", "2 an"],
  ]);
  assert.ok(!/Deckenlicht|Kaffeemaschine/.test(r.text));
  assert.equal(r.buttonText, "Alles ausschalten");
  assert.equal(r.card.getCardSize(), 2 + 3 + 1);
});

test("room view: hidden devices are not counted, devices without an area get their own row", () => {
  const h = mkHass([...HOUSE_ITEMS(), light("lose", null, "on", "Lichterkette", 5)]);
  const cfg = { view: "rooms", exclude_entities: ["light.keller_bewegung", "switch.keller_repeater"] };
  const r = render(loadCardNow(), cfg, h);
  assert.deepEqual(r.rows.map((x) => [x.title, x.time]), [["Flur", "1 an"], ["Küche", "2 an"], ["Ohne Bereich", "1 an"]]);
});

test("room view: a tap on a room lists its devices, a second tap closes it", () => {
  const r = render(loadCardNow(), { view: "rooms" }, HOUSE());
  r.rows[2].el.click();
  let s = snapshot(r.card);
  assert.deepEqual(s.rows.map((x) => [x.title, x.meta, x.time]), [
    ["Flur", "", "1 an"],
    ["Keller", "", "2 an"],
    ["Küche", "", "2 an"],
    ["Deckenlicht", "50 %", "40 min"],
    ["Kaffeemaschine", "", "25 min1.3 kW"],
  ]);
  assert.equal(s.rows[2].el.getAttribute("aria-expanded"), "true");
  assert.equal(r.card.getCardSize(), 2 + 5);
  s.rows[3].el.click();
  assert.equal(r.card.dispatched.pop().detail.entityId, "light.kueche_decke");
  s.rows[2].el.click();
  s = snapshot(r.card);
  assert.equal(s.rows.length, 3);
  assert.equal(r.card.dispatched.length, 0);
});

test("room view: all off looks like the device view", () => {
  const h = HOUSE();
  for (const id of Object.keys(h.states)) if (/^(light|switch)\./.test(id)) h.states[id].state = "off";
  const r = render(loadCardNow(), { view: "rooms" }, h);
  assert.equal(r.badge, "Alles aus");
  assert.equal(r.rows.length, 0);
  assert.equal(r.allOff, "Alle 7 Lichter und Steckdosen aus");
});

test("tap on a row opens more-info", () => {
  const r = render(loadCardNow(), {}, HOUSE());
  r.rows[0].el.click();
  const ev = r.card.dispatched.pop();
  assert.equal(ev.type, "hass-more-info");
  assert.equal(ev.detail.entityId, "light.flur_decke");
});

test("durations move on without a state change", () => {
  const ctx = loadCardNow();
  const r = render(ctx, {}, HOUSE());
  ctx.Date.now = () => NOW + 60 * 60000;
  r.card._safeUpdate();
  assert.equal(r.root.querySelector(".row-time").textContent, "1 h 3 min");
});

test("render errors are shown inside the card", () => {
  const h = HOUSE();
  Object.defineProperty(h, "areas", { get() { throw new Error("boom"); } });
  const r = render(loadCardNow(), {}, h);
  assert.match(r.warning, /boom/);
});

test("invalid config is rejected, empty config is fine", () => {
  const Card = loadCard().customElements.get("house-lights-card");
  assert.throws(() => new Card().setConfig({ exclude_entities: 5 }), /must be a list/);
  assert.throws(() => new Card().setConfig({ off_entity: "light.flur" }), /automation, script, scene or button/);
  assert.throws(() => new Card().setConfig({ view: "floors" }), /'devices' or 'rooms'/);
  assert.doesNotThrow(() => new Card().setConfig({ view: "rooms" }));
  assert.doesNotThrow(() => new Card().setConfig({ view: "devices" }));
  assert.doesNotThrow(() => new Card().setConfig({ type: "custom:house-lights-card" }));
  assert.doesNotThrow(() => new Card().setConfig({ off_entity: "automation.alles_aus", exclude_entities: "light.x" }));
  assert.deepEqual({ ...Card.getStubConfig() }, {});
});

test("grid and layout options", () => {
  const Card = loadCard().customElements.get("house-lights-card");
  const c = new Card();
  assert.equal(c.getGridOptions().columns, 6);
  assert.equal(c.getLayoutOptions().grid_columns, 2);
});

// ------------------------------------------------------------ editor

test("editor drops empty and default values", () => {
  const ctx = loadCard();
  const Editor = ctx.customElements.get("house-lights-card-editor");
  const ed = new Editor();
  ed.setConfig({ title: "X" });
  ed.hass = mkHass([]);
  ed._onFormValue({ title: "", areas: [], lights: [], confirm: false, show_hidden: false,
    off_entity: "automation.alles_aus", exclude_entities: ["light.keller_bewegung"] });
  const cfg = ed.dispatched.pop().detail.config;
  assert.deepEqual(JSON.parse(JSON.stringify(cfg)), { off_entity: "automation.alles_aus", exclude_entities: ["light.keller_bewegung"] });
});

test("editor: view is a dropdown, rooms is kept and the default devices is dropped", () => {
  const ctx = loadCard();
  const Editor = ctx.customElements.get("house-lights-card-editor");
  const ed = new Editor();
  ed.setConfig({});
  ed.hass = mkHass([]);
  const view = ed._schema().find((s) => s.name === "view");
  assert.deepEqual(plain(view.selector.select.options), [
    { value: "devices", label: "Einzelgeräte" },
    { value: "rooms", label: "Raumansicht (nur Raum und Anzahl)" },
  ]);
  ed._onFormValue({ view: "rooms" });
  assert.deepEqual(plain(ed.dispatched.pop().detail.config), { view: "rooms" });
  ed._onFormValue({ view: "devices" });
  assert.deepEqual(plain(ed.dispatched.pop().detail.config), {});
});
