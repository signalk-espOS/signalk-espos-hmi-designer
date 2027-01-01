# espOS HMI Designer

npm package: `signalk-espos-hmi-designer` (formerly `signalk-hmi-designer`).

A SignalK webapp that designs HMI layouts for **runtime-rendering display devices** — boards that load a JSON layout at runtime and bind widgets to SignalK paths, without a firmware rebuild per change.

Reference target: [espos-p4-cockpit](https://github.com/dirkwa/espos-p4-cockpit)'s JLP (JSON Layout Player) on the ESP32-P4 / Waveshare 7B panel. Any device that implements the same `GET /hello` + `POST /layout` contract works.

## What it does

Install as a SignalK plugin; open the **espOS HMI Designer** webapp from the SK admin UI:

1. **Find** a target with **Search network**: cockpit panels on the LAN (mDNS `_signalk-player._tcp`), the [signalk-espos-hmi](https://github.com/signalk-espOS/signalk-espos-hmi) browser displays on this server, and those on other Signal K servers in the LAN (`_signalk-http._tcp`). Pushing to another server needs admin rights there. A server that has not let the designer in yet is listed as an entry of its own; connecting to it sends that server a Signal K access request (the scan itself never does, since a marina LAN is shared with other boats). Once an admin there approves it under Security → Access Requests, the designer keeps the token on this server. It never reaches the browser. A server that also advertises HTTPS (`_signalk-https._tcp`, Signal K with SSL on) is reached over HTTPS. Its self-signed certificate is pinned the first time the designer sees it, as SSH does with host keys; should it change later, the designer drops the token rather than send it, and connecting asks that server for access again. A server with plain HTTP only gets the token unencrypted across the boat's LAN, like the tokens of the espOS devices on it: turn SSL on there, or use this on a network you trust.
2. **Connect** to a device URL. The designer GETs `/hello` to learn the widget catalog, display size, advertised capabilities (screenshot formats, idle-timeout support, ...) and the currently-active layout name.
3. **Add widgets** from the list on the left onto a canvas sized to the device's display, and move them by the bar above the selected widget. Tapping a widget opens its sheet (data, display, colors, position); its path is picked there from a search over this server's paths, by path or description, with each path's current value. A bind may also reach into an object-valued path by appending the field name, e.g. `navigation.position.latitude`: the designer subscribes to `navigation.position`, reads `latitude` from each update and takes zones and units from the parent path's metadata. This resolves in the designer preview only. The panel firmware subscribes to binds as literal SignalK paths and cannot read a field inside an object value, so Push refuses a layout that contains such a bind until the firmware supports it.
4. **Push layout** — POSTs the JSON via a server-side proxy to the device's `/layout`, which stages it offscreen, swaps atomically, and persists to LittleFS on success.

## Preview modes

The canvas always shows the device's render result, never an approximation. Two modes:

- **WASM (default)** — the firmware's `widget_factory.cpp` compiled to WebAssembly via [espos-p4-cockpit-wasm](https://github.com/signalk-espOS/espos-p4-cockpit-wasm). Renders pixel-identically to what the device draws, offline, no panel needed. Live SK values flow into the WASM canvas so widget fills / values / zone colors update as you design. A `chart` draws the charts and AIS targets from signalk-espos-charts on the same server.
- **Mirror** — when a device is connected, polls `/screenshot?fmt=jpeg` and renders the actual panel framebuffer. True WYSIWYG including any state the WASM can't simulate (notifications overlay, runtime artifacts).

Toggle with the **Preview / Mirror** switch in the toolbar (in the menu on a narrow screen).

## Designer features

- **Touch first**: one toolbar row (menu, screens, preview, panel connection, Push), a widget list that collapses to icons, and the canvas scaled to the space left, so it works on a tablet or a phone as well as a desktop.
- **Multi-screen** layouts with a tab strip rendered at the canvas bottom (height matches the device). Add, rename, delete screens; **drag-and-drop tab reorder** (via `@dnd-kit`).
- **Save / Load** to the SK server (persists across browser refresh, via the plugin's `/layout` endpoint). A Save, and each step of a Load (settling earlier saves, then the read), fails when the server has not answered within 15 s, so it does not hold up an earlier Load or every later one. The plugin answers a read after the saves it already accepted, so it never passes off a copy one of them is about to replace as current: after 10 s it sends the stored copy marked as possibly not the newest; the Designer then says so, and Save asks before writing over it and Push does not save it until a Load or a Save ends that. A Load while a Save is still on its way is dropped without settling anything, so it never refuses that Save. A canvas edited before the saved layout arrived at start keeps the edit, and the message says the saved layout was not restored. While the server's saved layout has not been shown here (still being read, unreadable, or set aside for an edit, an import or a generated layout), Save asks before writing over it and Push does not save it; a Load or a Save ends that. Push also leaves the server's copy alone when the layout changed while the panel answered, and a Save says so when the layout changed while it ran. A Load, or the restore at start, that a Save or a Push's save overlapped is dropped and says so, so an older copy never comes back over the one just saved. Whatever its turn, and even when dropped, a read that found another copy than the one shown or saved here, or one the plugin was still storing, leaves Save asking and Push not saving, even once a Save that ran meanwhile is stored, as that copy may be another page's save stored after it. A Save with no answer may still be stored later: the warning stays until a later Save is stored, and a Load first has the plugin refuse every save the page sent so far, so none lands after the read (when the plugin cannot do that, as an older plugin, a Signal K server before 2.34 (which does not gate writes to plugin routes, so the plugin offers no fence there), a session that may no longer save or an order file it cannot read or write, the Load still goes ahead, and the message says such a save may still land). The plugin stores saves one at a time, in the order they arrive, and refuses one that arrives after a later save from the same page was stored or held back. It keeps no such order on a Signal K server before 2.34, which gates no plugin route, so no one there can shut a page out; a stored Save then settles none with no answer, as with a plugin from before the guard. It keeps that order beside the layout for the last 1000 pages that saved, so a plugin restart keeps it too (`layout-order.json` in its data folder; while that file cannot be read, a Save fails rather than risk an older one landing; a plugin stopped between writing the order and the layout refuses the earlier saves, never takes an older one, and costs no other page its place, as the oldest page is dropped only once the layout is stored). A plugin rolled back to a version before the guard ignores that file. While a Save with no answer may still land (until a Load settles it or a later Save is stored in order), Save asks again before it writes over the server's copy, and Push does not save it. The guard lasts while the page stays open and among the last 1000 pages that saved or settled a Load: reloading the page, or 1000 other pages doing so meanwhile, while a Save has no answer can let it land over a later one, so wait for a Save to be stored first. With a plugin from before the guard, a stored Save does not settle one with no answer, so the warning stays.
- **Export / Import** as a JSON file. Import also takes a configuration downloaded from [KIP](https://github.com/mxtommy/Kip) or SKip: a screen per dashboard, each widget where KIP had it, readings in the unit KIP showed them in (for SKip, the server's unit, as SKip shows them, unless it is no conversion a panel can draw, which the message names). Widgets with no match here (an AIS radar, a web page, a video, a text reading, an autopilot remote for a pilot other than the server's default one, which the panel would not steer, a slider whose range a dashboard saved without its file's version leaves open) are named in the message, not dropped silently, and so is what a widget leaves behind: a switch a panel cannot send, a wind source the dial does not read, a unit with no fixed factor. An imported reading keeps the unit it was imported in only with this Designer or a later one: an earlier one fills the server's unit back in on Load and keeps the label, so check the units of imported readings and the ends of imported sliders before you save or push with one. A position, a clock of the server's time and a race timer come over as the panel's own widgets, with what they show otherwise in the message: the clock runs on the panel once the server's time has set it and shows the panel's formats, and the race timer counts down on the panel from 5 minutes, not from the start time the server holds. The mapping follows the idea of [DisplaySK](https://github.com/OpenFairWind/DisplaySK)'s importer.
- **Generate from Signal K** in the menu: a first layout from the paths the server has, a page per group (navigation, wind, depth, engines, batteries, tanks, switches, environment). Where a group's paths exist it draws the instrument (compass, wind, battery, tank, switches that take a PUT), the other readings it knows in a group become value tiles (paths it does not know are left out, without a mention) in the units the server's `displayUnits` names, or knots, degrees, °C, % and the like without them or where `displayUnits` is no conversion a panel can draw (the message names those). Units the server has not sent within 15 s count as not read, and the message names those too, so a server that stops answering does not hold up a Load started before. The groups follow the idea of [DisplaySK](https://github.com/OpenFairWind/DisplaySK)'s generator.
- **Clear** to start over.
- **Copy / Paste** the selected widget with Ctrl/Cmd-C and Ctrl/Cmd-V (respects focused inputs).
- **Display formatting auto-derived from SK metadata** — `unit`, `scale`, `offset`, and `decimals` populate from the path's `displayUnits` formula when you pick a path or load an existing layout (so a ratio path automatically shows as a percentage when SK says so).
- **Zone-aware coloring** — paths whose SK metadata declares `zones` colorize widgets per state (nominal / alert / warn / alarm / emergency, maritime-helm palette). The firmware fetches zone meta over REST per path on push, so even paths SK doesn't broadcast meta for still get the right colors.
- **Alert overlay** in the menu — opts the device's alert overlay in/out, picks the `min_state` threshold.
- **Display power save** in the menu — idle-backlight timeout and dim-to brightness (gated on `/hello.display.idle_timeout`). Higher dim levels keep tap-wake working; lower levels need notifications or a fresh push to wake the panel.
- **Voice control** in the menu — whether the panel runs its voice satellite, with the wake word or push-to-talk only (gated on `/hello.voice_config`). Off, the panel does not listen at all. A layout that leaves it unset gets voice when it has a talk button or a mic switch.

## Widget kinds

| Kind            | Notes                                                                                                                                                                                                                                               |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `label`         | Static or path-bound text. Falls back to SK `description` when bound. Optional `display.font_size`.                                                                                                                                                 |
| `value`         | Big-number readout. Caption top-left, unit bottom-right. Zone-tinted background. Optional `display.font_size`.                                                                                                                                      |
| `toggle`        | Boolean state with SK PUT on tap. Visual follows SK echo, not optimistic.                                                                                                                                                                           |
| `arc`           | Gauge with min/max, advisory color bands (`bands`), optional `ticks` + `tick_labels`. Zone state colors the indicator.                                                                                                                              |
| `bar`           | Linear gauge with min/max. Horizontal or `vertical: true`.                                                                                                                                                                                          |
| `bargroup`      | Multiple labelled bars under one caption (e.g. SAIL TRIM / battery banks). Each sub-bar binds + zones independently. Signed ranges anchor at zero.                                                                                                  |
| `button`        | Momentary action button: `press_value` PUT on press, optional `release_value` on release, optional `hold_ms` for hold-to-act. Optional fixed `bg_color` / `fg_color`.                                                                               |
| `notifications` | Scrolling list of pending notifications from `notifications.*`. State-tinted rows, configurable columns. Tap a row to ACK.                                                                                                                          |
| `slider`        | Draggable slider that reads and writes a SignalK path (`min`/`max`, `display.scale`/`offset`). Bind `@brightness` instead of a path and it becomes the panel's own backlight control, 5–100 %, the same setting as the toolbar's brightness slider. |
| `wind`          | Wind dial: apparent wind pointer, true wind marker, close-hauled sectors (`range: "close"` spreads ±60°), optional target TWA dot (`target_angle`). Reads the `environment.wind.*` paths itself, no `bind`.                                         |
| `compass`       | Rose turning under a lubber mark, with COG, waypoint and wind markers (`markers`), magnetic or true (`heading_ref`).                                                                                                                                |
| `heel`          | Heel and trim from `navigation.attitude`, with the peak of the last minute and an orange band from `warn_heel`.                                                                                                                                     |
| `performance`   | Speed through water against polar speed, with VMG.                                                                                                                                                                                                  |
| `rudder`        | Rudder angle from `steering.rudderAngle`, port red, starboard green, scale to `max`.                                                                                                                                                                |
| `autopilot`     | Remote for the default autopilot (Signal K v2 autopilot API): ±1/±10, standby at once, auto/wind/track (`modes`) and tacking (`tack`) after a confirming second tap.                                                                                                     |
| `heading_tape`  | Horizontal compass tape with COG, waypoint, autopilot and wind marks (`markers`), `span` degrees wide, magnetic or true (`heading_ref`).                                                                                                            |
| `chart`         | North-up chart around the own vessel with its course vector and AIS targets, from the signalk-espos-charts plugin (`chart`, `zoom`, `ais`, `ais_range`).                                                                                            |
| `position`      | Latitude over longitude of `navigation.position` or another position path (`bind`), as `dm`, `dms` or `dd` (`format`).                                                                                                                              |
| `clock`         | The display's own time, local or UTC (`utc`), as `hm`, `hms`, `date` or `datetime` (`format`).                                                                                                                                                      |
| `horizon`       | Artificial horizon from `navigation.attitude`: roll and pitch, `pitch_range` degrees to the edge.                                                                                                                                                   |
| `select`        | A row of 2 to 6 buttons (`options`), one per value of `bind`; the matching one lights, a tap PUTs its value.                                                                                                                                        |
| `timer`         | Race start countdown from `minutes`, with Start/Pause, Sync to the minute and Reset; runs on the display.                                                                                                                                           |
| `alert`         | One `notifications.*` path as a tile: state large, message below, in the state's colour.                                                                                                                                                            |

`value`, `arc` and `bar` take `history_s`: the panel records the reading and shows its trend when the tile is tapped.

Common fields: `id`, `type`, `x`, `y`, `w`, `h`, `label`, `bind`, `display { unit, scale, offset, decimals, font_size }`, `bg_color`, `fg_color`.
Per-kind extras live in [webapp/src/schema.ts](webapp/src/schema.ts).

The designer refuses to push widget kinds the device's `/hello` doesn't list — newer designer with older firmware still works, with the unsupported kinds greyed out in the palette.

The font size list offers the sizes the device names in `/hello.display.font_sizes`, and for a `value` also the digit-only sizes in `display.digit_font_sizes`. Firmware that names none gets 14, 16, 20, 28 and 36 px.

### Control buttons

To make a widget _do_ something on tap, use a **`button`** — a `label`
or `value` only displays, it has no press action and so no press-value
field in the inspector. A button PUTs its **press value** to its bound
SK path on tap. Type `null` in the press-value field to PUT a JSON
null.

Worked example — the anchor controls for the
[hoekens-anchor-alarm](https://github.com/hoeken/hoekens-anchor-alarm)
plugin:

| Button    | bind                          | press value | notes                                                                                |
| --------- | ----------------------------- | ----------- | ------------------------------------------------------------------------------------ |
| RAISE     | `navigation.anchor.position`  | `null`      | PUT null raises the anchor. A `hold_ms` (e.g. 800) guards against an accidental tap. |
| CHAIN OUT | `navigation.anchor.maxRadius` | `30`        | metres of scope; add one button per preset (30 / 40 / 50 …).                         |

RAISE and CHAIN OUT work against the published plugin as-is. (Dropping
the anchor from a fixed-value button needs a plugin-side change so a
button with no live position can drop at the current fix.)

## Device contract

The designer assumes the device exposes these on the port its
`_signalk-player._tcp` record advertises. The reference firmware serves them
from its web server on port 80, so `http://<panel>` is the whole device URL;
older firmware used port 8081, and a remembered `:8081` URL moves to port 80
by itself once the panel answers there.

A panel with an API key (`httpd.api_key`) answers `/layout` and
`/screenshot` only with that key. With
[signalk-espos-manager](https://github.com/signalk-espOS/signalk-espos-manager)
running on the same server and holding the key (its fleet key, or one set
for the panel), the designer sends its requests through the manager, which
adds the key; there is nothing to enter in the designer.

| Method | Endpoint      | Purpose                                                                          |
| ------ | ------------- | -------------------------------------------------------------------------------- |
| GET    | `/hello`      | Capability descriptor (schema, widgets, display, active)                         |
| POST   | `/layout`     | Apply a layout JSON; returns `{ok, name, screens, widgets}` or `{ok:false, err}` |
| GET    | `/screenshot` | Default JPEG, `?fmt=bmp` legacy RGB565 (used by Mirror preview)                  |
| GET    | `/healthz`    | Liveness probe                                                                   |

The full contract is documented in the firmware repo: [JLP-PROTOCOL.md](https://github.com/dirkwa/espos-p4-cockpit/blob/main/JLP-PROTOCOL.md).

## Plugin HTTP endpoints

Mounted under `/plugins/signalk-hmi-designer/`:

| Method | Endpoint        | Purpose                                                                                                                                                                                                                      |
| ------ | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/status`       | Liveness                                                                                                                                                                                                                     |
| GET    | `/layout`       | Load the last layout saved on this SK server (404 if none)                                                                                                                                                                   |
| PUT    | `/layout`       | Atomic save (tmp+rename) of the current layout                                                                                                                                                                               |
| POST   | `/device-proxy` | Forward GET/POST to the device URL — bypasses CORS, accepts only http(s) URL schemes (host is not validated; the SK server is expected to be on a LAN), supports binary responses (for `/screenshot`), 30 s upstream timeout |

## Develop

```bash
npm install
npm run dev          # vite at http://localhost:5173
                     # proxies /signalk and /plugins to $SIGNALK_DEV_URL (default 127.0.0.1:3000)
npm run build:all    # lint + tsc + vite build + vitest
```

The WASM bundle is copied from a sibling [espos-p4-cockpit-wasm](https://github.com/signalk-espOS/espos-p4-cockpit-wasm) checkout via `scripts/copy-wasm.sh`, or fetched from that repo at the commit `JLP_WASM_REF` pins in that script when there is no checkout; a release build also refuses a bundle without `jlp_resize`. Without either, the WASM preview just won't load and Mirror mode still works; only a release build (`REQUIRE_WASM=1`, set by the publish workflow) fails then.

The plugin compiles to `plugin/`; the webapp to `public/`. Both are gitignored. The App Store icon is `icon.svg` at the repo root (the `signalk.appIcon` path); the Vite build emits a copy into `public/` for the webapp launcher tile.

## Status

v0.2 — daily-usable for layout iteration against the reference firmware. Open items:

- AIS radar / polar plot widget.
- `notifications` widget v2 — arbitrary array paths with filter + projection mini-language (today it's bound to the firmware's notifications registry).

## License

Apache-2.0, see [LICENSE](LICENSE).

Releases 0.2.0 through 0.3.0-beta.2 were published under a source-available
licence; 0.1.8 and earlier were Apache-2.0.
