/* macos-lockscreen@gunjan-ghangare
 * Layout manager that places the macOS clock, user block, and password prompt.
 */

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

export const MacOSUnlockLayout = GObject.registerClass(
class MacOSUnlockLayout extends Clutter.LayoutManager {
    _init(dialog, clockBlock, userBlock, escHint) {
        super._init();

        this._dialog = dialog;
        this._clockBlock = clockBlock;
        this._userBlock = userBlock;
        this._escHint = escHint;
    }

    vfunc_get_preferred_width(_container, _forHeight) {
        const monitor = Main.layoutManager.primaryMonitor;
        const width = monitor?.width ?? 0;
        return [width, width];
    }

    vfunc_get_preferred_height(_container, _forWidth) {
        const monitor = Main.layoutManager.primaryMonitor;
        const height = monitor?.height ?? 0;
        return [height, height];
    }

    vfunc_allocate(container, box) {
        const [width, height] = box.get_size();
        const monitor = Main.layoutManager.primaryMonitor;
        const screenWidth = monitor?.width ?? width;
        const screenHeight = monitor?.height ?? height;
        const actorBox = new Clutter.ActorBox();

        this._allocateCentered(this._clockBlock, actorBox, screenWidth, Math.round(screenHeight * 0.085));

        const stack = this._dialog._stack;
        const promptVisible = Boolean(this._dialog._promptBox?.visible);
        const [, , stackWidth, stackHeight] = stack.get_preferred_size();
        const [, , userWidth, userHeight] = this._userBlock.get_preferred_size();
        const [, , escWidth, escHeight] = this._escHint.get_preferred_size();

        const columnWidth = Math.max(stackWidth, userWidth, 280);
        const columnX = Math.floor((screenWidth - columnWidth) / 2);
        const bottomPad = Math.round(screenHeight * 0.065);
        const promptGap = promptVisible ? 10 : 0;
        const escGap = promptVisible ? 8 : 0;
        const promptHeight = promptVisible ? stackHeight : 0;
        const hintHeight = promptVisible ? escHeight : 0;

        const userY = Math.max(
            Math.round(screenHeight * 0.52),
            screenHeight - bottomPad - userHeight - promptHeight - hintHeight - promptGap - escGap
        );

        actorBox.x1 = Math.floor((screenWidth - userWidth) / 2);
        actorBox.y1 = userY;
        actorBox.x2 = actorBox.x1 + userWidth;
        actorBox.y2 = userY + userHeight;
        this._userBlock.allocate(actorBox);

        if (promptVisible) {
            actorBox.x1 = columnX;
            actorBox.y1 = userY + userHeight + promptGap;
            actorBox.x2 = columnX + columnWidth;
            actorBox.y2 = actorBox.y1 + stackHeight;
            stack.allocate(actorBox);

            actorBox.x1 = Math.floor((screenWidth - escWidth) / 2);
            actorBox.y1 = userY + userHeight + promptGap + stackHeight + escGap;
            actorBox.x2 = actorBox.x1 + escWidth;
            actorBox.y2 = actorBox.y1 + escHeight;
            this._escHint.allocate(actorBox);
        } else {
            actorBox.x1 = 0;
            actorBox.y1 = 0;
            actorBox.x2 = 0;
            actorBox.y2 = 0;
            stack.allocate(actorBox);
            this._escHint.allocate(actorBox);
        }

        const notifications = this._dialog._notificationsBox;
        if (notifications) {
            const [, , notificationsWidth, notificationsHeight] = notifications.get_preferred_size();
            const maxHeight = Math.min(notificationsHeight, Math.round(screenHeight * 0.22));
            actorBox.x1 = Math.floor((screenWidth - notificationsWidth) / 2);
            actorBox.y1 = Math.max(0, userY - maxHeight - 16);
            actorBox.x2 = actorBox.x1 + notificationsWidth;
            actorBox.y2 = actorBox.y1 + maxHeight;
            notifications.allocate(actorBox);
        }

        const authIndicator = this._dialog._authIndicatorButton;
        if (authIndicator?.visible) {
            const [, , natWidth, natHeight] = authIndicator.get_preferred_size();
            const rtl = authIndicator.get_text_direction() === Clutter.TextDirection.RTL;
            actorBox.x1 = rtl ? screenWidth - natWidth : 0;
            actorBox.y1 = screenHeight - natHeight;
            actorBox.x2 = actorBox.x1 + natWidth;
            actorBox.y2 = screenHeight;
            authIndicator.allocate(actorBox);
        }

        const bottomButtons = this._dialog._bottomButtonGroup;
        if (bottomButtons?.visible) {
            const [, , natWidth, natHeight] = bottomButtons.get_preferred_size();
            const rtl = bottomButtons.get_text_direction() === Clutter.TextDirection.RTL;
            actorBox.x1 = rtl ? 0 : screenWidth - natWidth;
            actorBox.y1 = screenHeight - natHeight;
            actorBox.x2 = actorBox.x1 + natWidth;
            actorBox.y2 = screenHeight;
            bottomButtons.allocate(actorBox);
        }
    }

    _allocateCentered(actor, actorBox, screenWidth, y) {
        if (!actor)
            return;

        const [, , natWidth, natHeight] = actor.get_preferred_size();
        actorBox.x1 = Math.floor((screenWidth - natWidth) / 2);
        actorBox.y1 = y;
        actorBox.x2 = actorBox.x1 + natWidth;
        actorBox.y2 = y + natHeight;
        actor.allocate(actorBox);
    }
});
