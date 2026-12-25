/* macos-lockscreen@gunjan-ghangare
 * Screen-aligned frosted wallpaper plates behind Liquid Glass cards.
 * The blurred texture is generated once per wallpaper load; layout only
 * repositions the clipped plates.
 */

import Clutter from 'gi://Clutter';
import St from 'gi://St';

import {GLASS_RADIUS} from './adaptiveTheme.js';
import {escapeCssUrl} from './wallpaperSettings.js';

const BACKDROP_CLASS = 'macos-lockscreen-glass-backdrop';

function destroyActor(actor) {
    try {
        actor?.destroy();
    } catch {
        // Actor may already be destroyed with the unlock dialog.
    }
}

function makeBackdrop(radius) {
    return new St.Widget({
        style_class: BACKDROP_CLASS,
        reactive: false,
        clip_to_allocation: true,
        x_expand: false,
        y_expand: false,
        style: `border-radius: ${radius}px;`,
    });
}

export class GlassBackdrop {
    constructor() {
        this._mainBox = null;
        this._actors = {};
        this._imageUri = '';
        this._screenWidth = 0;
        this._screenHeight = 0;
    }

    get actors() {
        return this._actors;
    }

    attach(mainBox) {
        this.detach();
        this._mainBox = mainBox;
        if (!mainBox)
            return;

        this._actors = {
            weather: makeBackdrop(GLASS_RADIUS),
            system: makeBackdrop(GLASS_RADIUS),
            nowPlaying: makeBackdrop(GLASS_RADIUS),
            password: makeBackdrop(999),
        };

        for (const actor of Object.values(this._actors)) {
            try {
                mainBox.insert_child_at_index(actor, 0);
            } catch {
                mainBox.add_child(actor);
            }
        }
    }

    detach() {
        for (const actor of Object.values(this._actors))
            destroyActor(actor);
        this._actors = {};
        this._mainBox = null;
        this._imageUri = '';
    }

    setImage(path, screenWidth, screenHeight) {
        this._screenWidth = Math.max(1, Math.round(screenWidth) || 1);
        this._screenHeight = Math.max(1, Math.round(screenHeight) || 1);
        this._imageUri = path ? escapeCssUrl(path.startsWith('file:') ? path : `file://${path}`) : '';
        this._paintAll();
    }

    sync({weather, system, nowPlaying, password, passwordVisible = false} = {}) {
        this._place('weather', weather, GLASS_RADIUS);
        this._place('system', system, GLASS_RADIUS);
        this._place('nowPlaying', nowPlaying, GLASS_RADIUS);
        this._place('password', passwordVisible ? password : null, 999);
    }

    _place(name, rect, radius) {
        const actor = this._actors[name];
        if (!actor)
            return;

        if (!rect || rect.width <= 0 || rect.height <= 0) {
            actor.hide();
            return;
        }

        actor.show();
        actor.set_position(Math.round(rect.x), Math.round(rect.y));
        actor.set_size(Math.round(rect.width), Math.round(rect.height));
        this._paint(actor, rect, radius);
    }

    _paintAll() {
        for (const actor of Object.values(this._actors)) {
            if (!actor?.visible)
                continue;
            this._paint(actor, {
                x: actor.x,
                y: actor.y,
                width: actor.width,
                height: actor.height,
            }, actor === this._actors.password ? 999 : GLASS_RADIUS);
        }
    }

    _paint(actor, rect, radius) {
        if (!this._imageUri) {
            actor.style = `border-radius: ${radius}px; background-color: rgba(18, 22, 28, 0.42);`;
            return;
        }

        actor.style = [
            `border-radius: ${radius}px`,
            `background-image: url("${this._imageUri}")`,
            `background-size: ${this._screenWidth}px ${this._screenHeight}px`,
            `background-position: ${-Math.round(rect.x)}px ${-Math.round(rect.y)}px`,
            'background-repeat: no-repeat',
        ].join('; ');
    }
}
