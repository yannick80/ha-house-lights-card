<p align="center">
  <a href="https://github.com/yannick80/ha-house-lights-card/actions/workflows/validate.yml"><img alt="Validate" src="https://img.shields.io/github/actions/workflow/status/yannick80/ha-house-lights-card/validate.yml?branch=main&label=validate"/></a>
  <a href="https://www.home-assistant.io"><img alt="HA 2024.12+" src="https://img.shields.io/badge/HA-2024.12%2B-blue.svg"/></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/github/license/yannick80/ha-house-lights-card.svg"/></a>
</p>

# House Lights Card

A Home Assistant dashboard card that shows which lights and outlets are still on, and one big button that runs your own "turn everything off" automation. Made for a wall panel next to the front door: one look before you leave.

**No configuration needed** to see what is on. Lights and outlets are found through the entity registry and your areas. Lights run by motion sensors and plugs that must stay on (for example as Zigbee repeaters) are hidden with `exclude_entities`.

![The card in light and dark theme: four lights and a coffee machine on, with the turn-everything-off button, and a quiet house at phone width](docs/preview.png)

## What the card shows

| Part | Shows |
|---|---|
| **Status badge** | *All off* (green) or *4 on* (amber) |
| **What is on** | Area, name, brightness of a light, power draw of an outlet (if the plug has a power sensor), how long it has been on. Sorted by area, lights first. |
| **All off** | One line: *All 7 lights and outlets off* |
| **Button** | *Turn everything off*, only while something is on and `off_entity` is set. After a tap: *Turning off …* until everything is off (at most 15 s). |
| **Hidden** | With `show_hidden: true`: *2 hidden on*, so you know the motion light in the basement is still on. |

Tap a row to open its more-info dialog and switch just that one.

<details>
<summary>German interface (Deutsch)</summary>

![Die Karte auf Deutsch, helles und dunkles Theme](docs/preview-de.png)

</details>

## Installation

**HACS:** HACS → ⋮ → *Custom repositories* → `https://github.com/yannick80/ha-house-lights-card`, type *Dashboard*. Install *House Lights Card* and reload the browser.

**Manual:** copy `dist/house-lights-card.js` to `config/www/` and add it as a dashboard resource: `/local/house-lights-card.js`, type *JavaScript module*.

## Add the card

```yaml
type: custom:house-lights-card
off_entity: automation.alles_aus
exclude_entities:
  - light.keller_bewegungsmelder   # motion-controlled
  - switch.repeater_flur           # Zigbee repeater, stays on
```

The card itself never switches anything off. The button runs `off_entity`:

| Domain | Service |
|---|---|
| `automation` | `automation.trigger` (runs the actions, skips the conditions) |
| `script` | `script.turn_on` |
| `scene` | `scene.turn_on` |
| `button`, `input_button` | `press` |

So your automation decides what "everything" means, for example also leaving the motion lights alone.

## How lights and outlets are found

- **Lights:** every `light.*` entity in the registry. Light groups are skipped (their members are listed anyway), as are hidden entities and config/diagnostic entities such as status LEDs.
- **Outlets:** `switch.*` entities with the device class `outlet`, or whose entity ID, name, device name or model contains *Steckdose*, *Zwischenstecker*, *plug*, *outlet* or *socket*. Config switches such as a plug's child lock are skipped.
- A relay that switches a lamp (e.g. a Shelly 1) is a plain switch: add it with `extra_entities`.

## Options

| Option | Default | Description |
|---|---|---|
| `title` | *Lights & outlets* | Card title |
| `off_entity` | – | Automation, script, scene or button the button runs. Without it there is no button. |
| `confirm` | `false` | Tap twice to turn off (the first tap turns the button red for 4 s) |
| `exclude_entities` | – | Lights and outlets to hide: motion-controlled lights, repeater plugs, … |
| `show_hidden` | `false` | Show how many hidden devices are on |
| `areas` | all | Only these areas |
| `exclude_areas` | – | Hide these areas |
| `lights` | automatic | Exactly these lights instead of discovery |
| `outlets` | automatic | Exactly these outlets instead of discovery |
| `extra_entities` | – | Also show these (relays, fans, input booleans, …) |

All options are in the visual editor.

## For developers

No build step. Tests run with Node (no dependencies):

```sh
node --test tests/*.mjs
```

`docs/preview.html` renders the real card with mocked `ha-card` / `ha-icon`; `sh docs/render-previews.sh` regenerates the README images.
