/**
 * House Lights Card – a Home Assistant dashboard card that shows which lights
 * and outlets are still on, with one button that runs your "all off"
 * automation, script or scene.
 * https://github.com/yannick80/ha-house-lights-card
 *
 * Plain custom element, no build step and no dependencies. Lights are the
 * light entities of the entity registry (no groups), outlets are switches with
 * the device_class outlet or a plug-like name or model. No configuration
 * needed; motion-controlled lights and always-on plugs (e.g. Zigbee repeaters)
 * are hidden with exclude_entities.
 */

(function () {
"use strict";

const VERSION = "0.1.0";

// Switches that are outlets: by name, device name or model
const PLUG_RE = /(steckdose|zwischenstecker|plug|outlet|socket)/i;

// How the off button runs each kind of entity
const OFF_SERVICES = {
  automation: "trigger",
  script: "turn_on",
  scene: "turn_on",
  button: "press",
  input_button: "press",
};

// After a tap: "Turning off …" until everything is off, at most this long
const PENDING_MS = 15000;
// confirm: true – second tap within this time
const CONFIRM_MS = 4000;

// view: one row per device, or one row per room with the number of devices on
const VIEWS = ["devices", "rooms"];

const STRINGS = {
  de: {
    title: "Licht & Steckdosen",
    all_off: "Alles aus",
    n_on: "{n} an",
    since: "seit {d}",
    just_now: "gerade eben",
    off_button: "Alles ausschalten",
    off_confirm: "Nochmal tippen zum Ausschalten",
    off_pending: "Wird ausgeschaltet …",
    off_failed: "Ausschalten fehlgeschlagen: {e}",
    off_one: "1 Licht bzw. Steckdose, aus",
    off_many: "Alle {n} Lichter und Steckdosen aus",
    hidden_on: "{n} ausgeblendet an",
    no_area: "Ohne Bereich",
    nothing: "Keine Lichter oder Steckdosen gefunden. Prüfe die Bereiche und ausgeblendeten Entitäten oder wähle sie in den Optionen.",
    editor: {
      title: "Titel",
      view: "Ansicht",
      view_devices: "Einzelgeräte",
      view_rooms: "Raumansicht (nur Raum und Anzahl)",
      off_entity: "Knopf „Alles ausschalten“ startet (Automation, Skript, Szene, Taste)",
      confirm: "Zum Ausschalten zweimal tippen",
      exclude_entities: "Ausblenden (Bewegungsmelder-Lichter, Repeater-Steckdosen, …)",
      areas: "Nur diese Bereiche (leer = alle)",
      exclude_areas: "Bereiche ausblenden",
      lights: "Nur diese Lichter (leer = automatisch)",
      outlets: "Nur diese Steckdosen (leer = automatisch)",
      extra_entities: "Zusätzlich anzeigen (z. B. Schaltaktoren)",
      show_hidden: "Anzahl ausgeblendeter, eingeschalteter Geräte anzeigen",
    },
  },
  en: {
    title: "Lights & outlets",
    all_off: "All off",
    n_on: "{n} on",
    since: "for {d}",
    just_now: "just now",
    off_button: "Turn everything off",
    off_confirm: "Tap again to turn off",
    off_pending: "Turning off …",
    off_failed: "Turning off failed: {e}",
    off_one: "1 light or outlet, off",
    off_many: "All {n} lights and outlets off",
    hidden_on: "{n} hidden on",
    no_area: "No area",
    nothing: "No lights or outlets found. Check areas and hidden entities, or pick them in the options.",
    editor: {
      title: "Title",
      view: "View",
      view_devices: "Single devices",
      view_rooms: "Room view (room and count only)",
      off_entity: "“Turn everything off” runs (automation, script, scene, button)",
      confirm: "Tap twice to turn off",
      exclude_entities: "Hide (motion-controlled lights, repeater plugs, …)",
      areas: "Only these areas (empty = all)",
      exclude_areas: "Hide areas",
      lights: "Only these lights (empty = automatic)",
      outlets: "Only these outlets (empty = automatic)",
      extra_entities: "Also show (e.g. relay switches)",
      show_hidden: "Show how many hidden devices are on",
    },
  },
};

function langOf(hass) {
  const l = (hass && ((hass.locale && hass.locale.language) || hass.language)) || "en";
  return String(l).toLowerCase();
}

function strings(hass) {
  return STRINGS[langOf(hass).split("-")[0]] || STRINGS.en;
}

function fmt(template, values) {
  return template.replace(/\{(\w+)\}/g, (m, k) => (values[k] !== undefined ? values[k] : m));
}

function list(value) {
  if (value === undefined || value === null || value === "") return [];
  return Array.isArray(value) ? value : [value];
}

function domainOf(id) {
  return String(id).split(".")[0];
}

// ------------------------------------------------------------ states

function attrs(hass, id) {
  const st = hass.states && hass.states[id];
  return (st && st.attributes) || {};
}

function friendlyName(hass, id) {
  return attrs(hass, id).friendly_name || id;
}

// "on" | "off" | "unknown"
function powerState(hass, id) {
  const st = hass.states && hass.states[id];
  if (!st) return "unknown";
  const s = String(st.state);
  if (s === "on") return "on";
  if (s === "off") return "off";
  return "unknown";
}

function sinceMs(hass, id) {
  const st = hass.states && hass.states[id];
  const t = st && Date.parse(st.last_changed || st.last_updated);
  return isFinite(t) ? t : undefined;
}

// 0–100 or undefined
function brightnessPct(hass, id) {
  const b = parseFloat(attrs(hass, id).brightness);
  return isFinite(b) ? Math.max(1, Math.round((b / 255) * 100)) : undefined;
}

// ------------------------------------------------------------ discovery

function deviceOf(hass, ent) {
  return ent && ent.device_id && hass.devices ? hass.devices[ent.device_id] : undefined;
}

function areaOfEntity(hass, ent) {
  if (!ent) return undefined;
  if (ent.area_id) return ent.area_id;
  const dev = deviceOf(hass, ent);
  return dev ? dev.area_id || undefined : undefined;
}

function isHiddenEntity(ent) {
  return !!(ent && (ent.hidden || ent.hidden_by || ent.entity_category));
}

// A light group (light.group or a group from an integration) – its members are listed anyway
function isLightGroup(hass, id, ent) {
  if (ent && ent.platform === "group") return true;
  return Array.isArray(attrs(hass, id).entity_id);
}

function isOutlet(hass, id, ent) {
  if (domainOf(id) !== "switch") return false;
  if (ent && ent.platform === "group") return false;
  const a = attrs(hass, id);
  if (a.device_class === "outlet") return true;
  const dev = deviceOf(hass, ent);
  const text = [id, ent && ent.name, a.friendly_name, dev && dev.name, dev && dev.name_by_user, dev && dev.model]
    .filter(Boolean)
    .join(" ");
  return PLUG_RE.test(text);
}

// Lights and outlets in the registry, or exactly the configured ones.
// Each: { entity, kind: "light" | "outlet" | "other" }
function candidates(hass, config) {
  const ents = hass.entities || {};
  const out = [];
  const seen = new Set();
  const add = (id, kind) => {
    if (seen.has(id)) return;
    seen.add(id);
    out.push({ entity: id, kind });
  };

  if (config.lights !== undefined) {
    list(config.lights).forEach((id) => add(id, "light"));
  } else {
    Object.keys(ents).forEach((id) => {
      const ent = ents[id];
      if (domainOf(id) !== "light" || isHiddenEntity(ent)) return;
      if (!hass.states || !hass.states[id] || isLightGroup(hass, id, ent)) return;
      add(id, "light");
    });
  }

  if (config.outlets !== undefined) {
    list(config.outlets).forEach((id) => add(id, "outlet"));
  } else {
    Object.keys(ents).forEach((id) => {
      const ent = ents[id];
      if (isHiddenEntity(ent) || !hass.states || !hass.states[id]) return;
      if (isOutlet(hass, id, ent)) add(id, "outlet");
    });
  }

  list(config.extra_entities).forEach((id) => {
    const d = domainOf(id);
    add(id, d === "light" ? "light" : isOutlet(hass, id, ents[id]) ? "outlet" : "other");
  });
  return out;
}

// Power sensor (W) on the same device as an outlet, if any
function powerSensors(hass) {
  const ents = hass.entities || {};
  const byDevice = {};
  Object.keys(ents).forEach((id) => {
    const ent = ents[id];
    if (domainOf(id) !== "sensor" || !ent || !ent.device_id || ent.hidden || ent.hidden_by) return;
    if (attrs(hass, id).device_class !== "power") return;
    if (!byDevice[ent.device_id]) byDevice[ent.device_id] = id;
  });
  return byDevice;
}

function watts(hass, id) {
  if (!id) return undefined;
  const st = hass.states && hass.states[id];
  const v = st && parseFloat(st.state);
  if (!isFinite(v)) return undefined;
  const unit = String(attrs(hass, id).unit_of_measurement || "W");
  return unit === "kW" ? v * 1000 : unit === "mW" ? v / 1000 : v;
}

// The name without the area name in front ("Küche Deckenlicht" -> "Deckenlicht")
function shortName(name, areaName) {
  if (!areaName) return name;
  const n = String(name);
  if (n.toLowerCase().indexOf(areaName.toLowerCase()) === 0) {
    const rest = n.slice(areaName.length).replace(/^[\s\-–:·,]+/, "");
    if (rest) return rest.charAt(0).toUpperCase() + rest.slice(1);
  }
  return n;
}

// Service call for the off button, or undefined if the entity cannot be run
function offService(entityId) {
  if (!entityId) return undefined;
  const domain = domainOf(entityId);
  const service = OFF_SERVICES[domain];
  return service ? { domain, service, data: { entity_id: entityId } } : undefined;
}

// Everything the card shows, independent of the DOM
function analyse(hass, config, now) {
  if (now === undefined) now = Date.now();
  const ents = hass.entities || {};
  const areas = hass.areas || {};
  const hide = new Set(list(config.exclude_entities));
  const only = list(config.areas);
  const hideAreas = new Set(list(config.exclude_areas));
  const power = powerSensors(hass);

  const items = [];
  let hiddenOn = 0;
  for (const c of candidates(hass, config)) {
    const ent = ents[c.entity];
    const area = areaOfEntity(hass, ent);
    const excluded = hide.has(c.entity) || (area && hideAreas.has(area)) || (only.length && only.indexOf(area) < 0);
    const state = powerState(hass, c.entity);
    if (excluded) {
      if (state === "on") hiddenOn++;
      continue;
    }
    const a = areas[area];
    const areaName = a ? a.name || area : undefined;
    const powerId = c.kind !== "light" && ent && ent.device_id ? power[ent.device_id] : undefined;
    items.push({
      entity: c.entity,
      kind: c.kind,
      area,
      areaName,
      name: shortName(friendlyName(hass, c.entity), areaName),
      state,
      since: sinceMs(hass, c.entity),
      brightness: c.kind === "light" && state === "on" ? brightnessPct(hass, c.entity) : undefined,
      watts: state === "on" ? watts(hass, powerId) : undefined,
      icon: attrs(hass, c.entity).icon,
    });
  }

  // By area, then name; lights before outlets in the same area
  const on = items.filter((i) => i.state === "on").sort((x, y) => {
    const ax = x.areaName || "￿";
    const ay = y.areaName || "￿";
    return ax.localeCompare(ay) || (x.kind === "light" ? 0 : 1) - (y.kind === "light" ? 0 : 1) || x.name.localeCompare(y.name);
  });
  const known = items.filter((i) => i.state !== "unknown").length;

  return {
    items,
    on,
    rooms: rooms(on),
    known,
    hiddenOn,
    count: on.length,
    overall: on.length ? "on" : items.length ? "good" : "none",
    action: offService(config.off_entity),
  };
}

// The devices that are on, one entry per area in the order of the list.
// key is the area id, "" for devices without an area.
function rooms(on) {
  const out = [];
  const byKey = {};
  for (const i of on) {
    const key = i.area || "";
    if (!byKey[key]) {
      byKey[key] = { key, area: i.area, areaName: i.areaName, count: 0, items: [] };
      out.push(byKey[key]);
    }
    byKey[key].count++;
    byKey[key].items.push(i);
  }
  return out;
}

// "5 min", "1 h 10 min", "2 d 3 h"
function duration(ms, t) {
  const min = Math.floor(ms / 60000);
  if (!isFinite(min) || min < 1) return t.just_now;
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return min % 60 ? `${h} h ${min % 60} min` : `${h} h`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d} d ${h % 24} h` : `${d} d`;
}

function formatWatts(w) {
  if (w === undefined) return "";
  if (w >= 1000) return `${(w / 1000).toFixed(1).replace(/\.0$/, "")} kW`;
  return `${Math.round(w)} W`;
}

// ------------------------------------------------------------ DOM helpers

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function icon(name, cls) {
  const i = el("ha-icon", cls);
  i.setAttribute("icon", name);
  return i;
}

const STYLE = `
  :host { display: block; }
  ha-card { padding: 14px 16px 12px; overflow: hidden; }
  .warning { color: var(--error-color, #db4437); }
  .hint-empty { color: var(--secondary-text-color); font-size: 14px; line-height: 1.5; }
  .head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
  .title { display: flex; align-items: center; font-size: 16px; font-weight: 500; color: var(--primary-text-color); min-width: 0; }
  .title ha-icon { --mdc-icon-size: 20px; color: var(--secondary-text-color); margin-right: 8px; }
  .title.on ha-icon { color: var(--hl-on); }
  .badge { font-size: 12px; padding: 3px 10px; border-radius: 10px; white-space: nowrap; margin-left: 8px;
    background: rgba(127,127,127,0.15); color: var(--secondary-text-color); }
  .badge.good { background: rgba(76,175,80,0.15); background: color-mix(in srgb, var(--hl-good) 15%, transparent); color: var(--hl-good); }
  .badge.on { background: rgba(255,166,0,0.18); background: color-mix(in srgb, var(--hl-on) 18%, transparent); color: var(--hl-on); }
  .row { display: flex; align-items: center; padding: 5px 0; cursor: pointer; }
  .row > ha-icon { --mdc-icon-size: 20px; color: var(--hl-on); margin-right: 10px; flex: none; }
  .row-name { flex: 1 1 auto; min-width: 0; }
  .row-title { font-size: 14px; color: var(--primary-text-color); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .row-meta { font-size: 11px; color: var(--secondary-text-color); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .row-time { flex: none; margin-left: 10px; font-size: 13px; color: var(--primary-text-color); white-space: nowrap; text-align: right; }
  .row-time .w { display: block; font-size: 11px; color: var(--secondary-text-color); }
  .row > ha-icon.chev { --mdc-icon-size: 18px; color: var(--secondary-text-color); margin: 0 0 0 4px; }
  .room .row-time { color: var(--hl-on); }
  .room-items { padding-left: 30px; }
  .all-off { display: flex; align-items: center; font-size: 13px; color: var(--secondary-text-color); padding: 2px 0; }
  .all-off ha-icon { --mdc-icon-size: 18px; color: var(--hl-good); margin-right: 8px; }
  .hidden-on { font-size: 11px; color: var(--secondary-text-color); padding: 6px 0 0; }
  .off { display: flex; align-items: center; justify-content: center; box-sizing: border-box; width: 100%;
    margin-top: 12px; padding: 12px 14px; min-height: 48px; border: none; border-radius: 12px; cursor: pointer;
    font: inherit; font-size: 15px; font-weight: 500; color: rgba(0,0,0,0.85);
    background: var(--hl-on); -webkit-tap-highlight-color: transparent; }
  .off ha-icon { --mdc-icon-size: 20px; margin-right: 8px; }
  .off:active { opacity: 0.8; }
  .off.armed { background: var(--hl-alert); color: #fff; }
  .off.pending { cursor: default; color: var(--secondary-text-color);
    background: rgba(127,127,127,0.15); background: color-mix(in srgb, var(--primary-text-color) 10%, transparent); }
  .off-error { font-size: 12px; color: var(--error-color, #db4437); padding: 6px 0 0; }
`;

function itemIcon(i) {
  if (i.icon) return i.icon;
  if (i.kind === "light") return "mdi:lightbulb-on";
  if (i.kind === "outlet") return "mdi:power-socket-de";
  return "mdi:toggle-switch";
}

// ------------------------------------------------------------ card

class HouseLightsCard extends HTMLElement {
  static getConfigElement() {
    return document.createElement("house-lights-card-editor");
  }

  static getStubConfig() {
    return {};
  }

  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._signature = "";
    this._armedUntil = 0;
    this._pendingUntil = 0;
    this._error = "";
    this._open = {};
  }

  setConfig(config) {
    if (config === null || config === undefined) config = {};
    if (typeof config !== "object") throw new Error("Invalid configuration");
    for (const k of ["lights", "outlets", "extra_entities", "areas", "exclude_areas", "exclude_entities"]) {
      if (config[k] !== undefined && config[k] !== null && typeof config[k] !== "string" && !Array.isArray(config[k])) {
        throw new Error(`'${k}' must be a list`);
      }
    }
    if (config.off_entity !== undefined && config.off_entity !== null && config.off_entity !== "" && !offService(config.off_entity)) {
      throw new Error("'off_entity' must be an automation, script, scene or button");
    }
    if (config.view !== undefined && config.view !== null && config.view !== "" && VIEWS.indexOf(config.view) < 0) {
      throw new Error("'view' must be 'devices' or 'rooms'");
    }
    this._config = { ...config };
    this._signature = "";
    if (this._hass) this._safeUpdate();
  }

  set hass(hass) {
    this._hass = hass;
    if (this._config) this._safeUpdate();
  }

  get hass() {
    return this._hass;
  }

  getCardSize() {
    return 2 + (this._rowCount || 0) + (this._config && this._config.off_entity ? 1 : 0);
  }

  getGridOptions() {
    return { columns: 6, min_columns: 4, rows: "auto" };
  }

  getLayoutOptions() {
    return { grid_columns: 2, grid_rows: "auto" };
  }

  connectedCallback() {
    // Durations ("for 12 min") move on without a state change
    this._timer = setInterval(() => {
      if (this._hass && this._config) this._safeUpdate();
    }, 30000);
  }

  disconnectedCallback() {
    clearInterval(this._timer);
    clearTimeout(this._tick);
  }

  _safeUpdate() {
    try {
      this._update();
    } catch (e) {
      console.error("house-lights-card: render failed", e);
      this._showMessage(`house-lights-card: ${(e && e.message) || e}`, "warning");
    }
  }

  // Re-render when the confirm or pending phase runs out
  _later(ms) {
    clearTimeout(this._tick);
    this._tick = setTimeout(() => this._safeUpdate(), ms + 50);
  }

  _buttonPhase(now, count) {
    if (this._pendingUntil > now && count > 0) return "pending";
    this._pendingUntil = 0;
    if (this._armedUntil > now) return "armed";
    this._armedUntil = 0;
    return "ready";
  }

  _update() {
    const now = Date.now();
    const t = strings(this._hass);
    const data = analyse(this._hass, this._config, now);
    this._onCount = data.on.length;
    const byRoom = this._config.view === "rooms";
    const open = byRoom ? data.rooms.filter((r) => this._open[r.key]).map((r) => r.key) : [];
    this._rowCount = byRoom
      ? data.rooms.reduce((n, r) => n + 1 + (this._open[r.key] ? r.count : 0), 0)
      : data.on.length;
    const phase = this._buttonPhase(now, data.count);
    const ago = (since) => (since === undefined ? "" : duration(now - since, t));
    const sig = JSON.stringify([
      langOf(this._hass),
      this._config,
      data.on.map((i) => [i.entity, i.name, i.areaName, i.brightness, i.watts, i.icon, ago(i.since)]),
      data.known,
      data.items.length,
      data.hiddenOn,
      open,
      phase,
      this._error,
    ]);
    if (sig === this._signature) return;
    this._signature = sig;
    this._render(data, now, phase);
  }

  _moreInfo(entityId) {
    if (!entityId) return;
    this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }));
  }

  _pressOff(action) {
    const now = Date.now();
    const count = this._onCount || 0;
    const phase = this._buttonPhase(now, count);
    if (phase === "pending") return;
    if (this._config.confirm && phase !== "armed") {
      this._armedUntil = now + CONFIRM_MS;
      this._later(CONFIRM_MS);
      this._safeUpdate();
      return;
    }
    this._armedUntil = 0;
    this._error = "";
    this._pendingUntil = now + PENDING_MS;
    this._later(PENDING_MS);
    let result;
    try {
      result = this._hass.callService(action.domain, action.service, action.data);
    } catch (e) {
      result = Promise.reject(e);
    }
    if (result && typeof result.then === "function") {
      result.then(undefined, (e) => {
        this._pendingUntil = 0;
        this._error = String((e && e.message) || e);
        this._safeUpdate();
      });
    }
    this._safeUpdate();
  }

  _shell() {
    const root = this.shadowRoot;
    root.innerHTML = "";
    const style = el("style");
    style.textContent = STYLE;
    root.appendChild(style);
    const card = el("ha-card");
    card.style.setProperty("--hl-good", "var(--success-color, #43a047)");
    card.style.setProperty("--hl-on", "var(--state-light-active-color, var(--warning-color, #ffa600))");
    card.style.setProperty("--hl-alert", "var(--error-color, #db4437)");
    root.appendChild(card);
    return card;
  }

  _showMessage(text, cls) {
    this._signature = "";
    const card = this._shell();
    card.appendChild(el("div", cls, text));
  }

  _render(data, now, phase) {
    const t = strings(this._hass);
    const card = this._shell();

    const head = card.appendChild(el("div", "head"));
    const title = head.appendChild(el("div", data.count ? "title on" : "title"));
    title.appendChild(icon(data.count ? "mdi:lightbulb-group" : "mdi:lightbulb-group-off-outline"));
    title.appendChild(el("span", "", this._config.title || t.title));

    if (data.overall === "none") {
      card.appendChild(el("div", "hint-empty", t.nothing));
      return;
    }
    head.appendChild(el("span", `badge ${data.overall}`, data.count ? fmt(t.n_on, { n: data.count }) : t.all_off));

    if (data.count && this._config.view === "rooms") {
      for (const r of data.rooms) {
        card.appendChild(this._roomRow(r, t));
        if (!this._open[r.key]) continue;
        const inner = card.appendChild(el("div", "room-items"));
        for (const i of r.items) inner.appendChild(this._row(i, t, now, true));
      }
    } else if (data.count) {
      for (const i of data.on) card.appendChild(this._row(i, t, now));
    } else if (data.known) {
      const line = card.appendChild(el("div", "all-off"));
      line.appendChild(icon("mdi:check-circle-outline"));
      line.appendChild(el("span", "", data.known === 1 ? t.off_one : fmt(t.off_many, { n: data.known })));
    }

    if (this._config.show_hidden && data.hiddenOn) {
      card.appendChild(el("div", "hidden-on", fmt(t.hidden_on, { n: data.hiddenOn })));
    }

    if (data.action && (data.count || phase === "pending")) {
      const btn = card.appendChild(el("button", `off ${phase}`));
      btn.setAttribute("type", "button");
      btn.appendChild(icon(phase === "pending" ? "mdi:timer-sand" : "mdi:power"));
      btn.appendChild(el("span", "", phase === "pending" ? t.off_pending : phase === "armed" ? t.off_confirm : t.off_button));
      btn.addEventListener("click", () => this._pressOff(data.action));
    }
    if (this._error) card.appendChild(el("div", "off-error", fmt(t.off_failed, { e: this._error })));
  }

  // Room view: the room and how many devices are on; a tap lists them
  _roomRow(r, t) {
    const open = !!this._open[r.key];
    const row = el("div", "row room");
    row.appendChild(icon("mdi:lightbulb-group"));
    const name = row.appendChild(el("div", "row-name"));
    name.appendChild(el("div", "row-title", r.areaName || t.no_area));
    row.appendChild(el("div", "row-time", fmt(t.n_on, { n: r.count })));
    row.appendChild(icon(open ? "mdi:chevron-up" : "mdi:chevron-down", "chev"));
    row.setAttribute("role", "button");
    row.setAttribute("aria-expanded", String(open));
    row.addEventListener("click", () => {
      this._open[r.key] = !open;
      this._safeUpdate();
    });
    return row;
  }

  // inRoom: listed under its room, so the room name is not repeated
  _row(i, t, now, inRoom) {
    const row = el("div", "row");
    row.appendChild(icon(itemIcon(i)));
    const name = row.appendChild(el("div", "row-name"));
    const extra = i.brightness !== undefined ? `${i.brightness} %` : "";
    if (i.areaName && !inRoom) {
      name.appendChild(el("div", "row-title", i.areaName));
      name.appendChild(el("div", "row-meta", extra ? `${i.name} · ${extra}` : i.name));
    } else {
      name.appendChild(el("div", "row-title", i.name));
      if (extra) name.appendChild(el("div", "row-meta", extra));
    }
    const time = row.appendChild(el("div", "row-time", i.since !== undefined ? duration(now - i.since, t) : ""));
    if (i.watts !== undefined) time.appendChild(el("span", "w", formatWatts(i.watts)));
    row.addEventListener("click", () => this._moreInfo(i.entity));
    return row;
  }
}

// -------------------------------------------------------------------- editor

class HouseLightsCardEditor extends HTMLElement {
  constructor() {
    super();
    this._config = {};
  }

  setConfig(config) {
    this._config = { ...config };
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    this._render();
  }

  connectedCallback() {
    this._ensureForm();
  }

  async _ensureForm() {
    if (customElements.get("ha-form")) return;
    // ha-form is loaded lazily by HA; loading the editor of a built-in card pulls it in.
    try {
      const helpers = await window.loadCardHelpers();
      const card = await helpers.createCardElement({ type: "button", entity: "sun.sun" });
      if (card && card.constructor && card.constructor.getConfigElement) {
        await card.constructor.getConfigElement();
      }
    } catch (e) {
      /* ignore – the form will appear once ha-form is defined */
    }
    await customElements.whenDefined("ha-form");
    this._render();
  }

  _schema() {
    const t = strings(this._hass).editor;
    const devices = [{ domain: "light" }, { domain: "switch" }];
    return [
      { name: "title", selector: { text: {} } },
      {
        name: "view",
        selector: {
          select: {
            mode: "dropdown",
            options: VIEWS.map((v) => ({ value: v, label: t["view_" + v] })),
          },
        },
      },
      {
        name: "off_entity",
        selector: { entity: { filter: Object.keys(OFF_SERVICES).map((d) => ({ domain: d })) } },
      },
      { name: "confirm", selector: { boolean: {} } },
      { name: "exclude_entities", selector: { entity: { multiple: true, filter: devices } } },
      { name: "areas", selector: { area: { multiple: true } } },
      { name: "exclude_areas", selector: { area: { multiple: true } } },
      { name: "lights", selector: { entity: { multiple: true, filter: [{ domain: "light" }] } } },
      { name: "outlets", selector: { entity: { multiple: true, filter: [{ domain: "switch" }] } } },
      { name: "extra_entities", selector: { entity: { multiple: true, filter: devices.concat([{ domain: "fan" }, { domain: "input_boolean" }]) } } },
      { name: "show_hidden", selector: { boolean: {} } },
    ];
  }

  _render() {
    if (!this._hass || !customElements.get("ha-form")) return;
    if (!this._form) {
      this._form = document.createElement("ha-form");
      this._form.computeLabel = (s) => strings(this._hass).editor[s.name] || s.name;
      this._form.addEventListener("value-changed", (ev) => this._onFormValue(ev.detail.value));
      this.appendChild(this._form);
    }
    this._form.hass = this._hass;
    this._form.schema = this._schema();
    const data = { view: "devices", confirm: false, show_hidden: false, ...this._config };
    for (const k of ["lights", "outlets", "extra_entities", "exclude_entities"]) {
      if (this._config[k] !== undefined) data[k] = list(this._config[k]);
    }
    this._form.data = data;
  }

  _onFormValue(value) {
    const config = { ...this._config, ...value };
    for (const k of Object.keys(config)) {
      const v = config[k];
      if (v === "" || v === undefined || v === null || (Array.isArray(v) && !v.length)) delete config[k];
    }
    if (config.confirm === false) delete config.confirm;
    if (config.show_hidden === false) delete config.show_hidden;
    if (config.view === "devices") delete config.view;
    this._config = config;
    this.dispatchEvent(new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }));
  }
}

if (!customElements.get("house-lights-card")) customElements.define("house-lights-card", HouseLightsCard);
if (!customElements.get("house-lights-card-editor")) {
  customElements.define("house-lights-card-editor", HouseLightsCardEditor);
}

window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === "house-lights-card")) {
  window.customCards.push({
    type: "house-lights-card",
    name: "House Lights Card",
    description: "Lights and outlets that are still on, with one button to turn everything off",
    preview: true,
    documentationURL: "https://github.com/yannick80/ha-house-lights-card",
  });
}

console.info(`%c house-lights-card %c ${VERSION} `, "color:#fff;background:#555;font-weight:700", "color:#555;background:#eee");

// Test hook: only active when evaluated with a CommonJS-style `module` (node tests)
if (typeof module !== "undefined" && module && module.exports) {
  module.exports = {
    HouseLightsCard: HouseLightsCard,
    HouseLightsCardEditor: HouseLightsCardEditor,
    analyse: analyse,
    candidates: candidates,
    duration: duration,
    formatWatts: formatWatts,
    isOutlet: isOutlet,
    offService: offService,
    powerState: powerState,
    rooms: rooms,
    shortName: shortName,
  };
}
})();
