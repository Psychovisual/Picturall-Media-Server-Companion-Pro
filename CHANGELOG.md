# Changelog

## 0.2.1

Ready for other people's rigs.

**What's new**

- New connections start with empty Main and Backup addresses, and with a few example macros instead of our rig's macro names.
- "Both" now reads "Main and Backup" everywhere: the default target, every action's Target, and the feedbacks' Check on.
- A new action's Target starts on the connection's default target, so it shows "Main and Backup" instead of "Default". Actions set to Default keep following the connection setting, and the dropdown now names it, e.g. "Main and Backup (follows the connection default)".
- Connections made with 0.1 or 0.2 keep their addresses and macros. If one never saved a macro list, it gets the 0.2.0 list of our macro names back.

- New action _Layer: fade opacity_: fade a layer to a value over up to 10 seconds without a Wait. Picturall has no timed fade command, so the module sends 25 steps a second to each targeted server. A new fade or opacity action on the same layer takes over.

**Which machines need it:** the Companion machine only.

**What to check on the rig**

1. Import the package over 0.2.0: your existing connection keeps 192.168.10.21 / .22 and your macros.
2. Add a second, test connection: its addresses are empty and its macros are the examples. Delete it after.
3. Add a new action: its Target shows Main and Backup. A 0.2.0 action set to Default shows "Main and Backup (follows the connection default)".
4. _Layer: fade opacity_ to 0 over 5 s on a spare layer, Target Main and Backup: both outputs fade together and smoothly. Press a fade back to 1 halfway: it turns around from where it is.

## 0.2.0

Layer looks from Companion: position, macros, opacity, rotation, colour and effects.

**What's new**

- _Learn_ no longer picks up the timecode `sync` lines a playing layer sends all the time. It only learns a real change, and only the values that changed (e.g. `set layer3 composition intensity=0.4`).
- Position macros in the connection settings, seeded with your Commander macro names. _Layer: capture position into macro_ fills one from a layer you placed in Commander. Editing macros no longer reconnects the servers.
- New actions: _select media and position_, _position_ (macro, pixels or Picturall values), _opacity_, _rotation and spin_, _colour correction_ (one setting, all ten, reset), _effect_ (by name, with parameters), _effect parameter_, _effect off_. Opacity, colour and effect parameters can step up or down. Every one has a Target and a Learn button.
- New variables per layer and server: position, opacity, effect 1 and effect 2 names.
- New feedbacks: _Layer is at macro position_ and _Layer has effect_.
- Ready for the Bitfocus module store: the module id is now `analogway-picturall-dual` (their manufacturer-product naming rule). Existing connections made under `picturall-pro-dual` carry over, so nothing needs re-adding. The package file is now `analogway-picturall-dual-0.2.0.tgz`.

Draw mode is left out until the Picturall documentation confirms the numbers. The Commander log only shows `draw_mode=0` and `draw_mode=2`. Use _Custom command_ with Learn if you need it before then.

**Which machines need it:** the Companion machine only.

**What to check on the rig**

1. **Effect numbering.** In Commander, set layer 1 effect 1 to Wave, then Chromakey, then Drop Shadow. `$(<label>:main_layer1_fx1)` should read the same names. If it shows a different name, the list is off: send me what Commander shows and what the variable shows.
2. **Learn.** With a clip playing, change a layer's opacity in Commander and press Learn on a _Custom command_: it should give `set layerN composition intensity=...`, never a `sync` line.
3. **Macros.** Place a layer on POS_DESK in Commander, run _capture position into macro_ for POS_DESK, then move the layer and press a _Layer: position_ key using that macro: it goes back on both servers.
4. **Pixels.** A _Layer: position_ in pixel mode with centre 5952, 1296 and size 8754 × 1989 should match the layer calculator (−0.015625, 0.010417, 0.712402).

## 0.1.0

First version: one connection for Main and Backup.

**What's new**

- Main and Backup in one connection, each with its own reconnect. Status is green with both, amber with one, red with none.
- A Target option on every action: Default, Both, Main or Backup. The default comes from the connection settings (Both).
- All actions of the stock Picturall module, plus _Layer: select media_ (collection and slot) and _Layers: play / pause / stop a group_.
- Fixed from the stock module: _Load cue stack_ sent `cue_stack=1major=0 minor=0` (missing comma), and the play state variable never filled in.
- Custom command takes several lines, accepts lines pasted from the Commander log, and _Learn_ skips the read-only reports.
- Variables and feedbacks per server for layers (collection, slot, media file, play state, time) and playbacks.
- Protocol capture switch in the settings.

**Which machines need it:** the Companion machine only.

**What to check on the rig**

1. Import the `.tgz` (Modules, Import module package), add a _Picturall Pro Dual_ connection. It should go green showing "Main + Backup".
2. Add _Layer: select media_ with Target Both on a spare layer (e.g. 27). Press it: the same media appears on both servers.
3. Set the Target to Main, pick other media: only Main changes. Do the same for Backup.
4. Pull Backup's network cable: the connection turns amber ("Backup offline"), and keys still work on Main. Plug it back: green again within a few seconds.
5. Change a layer in Commander: `$(<label>:main_layerN_media)` shows the new file.
6. _Cue: run cue_ now sends `cue N` (Analog Way's documented form). The stock module sent `set cue1 playback cue=N`. Check it runs the right cue.
