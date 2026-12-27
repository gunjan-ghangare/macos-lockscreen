/* macos-lockscreen@gunjan-ghangare
 * Fixed lock-screen layout.
 *
 * Idle:     Avatar → name → idle hint
 * Password: Avatar → name → password pill → Esc hint
 *
 * The stack is allocated to the pill slot so hit-testing matches the visible
 * password field. SwipeTracker distance is restored by the lock screen manager.
 */

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {
    AUTH_GAP,
    BOTTOM_MARGIN,
    ESC_HINT_HEIGHT,
    PILL_HEIGHT,
    PILL_WIDTH,
    SETTINGS_KEYS,
} from './constants.js';
import {
    DEFAULT_WIDGET_POSITIONS,
    clampWidgetOffset,
    normalizeWidgetPosition,
    placeLockWidgets,
    resolveLockScreenSize,
} from './widgetLayout.js';

function primaryMonitorSize() {
    const monitor = Main.layoutManager?.primaryMonitor;
    return {
        width: Math.round(monitor?.width || 0),
        height: Math.round(monitor?.height || 0),
    };
}

export const MacOSStackLayout = GObject.registerClass(
class MacOSStackLayout extends Clutter.LayoutManager {
    _init(dialog) {
        super._init();
        this._dialog = dialog;
    }

    vfunc_get_preferred_width(_container, _forHeight) {
        return [0, 0];
    }

    vfunc_get_preferred_height(_container, _forWidth) {
        return [0, 0];
    }

    vfunc_allocate(container, box) {
        const [stackWidth, stackHeight] = box.get_size();
        const actorBox = new Clutter.ActorBox();

        this._allocateHidden(this._dialog._clock, actorBox);

        const promptBox = this._dialog._promptBox;
        if (!promptBox)
            return;

        actorBox.x1 = 0;
        actorBox.y1 = 0;
        actorBox.x2 = stackWidth;
        actorBox.y2 = stackHeight;
        promptBox.allocate(actorBox);
    }

    _allocateHidden(actor, actorBox) {
        if (!actor)
            return;

        actorBox.x1 = 0;
        actorBox.y1 = 0;
        actorBox.x2 = 0;
        actorBox.y2 = 0;
        actor.allocate(actorBox);
    }
});

export const MacOSUnlockLayout = GObject.registerClass(
class MacOSUnlockLayout extends Clutter.LayoutManager {
    _init(dialog, clockBlock, userBlock, idleHint, escHint, widgets, settings, onAllocated = null) {
        super._init();

        this._dialog = dialog;
        this._clockBlock = clockBlock;
        this._userBlock = userBlock;
        this._idleHint = idleHint;
        this._escHint = escHint;
        this._widgets = widgets;
        this._settings = settings;
        this._onAllocated = onAllocated;
    }

    vfunc_get_preferred_width(_container, _forHeight) {
        return [0, 0];
    }

    vfunc_get_preferred_height(_container, _forWidth) {
        return [0, 0];
    }

    vfunc_allocate(container, box) {
        const [boxWidth, boxHeight] = box.get_size();
        const monitor = primaryMonitorSize();
        const {width: screenWidth, height: screenHeight} = resolveLockScreenSize({
            boxWidth,
            boxHeight,
            monitorWidth: monitor.width,
            monitorHeight: monitor.height,
        });
        const actorBox = new Clutter.ActorBox();

        this._clockBlock?.applyScale?.(screenHeight);

        const topOffset = Math.max(24, Math.round(screenHeight * 0.05));
        this._allocateCentered(this._clockBlock, actorBox, screenWidth, topOffset);

        const [, userNatHeight] = this._userBlock.get_preferred_height(-1);
        const [, userNatWidth] = this._userBlock.get_preferred_width(-1);

        const escY = screenHeight - BOTTOM_MARGIN - ESC_HINT_HEIGHT;
        const pillY = escY - AUTH_GAP - PILL_HEIGHT;
        const userY = pillY - AUTH_GAP - userNatHeight;
        const userTop = Math.max(topOffset + 16, userY);

        actorBox.x1 = Math.floor((screenWidth - userNatWidth) / 2);
        actorBox.y1 = userTop;
        actorBox.x2 = actorBox.x1 + userNatWidth;
        actorBox.y2 = actorBox.y1 + userNatHeight;
        this._userBlock.allocate(actorBox);

        const pillX = Math.floor((screenWidth - PILL_WIDTH) / 2);
        const pillBox = {
            x: pillX,
            y: pillY,
            width: PILL_WIDTH,
            height: PILL_HEIGHT,
        };
        if (this._dialog._macosLockScreen)
            this._dialog._macosLockScreen.pillBox = pillBox;

        actorBox.x1 = pillX;
        actorBox.y1 = pillY;
        actorBox.x2 = pillX + PILL_WIDTH;
        actorBox.y2 = pillY + PILL_HEIGHT;
        this._idleHint.allocate(actorBox);

        const [, escNatWidth] = this._escHint.get_preferred_width(-1);
        actorBox.x1 = Math.floor((screenWidth - escNatWidth) / 2);
        actorBox.y1 = escY;
        actorBox.x2 = actorBox.x1 + escNatWidth;
        actorBox.y2 = escY + ESC_HINT_HEIGHT;
        this._escHint.allocate(actorBox);

        // Keep the stack on the pill slot so hit-testing matches the visible
        // password field. SwipeTracker distance is restored separately.
        actorBox.x1 = pillX;
        actorBox.y1 = pillY;
        actorBox.x2 = pillX + PILL_WIDTH;
        actorBox.y2 = pillY + PILL_HEIGHT;
        this._dialog._stack.allocate(actorBox);

        const [, clockNatHeight] = this._clockBlock.get_preferred_height(-1);
        const [, clockNatWidth] = this._clockBlock.get_preferred_width(-1);
        const clockBottom = topOffset + clockNatHeight;
        const placed = placeLockWidgets({
            screenWidth,
            screenHeight,
            clockTop: topOffset,
            clockBottom,
            clockWidth: clockNatWidth,
            userTop,
            weather: this._widgetSpec(
                this._widgets?.weather,
                SETTINGS_KEYS.weatherPosition,
                SETTINGS_KEYS.weatherOffsetX,
                SETTINGS_KEYS.weatherOffsetY,
                DEFAULT_WIDGET_POSITIONS.weather
            ),
            system: this._widgetSpec(
                this._widgets?.system,
                SETTINGS_KEYS.systemPosition,
                SETTINGS_KEYS.systemOffsetX,
                SETTINGS_KEYS.systemOffsetY,
                DEFAULT_WIDGET_POSITIONS.system
            ),
            nowPlaying: this._widgetSpec(
                this._widgets?.nowPlaying,
                SETTINGS_KEYS.nowPlayingPosition,
                SETTINGS_KEYS.nowPlayingOffsetX,
                SETTINGS_KEYS.nowPlayingOffsetY,
                DEFAULT_WIDGET_POSITIONS.nowPlaying
            ),
        });

        this._allocatePlaced(this._widgets?.weather, placed.weather, actorBox);
        this._allocatePlaced(this._widgets?.system, placed.system, actorBox);
        this._allocatePlaced(this._widgets?.nowPlaying, placed.nowPlaying, actorBox);
        this._allocateGlass(placed, pillBox, actorBox);

        const notifications = this._dialog._notificationsBox;
        if (notifications?.visible) {
            const [, notificationsNatHeight] = notifications.get_preferred_height(-1);
            const [, notificationsNatWidth] = notifications.get_preferred_width(-1);
            const maxHeight = Math.min(notificationsNatHeight, Math.round(screenHeight * 0.2));
            actorBox.x1 = Math.floor((screenWidth - notificationsNatWidth) / 2);
            actorBox.y1 = Math.max(clockBottom + 8, userTop - maxHeight - 12);
            actorBox.x2 = actorBox.x1 + notificationsNatWidth;
            actorBox.y2 = actorBox.y1 + maxHeight;
            notifications.allocate(actorBox);
        } else if (notifications) {
            this._allocateHidden(notifications, actorBox);
        }

        const authIndicator = this._dialog._authIndicatorButton;
        if (authIndicator?.visible) {
            const [, natHeight] = authIndicator.get_preferred_height(-1);
            const [, natWidth] = authIndicator.get_preferred_width(-1);
            const rtl = authIndicator.get_text_direction() === Clutter.TextDirection.RTL;
            actorBox.x1 = rtl ? screenWidth - natWidth : 0;
            actorBox.y1 = screenHeight - natHeight;
            actorBox.x2 = actorBox.x1 + natWidth;
            actorBox.y2 = screenHeight;
            authIndicator.allocate(actorBox);
        } else if (authIndicator) {
            this._allocateHidden(authIndicator, actorBox);
        }

        const bottomButtons = this._dialog._bottomButtonGroup;
        if (bottomButtons?.visible) {
            const [, natHeight] = bottomButtons.get_preferred_height(-1);
            const [, natWidth] = bottomButtons.get_preferred_width(-1);
            const rtl = bottomButtons.get_text_direction() === Clutter.TextDirection.RTL;
            actorBox.x1 = rtl ? 0 : screenWidth - natWidth;
            actorBox.y1 = screenHeight - natHeight;
            actorBox.x2 = actorBox.x1 + natWidth;
            actorBox.y2 = screenHeight;
            bottomButtons.allocate(actorBox);
        } else if (bottomButtons) {
            this._allocateHidden(bottomButtons, actorBox);
        }

        try {
            this._onAllocated?.();
        } catch {
            // Theme updates must never break lock screen layout.
        }
    }

    _widgetSpec(actor, positionKey, offsetXKey, offsetYKey, fallbackPosition) {
        if (!actor)
            return {visible: false};

        const [, height] = actor.get_preferred_height(-1);
        const [, width] = actor.get_preferred_width(-1);
        return {
            visible: Boolean(actor.visible),
            width,
            height,
            position: normalizeWidgetPosition(this._settings?.get_string?.(positionKey), fallbackPosition),
            offsetX: clampWidgetOffset(this._settings?.get_int?.(offsetXKey)),
            offsetY: clampWidgetOffset(this._settings?.get_int?.(offsetYKey)),
        };
    }

    _allocateGlass(placed, pillBox, actorBox) {
        const glass = this._dialog._macosLockScreen?.glass;
        if (!glass)
            return;

        this._allocatePlaced(glass.weather, placed.weather, actorBox);
        this._allocatePlaced(glass.system, placed.system, actorBox);
        this._allocatePlaced(glass.nowPlaying, placed.nowPlaying, actorBox);

        const promptVisible = (this._dialog._adjustment?.value ?? 0) > 0.05;
        if (promptVisible && pillBox) {
            actorBox.x1 = pillBox.x;
            actorBox.y1 = pillBox.y;
            actorBox.x2 = pillBox.x + pillBox.width;
            actorBox.y2 = pillBox.y + pillBox.height;
            glass.password?.allocate(actorBox);
        } else if (glass.password) {
            this._allocateHidden(glass.password, actorBox);
        }
    }

    _allocatePlaced(actor, placed, actorBox) {
        if (!actor)
            return;
        if (!actor.visible || !placed) {
            this._allocateHidden(actor, actorBox);
            return;
        }

        actorBox.x1 = placed.x;
        actorBox.y1 = placed.y;
        actorBox.x2 = placed.x + placed.width;
        actorBox.y2 = placed.y + placed.height;
        actor.allocate(actorBox);
    }

    _allocateCentered(actor, actorBox, screenWidth, y) {
        if (!actor)
            return;

        const [, natHeight] = actor.get_preferred_height(-1);
        const [, natWidth] = actor.get_preferred_width(-1);
        actorBox.x1 = Math.floor((screenWidth - natWidth) / 2);
        actorBox.y1 = y;
        actorBox.x2 = actorBox.x1 + natWidth;
        actorBox.y2 = y + natHeight;
        actor.allocate(actorBox);
    }

    _allocateHidden(actor, actorBox) {
        if (!actor)
            return;

        actorBox.x1 = 0;
        actorBox.y1 = 0;
        actorBox.x2 = 0;
        actorBox.y2 = 0;
        actor.allocate(actorBox);
    }
});
