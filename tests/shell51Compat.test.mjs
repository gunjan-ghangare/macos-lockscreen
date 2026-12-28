import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function extensionJsFiles() {
    const files = ['extension.js', 'prefs.js'];
    for (const name of readdirSync(join(root, 'src'))) {
        if (name.endsWith('.js'))
            files.push(join('src', name));
    }
    return files;
}

const FORBIDDEN = [
    {pattern: /\bx_fill\b/, reason: 'St.Bin x_fill was removed; use child Clutter.ActorAlign / expand'},
    {pattern: /\by_fill\b/, reason: 'St.Bin y_fill was removed; use child Clutter.ActorAlign / expand'},
    {pattern: /\bvertical\s*:/, reason: 'St widget vertical was removed; use orientation: Clutter.Orientation'},
    {pattern: /\bClutter\.Image\b/, reason: 'Clutter.Image was removed; use St.ImageContent or CSS backgrounds'},
    {pattern: /\bClutter\.ClickAction\b/, reason: 'Clutter.ClickAction was removed; use Clutter.ClickGesture'},
    {pattern: /\bClutter\.TapAction\b/, reason: 'Clutter.TapAction was removed; use Clutter.ClickGesture'},
    {pattern: /\bClutter\.get_default_backend\b/, reason: 'Clutter.get_default_backend was removed'},
    {pattern: /\bShell\.GLSLEffect\b/, reason: 'Shell.GLSLEffect was removed; use Clutter.ShaderEffect'},
    {pattern: /\bMeta\.Rectangle\b/, reason: 'Meta.Rectangle was removed; use Mtk.Rectangle'},
    {pattern: /\bClutter\.Color\b/, reason: 'Clutter.Color was removed; use Cogl.Color'},
    {pattern: /button-press-event|touch-event|key-press-event|vfunc_key_press_event/, reason: 'direct Clutter event signals are deprecated; use event controllers'},
];

const SHELL_FORBIDDEN = [
    {pattern: /gi:\/\/Gdk(?:\?|$)/, reason: 'Gdk must not be imported in the GNOME Shell process'},
    {pattern: /gi:\/\/Gtk\b/, reason: 'Gtk must not be imported in the GNOME Shell process'},
    {pattern: /\bGLib\.file_get_contents\b/, reason: 'shell code must not use synchronous GLib.file_get_contents'},
    {pattern: /\.load_contents\(/, reason: 'shell code must not use synchronous Gio.File.load_contents'},
    {pattern: /\.query_exists\(/, reason: 'shell code must not use synchronous Gio.File.query_exists'},
    {pattern: /\.enumerate_children\(/, reason: 'shell code must not use synchronous directory enumeration'},
];

test('extension JS avoids GNOME Shell APIs removed or deprecated by Shell 51', () => {
    const hits = [];
    for (const relative of extensionJsFiles()) {
        const source = readFileSync(join(root, relative), 'utf8');
        for (const rule of FORBIDDEN) {
            if (rule.pattern.test(source))
                hits.push(`${relative}: ${rule.reason}`);
        }
        if (relative === 'prefs.js')
            continue;
        for (const rule of SHELL_FORBIDDEN) {
            if (rule.pattern.test(source))
                hits.push(`${relative}: ${rule.reason}`);
        }
    }
    assert.deepEqual(hits, []);
});

test('Now Playing album art uses St.Bin child alignment instead of fill properties', () => {
    const source = readFileSync(join(root, 'src/nowPlayingWidget.js'), 'utf8');
    assert.match(source, /new St\.Bin\(/);
    assert.match(source, /x_align:\s*Clutter\.ActorAlign\.CENTER/);
    assert.match(source, /y_align:\s*Clutter\.ActorAlign\.CENTER/);
    assert.doesNotMatch(source, /\bx_fill\b/);
    assert.doesNotMatch(source, /\by_fill\b/);
});

test('Now Playing controls call MPRIS transport, seek, shuffle, and loop', () => {
    const source = readFileSync(join(root, 'src/nowPlayingWidget.js'), 'utf8');
    assert.match(source, /_callPlayer\('Previous'\)/);
    assert.match(source, /_callPlayer\('PlayPause'\)/);
    assert.match(source, /_callPlayer\('Next'\)/);
    assert.match(source, /SetPosition/);
    assert.match(source, /'Shuffle'/);
    assert.match(source, /'LoopStatus'/);
    assert.match(source, /GestureState\.CLAIMED/);
    assert.match(source, /setMediaPointerHandler/);
});

test('avatar size stays in logical pixels on fractional scaling', () => {
    const source = readFileSync(join(root, 'src/userBlock.js'), 'utf8');
    assert.match(source, /set_size\(AVATAR_SIZE, AVATAR_SIZE\)/);
    assert.doesNotMatch(source, /AVATAR_SIZE \* scaleFactor/);
    assert.doesNotMatch(source, /BADGE_SIZE \* scaleFactor/);
});

test('adaptive theme samples wallpaper without forbidden blur or pixbuf APIs', () => {
    const sampler = readFileSync(join(root, 'src/wallpaperSampler.js'), 'utf8');
    const decoder = readFileSync(join(root, 'src/wallpaperDecode.js'), 'utf8');
    const theme = readFileSync(join(root, 'src/adaptiveTheme.js'), 'utf8');
    assert.match(decoder, /GdkPixbuf\.Pixbuf\.new_from_stream_async/);
    assert.match(decoder, /load_contents_async|read_async/);
    assert.match(sampler, /downsampleRgba/);
    assert.doesNotMatch(sampler, /gi:\/\/Gdk(?:\?|$)/);
    assert.doesNotMatch(decoder, /gi:\/\/Gdk(?:\?|$)/);
    assert.doesNotMatch(theme, /text-shadow/);
});
