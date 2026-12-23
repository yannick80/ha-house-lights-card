<p align="center">
  <a href="https://my.home-assistant.io/redirect/marketplace_repository/?owner=yannick80&repository=ha-house-lights-card&category=plugin">
    <img alt="Open in the Home Assistant Marketplace" src="https://my.home-assistant.io/badges/marketplace_repository.svg"/>
  </a>
</p>
<p align="center">
  <a href="https://github.com/yannick80/ha-house-lights-card/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/yannick80/ha-house-lights-card?label=release"/></a>
  <a href="https://www.home-assistant.io"><img alt="HA 2024.12+" src="https://img.shields.io/badge/HA-2024.12%2B-blue.svg"/></a>
  <a href="https://github.com/yannick80/ha-house-lights-card/actions/workflows/validate.yml"><img alt="Validate" src="https://img.shields.io/github/actions/workflow/status/yannick80/ha-house-lights-card/validate.yml?branch=main&label=validate"/></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/github/license/yannick80/ha-house-lights-card.svg"/></a>
</p>

# House Lights Card

A Home Assistant dashboard card that shows which lights and outlets are still on, and one big button that runs your own "turn everything off" automation. Made for a wall panel next to the front door: one look before you leave.

**No configuration needed** to see what is on. Lights and outlets are found through the entity registry and your areas. Lights run by motion sensors and plugs that must stay on (for example as Zigbee repeaters) are hidden with `exclude_entities`.

![The card in light and dark theme: four lights and a coffee machine on, with the turn-everything-off button, and a quiet house at phone width](docs/preview.png)

<!-- ha-marketplace:exclude-start -->
**Contents:**
[What the card shows](#what-the-card-shows) ·
[Before you start](#before-you-start) ·
[Installation](#installation) ·
[Add the card](#add-the-card) ·
[The off button](#the-off-button) ·
[How lights and outlets are found](#how-lights-and-outlets-are-found) ·
[Options](#options) ·
[Troubleshooting & FAQ](#troubleshooting--faq) ·
[For developers](#for-developers)
<!-- ha-marketplace:exclude-end -->

## What the card shows

| Part | Shows |
|---|---|
| **Status badge** | *All off* (green) or *4 on* (amber) |
| **What is on** | Area, name, brightness of a light, power draw of an outlet (if the plug has a power sensor), how long it has been on. Sorted by area, lights first. |
| **Room view** | With `view: rooms`: one row per room and how many devices are on there (*Kitchen · 2 on*). Tap a room to list its devices. |
| **All off** | One line: *All 7 lights and outlets off* |
| **Off button** | *Turn everything off*, only while something is on and `off_entity` is set. After a tap: *Turning off …* until everything is off (at most 15 s). |
| **Hidden** | With `show_hidden: true`: *2 hidden on*, so you know the motion light in the basement is still on. |

Tap a row to open its more-info dialog and switch just that one. In the room view, tap a room first to see its devices.

<details>
<summary>German interface (Deutsch)</summary>

![Die Karte auf Deutsch, helles und dunkles Theme](docs/preview-de.png)

</details>

## Before you start

- [ ] **Home Assistant 2024.12 or newer.**
- [ ] **Your lights and plugs are in areas.** Assigning the device is enough. Devices without an area are still shown, just without a room name.
- [ ] **An automation, script or scene that turns everything off**, if you want the button. The card never switches anything itself.

<!-- ha-marketplace:exclude-start -->
## Installation

### Home Assistant 2026.11 and newer (Marketplace)

[![Open Marketplace repository on My Home Assistant](https://my.home-assistant.io/badges/marketplace_repository.svg)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=yannick80&repository=ha-house-lights-card&category=plugin)

Or go to **Settings** > **Marketplace** > **Add from link**, enter `https://github.com/yannick80/ha-house-lights-card` (type **Dashboard**), install, and reload the browser.

### Home Assistant 2026.10 and older (HACS)

[![Open in HACS on My Home Assistant](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=yannick80&repository=ha-house-lights-card&category=plugin)

In HACS, add `https://github.com/yannick80/ha-house-lights-card` as a custom repository of type **Dashboard**, download it, and reload the browser.

### Manual installation

1. Download `house-lights-card.js` from the [latest release](https://github.com/yannick80/ha-house-lights-card/releases/latest) to `config/www/`.
2. Under **Settings** > **Dashboards** > three dots > **Resources**, add `/local/house-lights-card.js?v=0.2.0` as **JavaScript module**.
3. Reload the browser. Raise the `?v=` number after each update.
<!-- ha-marketplace:exclude-end -->

## Add the card

Search for **House Lights** in the card picker. Everything in the editor is optional; pick your automation under the first option to get the button.

```yaml
type: custom:house-lights-card
off_entity: automation.alles_aus
```

## The off button

The card itself never switches anything off. The button runs `off_entity`, so your automation decides what "everything" means, for example also leaving the motion lights or the fridge plug alone.

| Domain | Service |
|---|---|
| `automation` | `automation.trigger`: runs the actions and **skips the conditions** |
| `script` | `script.turn_on` |
| `scene` | `scene.turn_on` |
| `button`, `input_button` | `press` |

After a tap the button shows *Turning off …* and ignores further taps until everything shown is off, at most 15 seconds. If the service call fails, the error is shown under the button. With `confirm: true` the first tap turns the button red (*Tap again to turn off*) for 4 seconds, so a brush against the wall panel does nothing.

## How lights and outlets are found

**Lights** are all `light` entities in the entity registry, except

- **light groups** (a group helper, or a light with an `entity_id` list such as a Hue room): their members are listed anyway,
- hidden entities and config or diagnostic entities, such as a plug's status LED.

**Outlets** are `switch` entities that

- have the device class `outlet`, or
- contain *Steckdose*, *Zwischenstecker*, *plug*, *outlet* or *socket* in the entity ID, name, device name or model (e.g. *Shelly Plug S*).

Config switches of a plug (child lock, LED indicator) are skipped, as are other switches such as automations or a router's VPN switch. A relay that switches a lamp (e.g. a Shelly 1) is a plain switch: add it with `extra_entities`.

**Power:** if a plug's device also has a `sensor` with the device class `power`, its value is shown under the duration.

**Names:** the area name is taken off the front of the entity name, so *Kitchen ceiling light* in the kitchen shows as *Ceiling light*.

**Hidden devices** (`exclude_entities`, `areas`, `exclude_areas`) are not counted and do not turn the badge amber.

## Options

| Option | Default | Description |
|---|---|---|
| `title` | *Lights & outlets* / *Licht & Steckdosen* | Card title |
| `view` | `devices` | `devices`: one row per light or outlet. `rooms`: one row per room with the number of devices on, which takes far less space. |
| `off_entity` | – | Automation, script, scene or button the button runs. Without it there is no button. |
| `confirm` | `false` | Tap twice to turn off |
| `exclude_entities` | – | Lights and outlets to hide: motion-controlled lights, repeater plugs, … |
| `show_hidden` | `false` | Show how many hidden devices are on |
| `areas` | all areas | Only these areas |
| `exclude_areas` | – | Leave out these areas |
| `lights` | automatic | Only these lights, instead of discovery |
| `outlets` | automatic | Only these outlets, instead of discovery |
| `extra_entities` | – | Also show these (relays, fans, input booleans, …) |

### Example

```yaml
type: custom:house-lights-card
off_entity: automation.alles_aus
confirm: true
exclude_entities:
  - light.keller_bewegungsmelder
  - light.flur_nachtlicht
  - switch.repeater_wohnzimmer
  - switch.repeater_garage
show_hidden: true
extra_entities:
  - switch.shelly_aussenlicht
```

## Troubleshooting & FAQ

**A light is missing.** Check under **Developer tools** > **States** that it is a `light` entity, that it is not hidden, and that it has no `entity_id` attribute (then it is a group). Otherwise list your lights under `lights`.

**A plug is missing.** Its switch has no device class `outlet` and no plug-like name or model, which is common for Zigbee plugs (e.g. model *TS011F*). Add it under `extra_entities`, set **Show as** *Outlet* in the entity's settings, or rename the device to *Steckdose …*.

**Something shows up that isn't a light or plug.** Put it into `exclude_entities`, and please [open an issue](https://github.com/yannick80/ha-house-lights-card/issues/new/choose) with its entity ID, integration and device name.

**The button does nothing.** Look at the automation's trace (**Settings** > **Automations** > the automation > **Traces**). If the trace shows no run, check that the automation is enabled. If the service call itself fails, the card shows the error under the button.

**The card shows the old version.** Reload with the cache cleared. The browser console shows `house-lights-card x.y.z`.

Issues: [github.com/yannick80/ha-house-lights-card/issues](https://github.com/yannick80/ha-house-lights-card/issues/new/choose). Please include the card version, Home Assistant version, your YAML, and for a missing or wrong device its entity ID, integration and attributes.

## For developers

One plain JavaScript file, `dist/house-lights-card.js`, no build step or dependencies. Tests need only Node.js 22: `node --test tests/*.mjs`. Preview images: `sh docs/render-previews.sh` (Google Chrome and Python 3). See [AGENTS.md](AGENTS.md) and [CHANGELOG.md](CHANGELOG.md).

Icons from [Material Design Icons](https://pictogrammers.com/library/mdi/).

## License

[MIT](LICENSE)
