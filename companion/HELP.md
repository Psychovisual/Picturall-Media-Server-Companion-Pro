# Picturall Pro Dual

One connection drives both Picturall servers: **Main** and **Backup**.

## Setup

| Setting          | Default         | Notes                                                                                            |
| ---------------- | --------------- | ------------------------------------------------------------------------------------------------ |
| Main server IP   | (empty)         | Required, e.g. 192.168.10.21                                                                     |
| Backup server IP | (empty)         | Leave empty for a single-server rig                                                              |
| Control port     | 11000           | Same for both servers                                                                            |
| Default target   | Main and Backup | Used by every action set to _Default_                                                            |
| Protocol capture | Off             | Writes every command sent and every line received to the Companion log (timecode ticks left out) |
| Position macros  | A few examples  | One per line: `NAME = x, y, scale` in Picturall values. Editing them never drops the connections |

The connection is green when both servers answer, amber ("Backup offline") when one is down, and red when both are down. Each server reconnects on its own every 2 seconds, and a server that is down never blocks the other.

## Target

Every action has a **Target**: Main and Backup, Main only or Backup only. A new action starts on the connection's _Default target_. The last choice, e.g. _Main and Backup (follows the connection default)_, keeps following that setting if you change it later. It can also be an expression that returns `both`, `main`, `backup` or `default`, so one custom variable can point a whole page at one server.

Commands go to every targeted server at the same moment. If a targeted server is offline, the others still get the command and the log says which server missed it.

## Actions

| Action                                              | What it sends                                                                                                                                                                                                                                                          |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Layer: select media                                 | `set sourceN selection slot=S,collection=C`. Never moves the layer                                                                                                                                                                                                     |
| Layer: play / pause / stop                          | `set sourceN control play_state_req=0/5/6`. _Toggle_ reads Main's state (or the first connected target) and sends the same command to every target                                                                                                                     |
| Layers: play / pause / stop a group                 | One line per layer, e.g. `2, 11-24` for STOP LOGO                                                                                                                                                                                                                      |
| Layer: seek                                         | In point, out point, previous or next frame                                                                                                                                                                                                                            |
| Layer: media end action                             | Default, loop, loop collection, random, play next, pause, stop                                                                                                                                                                                                         |
| Cue: run cue                                        | `cue N`                                                                                                                                                                                                                                                                |
| Playback: go / go to cue / load cue stack / release | `set stackN ...`                                                                                                                                                                                                                                                       |
| Custom command                                      | Any command, one per line. Lines pasted straight from the Commander log work: the part before `-->` is dropped. **Learn** copies the last change made on the server, with only the values that changed. Timecode `sync` lines, media reports and the clock are ignored |
| Layer: select media and position                    | Moves the layer first (macro, pixels or Picturall values), then selects the media, so it appears in place                                                                                                                                                              |
| Layer: position                                     | `set layerN composition x=,y=,scale=` from a macro, a pixel rectangle (layer calculator maths), or Picturall values                                                                                                                                                    |
| Layer: capture position into macro                  | Reads a layer's position from Main or Backup and saves it into a macro (or a new one). Sends nothing                                                                                                                                                                   |
| Layer: opacity                                      | Set, or step by + or -, kept within 0 to 1                                                                                                                                                                                                                             |
| Layer: fade opacity                                 | Fades to a value over up to 10 seconds, from where the layer is or from a set value. No Wait needed: the module sends 25 small steps a second, because Picturall has no timed fade. A new fade or opacity action on the same layer takes over                          |
| Layer: rotation and spin                            | Rotation angle, rotation speed, or both                                                                                                                                                                                                                                |
| Layer: colour correction                            | One setting, set or step. 1.0 is neutral                                                                                                                                                                                                                               |
| Layer: colour correction, all settings / reset      | All ten values at once, or all back to 1.0                                                                                                                                                                                                                             |
| Layer: effect                                       | Effect 1 or 2, picked by name, with its six parameters                                                                                                                                                                                                                 |
| Layer: effect parameter / effect off                | One parameter (set or step, kept within 0 to 1), or the slot back to none                                                                                                                                                                                              |

**Learn** on the layer actions reads the current value from Main (or the first connected target), so the easy way to build a key is: set the look in Commander, add the action, press Learn.

## Positions and macros

Three ways to give a position:

- **Macro**: a name from the _Position macros_ list in the connection settings.
- **Pixels**: centre or top-left X/Y plus width and height on the 12288 × 2848 canvas, converted like the layer calculator: `x = (cx − 6144) / 12288`, `y = (1424 − cy) / 12288`, `scale = max(w, h) / 12288`.
- **Picturall values**: pos X, pos Y and scale, as Commander shows them.

To fill a macro, place the layer in Commander, then run _Layer: capture position into macro_ once. A macro with nothing after `=` has not been captured yet, and actions using it are skipped with a warning in the log.

Every number field can be switched to an expression, e.g. `$(this:column)` for a layer.

## Feedbacks

Each feedback has a **Check on** option: Main, Backup, Main and Backup agree, or Main or Backup.

- Server connected
- Layer play state
- Layer shows collection / slot
- Playback has a cue stack
- Layer is at macro position (within 0.0001)
- Layer has effect

## Variables

`status` shows which servers are connected, e.g. `Main + Backup`. Each server has its own set, with a `main_` or `backup_` prefix:

- `main_status`, `main_version`
- `main_layerN_collection`, `main_layerN_slot`, `main_layerN_media`, `main_layerN_playstate`, `main_layerN_elapsed`, `main_layerN_remaining`
- `main_layerN_position` (`x, y, scale`), `main_layerN_opacity`, `main_layerN_fx1`, `main_layerN_fx2` (effect names)
- `main_playbackN_cuestack`, `main_playbackN_cue`, `main_playbackN_state`, `main_playbackN_progress`

They follow changes made from anywhere, including Picturall Commander and Show Control.
