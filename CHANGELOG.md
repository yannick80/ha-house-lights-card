# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), versions follow
[Semantic Versioning](https://semver.org/).

## Unreleased

## 0.2.0 - 2026-12-23

### Added

- Room view (`view: rooms`): one row per room with the number of lights and
  outlets that are on, instead of one row per device. Much shorter on a wall
  panel. Tap a room to list its devices, tap again to close it. The default
  stays the device view (`view: devices`); selectable in the visual editor.

## 0.1.0 - 2026-11-28

### Added

- House lights card (`custom:house-lights-card`): status badge, every light
  and outlet that is on with area, brightness, power draw of the outlet and
  how long it has been on, sorted by area.
- "Turn everything off" button that runs an automation, script, scene or
  button of your choice (`off_entity`), optionally with a second tap to
  confirm (`confirm`). Shows "Turning off …" until everything is off and an
  error if the call fails.
- Zero configuration: lights from the entity registry without groups,
  outlets as switches with the device class `outlet` or a plug-like name or
  model.
- Options `title`, `off_entity`, `confirm`, `exclude_entities` (for
  motion-controlled lights and repeater plugs), `areas`, `exclude_areas`,
  `lights`, `outlets`, `extra_entities` and `show_hidden`; visual editor.
- English and German.
