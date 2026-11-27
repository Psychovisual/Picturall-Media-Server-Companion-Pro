# Picturall Pro Dual

One connection drives both Picturall servers: **Main** and **Backup**.

## Setup

| Setting          | Default       | Notes                                                                                            |
| ---------------- | ------------- | ------------------------------------------------------------------------------------------------ |
| Main server IP   | 192.168.10.21 | Required                                                                                         |
| Backup server IP | 192.168.10.22 | Leave empty for a single-server rig                                                              |
| Control port     | 11000         | Same for both servers                                                                            |
| Default target   | Both          | Used by every action set to _Default_                                                            |
| Protocol capture | Off           | Writes every command sent and every line received to the Companion log (timecode ticks left out) |

The connection is green when both servers answer, amber ("Backup offline") when one is down, and red when both are down. Each server reconnects on its own every 2 seconds, and a server that is down never blocks the other.

## Target

Every action has a **Target**: Default, Both, Main or Backup. It can also be an expression that returns `both`, `main`, `backup` or `default`, so one custom variable can point a whole page at one server.

Commands go to every targeted server at the same moment. If a targeted server is offline, the others still get the command and the log says which server missed it.

## Actions

| Action                                              | What it sends                                                                                                                                                       |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Layer: select media                                 | `set sourceN selection slot=S,collection=C`. Never moves the layer                                                                                                  |
| Layer: play / pause / stop                          | `set sourceN control play_state_req=0/5/6`. _Toggle_ reads Main's state (or the first connected target) and sends the same command to every target                  |
| Layers: play / pause / stop a group                 | One line per layer, e.g. `2, 11-24` for STOP LOGO                                                                                                                   |
| Layer: seek                                         | In point, out point, previous or next frame                                                                                                                         |
| Layer: media end action                             | Default, loop, loop collection, random, play next, pause, stop                                                                                                      |
| Cue: run cue                                        | `cue N`                                                                                                                                                             |
| Playback: go / go to cue / load cue stack / release | `set stackN ...`                                                                                                                                                    |
| Custom command                                      | Any command, one per line. Lines pasted straight from the Commander log work: the part before `-->` is dropped. **Learn** copies the last change made on the server |

Every number field can be switched to an expression, e.g. `$(this:column)` for a layer.

## Feedbacks

Each feedback has a **Check on** option: Main, Backup, Both agree, or Either.

- Server connected
- Layer play state
- Layer shows collection / slot
- Playback has a cue stack

## Variables

`status` shows which servers are connected, e.g. `Main + Backup`. Each server has its own set, with a `main_` or `backup_` prefix:

- `main_status`, `main_version`
- `main_layerN_collection`, `main_layerN_slot`, `main_layerN_media`, `main_layerN_playstate`, `main_layerN_elapsed`, `main_layerN_remaining`
- `main_playbackN_cuestack`, `main_playbackN_cue`, `main_playbackN_state`, `main_playbackN_progress`

They follow changes made from anywhere, including Picturall Commander and Show Control.
