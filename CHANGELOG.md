# Changelog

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
