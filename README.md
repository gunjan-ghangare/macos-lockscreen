# macOS Lock Screen

GNOME Shell 51 extension (`macos-lockscreen@gunjan-ghangare`) that restyles the in-session lock screen to match macOS Sonoma/Sequoia.

Homepage: [https://github.com/gunjan-ghangare/macos-lockscreen](https://github.com/gunjan-ghangare/macos-lockscreen)

The lock screen keeps the wallpaper crisp, shows a large macOS-style clock, and reveals a Liquid Glass capsule password field only after you click the user block or start typing. Rendering stays lightweight and GPU-friendly on Wayland: the wallpaper is frosted once per load, then each glass card shows that static blurred plate with no live backdrop blur.

## Preview

![macOS Lock Screen preview](assets/preview.png)

Liquid Glass Weather, System, and Now Playing cards sit over a crisp wallpaper, with a frosted capsule password prompt.

## Features

- GNOME Shell 51 support, including Wayland lock screens
- Crisp, unblurred lock screen wallpaper
- Optional custom lock screen wallpaper from a local image, with Cover or Contain fit and a darkening scrim
- Upper-center locale-aware date and large clock with a round-dotted colon
- 12-hour / 24-hour clock that follows the system setting, with an optional override
- Clock font weight, opacity, and size from 72–160 px (default 128 px)
- Lock screen widgets:
  - Weather card with cached Open-Meteo readings
  - System stats card with load, battery, RAM, uptime, and network status
  - Now Playing card with MPRIS album cover art, clickable seek bar, Previous / Play/Pause / Next, and Shuffle / Repeat when the player supports them
  - Liquid Glass cards with a luminous sheen, specular rim, and adaptive tint sampled once from the wallpaper so widgets stay readable on dark, light, or busy backgrounds
- Idle MPRIS players such as `kdeconnect.mpris_*` with no real track title stay hidden
- Per-widget toggles, position presets (`bottom-left`, `center`, `right-side`, and others), and X/Y offsets
- Lock screen notifications hidden by default, toggled with `Ctrl+N`
- Transparent top bar with empty left/center and optional white status items on the right
- Lower-center user block with AccountsService avatar or a monogram fallback
- Optional orange logged-in checkmark badge
- Idle helper text: `Click or start typing to unlock`
- Liquid Glass capsule password pill with inline submit button and Caps Lock indicator
- `Esc` returns to the idle lock screen
- Wrong-password damped horizontal shake
- Switch User / multi-user support preserved
- Lightweight GTK4/Adwaita preferences
- Full `disable()` cleanup that restores GNOME's default lock screen

## Requirements

- GNOME Shell 51
- `glib-compile-schemas` (from `libglib2.0-bin` or equivalent)
- `zip` if you build the archive with `make`

## Install

Clone the public repository and build the extension:

```bash
git clone https://github.com/gunjan-ghangare/macos-lockscreen.git
cd macos-lockscreen
make
gnome-extensions install --force dist/macos-lockscreen@gunjan-ghangare.shell-extension.zip
```

Log out and back in. Wayland requires a full log out. On X11 you can restart GNOME Shell with `Alt+F2`, then `r`.

### Manual copy

```bash
make schemas
mkdir -p ~/.local/share/gnome-shell/extensions/macos-lockscreen@gunjan-ghangare
cp -r metadata.json extension.js prefs.js stylesheet.css schemas src \
  ~/.local/share/gnome-shell/extensions/macos-lockscreen@gunjan-ghangare/
```

## Enable

```bash
gnome-extensions enable macos-lockscreen@gunjan-ghangare
```

You can also enable it in the Extensions app or Extension Manager.

Lock the screen with `Super+L` to see the idle lock screen. Click the user block or start typing to reveal the password field. Press `Esc` to return to the idle state. Notifications stay hidden until you press `Ctrl+N`.

## Build

```bash
make
```

This compiles the GSettings schema and writes:

```text
dist/macos-lockscreen@gunjan-ghangare.shell-extension.zip
```

Useful targets:

```bash
make schemas     # compile schemas/gschemas.compiled
make check       # metadata, schema, JS syntax, CSS, and unit tests
make check-zip   # build and verify the installable archive
make clean
```

## Preferences

Open the preferences window with:

```bash
gnome-extensions prefs macos-lockscreen@gunjan-ghangare
```

Available settings:

- Clock font weight: Sonoma default, or lighter/heavier Tahoe-style weights
- Clock opacity
- Clock size from 72–160 px, default 128 px
- Clock format: system default, 12-hour, or 24-hour
- Show or hide the logged-in badge
- Show or hide top-right status items
- Adapt widgets to the wallpaper
- Custom lock screen wallpaper: enable it, choose a PNG/JPEG/WebP/BMP/GIF image, set Cover or Contain, adjust darkening, or Clear to restore the default background
- Lock Screen Widgets: enable Weather, System, and Now Playing independently; set the city (default Nagpur) and °C/°F; show or hide playback buttons; choose each widget's position preset and X/Y offsets; and hide notifications until `Ctrl+N`
- Adaptive widget theme: sample the wallpaper once per load or change, then tune Liquid Glass tint, specular rim, and text contrast. Sampling uses a downscaled buffer and does not run per frame.

Default widget placement is Weather at bottom left, System in the center, and Now Playing stacked below System.

## Disable and uninstall

```bash
gnome-extensions disable macos-lockscreen@gunjan-ghangare
gnome-extensions uninstall macos-lockscreen@gunjan-ghangare
```

Disabling the extension restores GNOME's default lock screen, background blur, and panel layout.

## Troubleshooting

**The extension does not appear after install**  
Confirm the UUID directory exists:

```bash
ls ~/.local/share/gnome-shell/extensions/macos-lockscreen@gunjan-ghangare
gnome-extensions info macos-lockscreen@gunjan-ghangare
```

Then log out and back in.

**GNOME reports that the extension is out of date**  
This build targets GNOME Shell 51 only. Check your version with `gnome-shell --version`.

**The lock screen still looks like stock GNOME**  
Make sure the extension is enabled and that it lists `unlock-dialog` in `session-modes`. If another lock screen extension is enabled, disable it and lock the screen again.

**The wallpaper is still blurred**  
Disable and re-enable the extension, then lock the screen again. If blur remains, check `journalctl -f -o cat /usr/bin/gnome-shell` for errors from `macos-lockscreen@gunjan-ghangare`.

**Preferences do not open**  
Compile the schema and confirm it is installed with the extension:

```bash
glib-compile-schemas ~/.local/share/gnome-shell/extensions/macos-lockscreen@gunjan-ghangare/schemas
```

**Password field does not appear**  
Click the user block or press a letter key. If authentication options such as fingerprint or a smartcard are required, use Login Options / Switch User at the bottom of the lock screen.

**Need logs**

```bash
journalctl -f -o cat /usr/bin/gnome-shell
```

On systems that launch GNOME Shell through a user service:

```bash
journalctl --user -f -o cat
```

## Notes

- This is a desktop GNOME Shell extension, not a web application.
- The extension stays active in the `unlock-dialog` session mode so it can restyle the lock screen while the session is locked.
- Login Options and Switch User remain available so authentication is not blocked by the visual restyle.
- Notifications are hidden on the lock screen until `Ctrl+N`, then hidden again the next time the screen locks. Disabling the extension restores GNOME's original lock screen notifications.
- Source and releases: [https://github.com/gunjan-ghangare/macos-lockscreen](https://github.com/gunjan-ghangare/macos-lockscreen)
