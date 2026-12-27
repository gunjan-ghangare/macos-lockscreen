UUID := macos-lockscreen@gunjan-ghangare
SCHEMA_DIR := schemas
SCHEMA_XML := $(SCHEMA_DIR)/org.gnome.shell.extensions.macos-lockscreen.gschema.xml
DIST := dist
PACK := $(DIST)/pack
ZIP := $(DIST)/$(UUID).shell-extension.zip

JS_FILES := extension.js prefs.js $(wildcard src/*.js)
CSS_FILES := stylesheet.css

.PHONY: all schemas zip check check-metadata check-schema check-syntax check-css check-compat check-unit check-zip install clean

all: zip

schemas:
	glib-compile-schemas $(SCHEMA_DIR)/

check-metadata:
	python3 -c 'import json,sys; m=json.load(open("metadata.json")); \
assert m["uuid"]=="$(UUID)"; \
assert m["shell-version"]==["51"]; \
assert m["session-modes"]==["user","unlock-dialog"]; \
assert m["settings-schema"]=="org.gnome.shell.extensions.macos-lockscreen"; \
assert m["url"]=="https://github.com/gunjan-ghangare/macos-lockscreen"; \
print("metadata.json: ok")'

check-schema: schemas
	python3 -c 'import pathlib; p=pathlib.Path("$(SCHEMA_DIR)/gschemas.compiled"); \
assert p.is_file() and p.stat().st_size>0; print("gschemas.compiled: ok")'
	glib-compile-schemas --strict --dry-run $(SCHEMA_DIR)/

check-syntax:
	@for f in $(JS_FILES); do \
		node --check "$$f" || exit 1; \
		echo "syntax ok: $$f"; \
	done
	@if command -v gjs >/dev/null 2>&1; then \
		echo "gjs available: $$(gjs --version)"; \
	fi

check-css:
	python3 -c 'from pathlib import Path; css=Path("stylesheet.css").read_text(); \
assert css.count("{")==css.count("}"), "unbalanced CSS braces"; \
assert "backdrop-filter" not in css; \
assert "Shell.BlurEffect" not in css; \
assert "text-shadow" not in css; \
assert "background-position" not in css; \
assert "font-feature-settings" not in css; \
import re; \
families=re.findall(r"font-family:\\s*([^;]+);", css); \
assert all("," not in fam for fam in families), families; \
print("stylesheet.css: ok")'

check-compat:
	python3 -c 'from pathlib import Path; \
files=[Path("extension.js"), Path("prefs.js"), *sorted(Path("src").glob("*.js"))]; \
shell=[Path("extension.js"), *sorted(Path("src").glob("*.js"))]; \
forbidden=["x_fill","y_fill","Clutter.Image","Clutter.ClickAction","Clutter.TapAction","Clutter.get_default_backend","Shell.GLSLEffect","Meta.Rectangle","Clutter.Color","button-press-event","touch-event","key-press-event","vfunc_key_press_event"]; \
shell_forbidden=["gi://Gdk?","gi://Gtk","gi://Adw","GLib.file_get_contents","GLib.file_set_contents","load_contents(","query_exists(","enumerate_children("]; \
hits=[]; \
[hits.append(f"{path}: {token}") for path in files for token in forbidden if token in path.read_text()]; \
[hits.append(f"{path}: {token}") for path in shell for token in shell_forbidden if token in path.read_text()]; \
assert not hits, hits; \
print("shell 51 compat: ok")'

check-unit:
	node --test tests/*.test.mjs

check: check-metadata check-schema check-syntax check-css check-compat check-unit

zip: check
	rm -rf $(PACK) $(ZIP)
	mkdir -p $(PACK)/schemas $(PACK)/src
	cp metadata.json extension.js prefs.js stylesheet.css LICENSE $(PACK)/
	cp $(SCHEMA_XML) $(PACK)/schemas/
	cp src/*.js $(PACK)/src/
	cd $(PACK) && zip -qr ../$(UUID).shell-extension.zip .
	@echo "built $(ZIP)"

check-zip: zip
	python3 -c 'import zipfile; z=zipfile.ZipFile("$(ZIP)"); names=set(z.namelist()); \
need=["metadata.json","extension.js","prefs.js","stylesheet.css","LICENSE", \
"schemas/org.gnome.shell.extensions.macos-lockscreen.gschema.xml", \
"src/constants.js","src/clockWidget.js","src/asyncIo.js", \
"src/userBlock.js","src/authStyler.js","src/panelStyler.js", \
"src/unlockLayout.js","src/lockScreenManager.js", \
"src/wallpaperSettings.js","src/wallpaperRenderer.js", \
"src/weatherSettings.js","src/weatherWidget.js","src/httpClient.js", \
"src/mediaHelpers.js","src/nowPlayingWidget.js","src/widgetRow.js", \
"src/widgetLayout.js","src/notificationSettings.js","src/systemWidget.js", \
"src/systemSettings.js","src/clockSettings.js", \
"src/adaptiveTheme.js","src/wallpaperSampler.js","src/wallpaperDecode.js", \
"src/adaptiveThemeController.js","src/wallpaperBlur.js", \
"src/glassBackdrop.js","src/pngEncoder.js"]; \
missing=[n for n in need if n not in names]; \
assert not missing, missing; \
assert "README.md" not in names and "schemas/gschemas.compiled" not in names; \
assert not any(n.startswith("tests/") or n.startswith("assets/") for n in names); \
print("zip contents: ok"); \
print("\n".join(sorted(names)))'

install: zip
	gnome-extensions install --force $(ZIP)

clean:
	rm -rf $(DIST) $(SCHEMA_DIR)/gschemas.compiled
