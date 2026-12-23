# AGENTS.md – ha-house-lights-card

Dashboard card that shows which lights and outlets are still on, with one
button that runs the user's "all off" automation, script or scene.
Distributed through HACS as a **Dashboard** (plugin) repository. Sister
project of ha-house-openings-card and ha-house-climate-card; same rules.

## Working agreement

- Work on a feature branch. Commit locally, never push. Push, tags on remotes
  and GitHub releases only on explicit request.
- Commit as the agent with the attribution trailers the session provides.
- Release = two commits: the change, then `vX.Y.Z -- <summary>` that bumps
  `VERSION` in `dist/house-lights-card.js` and moves the CHANGELOG entry from
  *Unreleased* to the new version. Annotated tag `vX.Y.Z` locally.
  The release workflow refuses a tag that does not match `VERSION`.
- Semver: feature = minor, fix = patch.
- TDD: every bug gets a regression test that fails on the old code (check it).
- Never claim "tested in Home Assistant" when only the node tests and a
  mocked browser ran.

## Project structure

```
dist/house-lights-card.js  the card (single file, no build step, no deps)
tests/card.test.mjs        node tests (vm + minimal DOM stub)
hacs.json                  HACS metadata (filename, min. HA version)
.github/workflows/         validate.yml (HACS, syntax, tests), release.yml
docs/                      preview.html + render-previews.sh -> README images
README.md, CHANGELOG.md, LICENSE
```

## Card rules

- Whole file in `(function () { … })();`, syntax ≤ ES2019 (no `?.`, `??`,
  logical assignment, `.at()`, `replaceAll`, `replaceChildren`, `#private`,
  regex lookbehind).
- Every `color-mix()` has a plain fallback declaration directly before it;
  no flex/grid `gap`, no `inset`.
- Registration guarded (`customElements.get`, `window.customCards` by type).
- Render errors are caught and shown in the card (`_safeUpdate`).
- DOM built with `createElement`; names only via `textContent`.
- Lights: every `light.*` in `hass.entities` with a state; light groups
  (`platform: group` or an `entity_id` list attribute), hidden and
  diagnostic/config entities are skipped.
- Outlets: `switch.*` with device_class `outlet`, or `PLUG_RE` on entity ID,
  name, friendly name, device name and model. No keyword may match ordinary
  switches (automations, VPN, child lock, …).
- The card never switches anything itself: the button only calls
  `OFF_SERVICES[domain]` on `off_entity`. Never call `light.turn_off`.
- Hidden devices (`exclude_entities`, area filters) are not counted, only
  shown as a number with `show_hidden`.
- All logic (`analyse`, `candidates`, `isOutlet`, `offService`,
  `powerState`, `rooms`, `duration`, `shortName`) is DOM-free and exported through
  the test hook.
- `view: rooms` only changes the rows (`rooms()` groups `analyse().on` by
  area); badge, counts, hidden devices and the button are the same in both
  views. Which rooms are open is card state, not configuration.
- No silent empty card: without lights and outlets the card shows a hint.
- Editor: load `ha-form` via `loadCardHelpers()` before use; it drops empty
  values and the defaults `view: devices`, `confirm: false`,
  `show_hidden: false`.

## Tests

```sh
ELECTRON_RUN_AS_NODE=1 "/Applications/Visual Studio Code.app/Contents/MacOS/Code" --test tests/*.mjs
```

Visual check: `docs/preview.html` with mocked `ha-card`/`ha-icon`, light and
dark, section and phone width (launch entry `house-lights-preview`, port 8775).
The light/section card's button works: it "turns off" the mock after 1.5 s.
