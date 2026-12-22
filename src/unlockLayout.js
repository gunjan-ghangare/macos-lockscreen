/* macos-lockscreen@gunjan-ghangare
 * Fixed lock-screen layout. The auth slot keeps a constant height so showing
 * or hiding the password pill never moves the avatar or name.
 */

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';

import {ESC_HINT_HEIGHT, PILL_HEIGHT} from './constants.js';

const AUTH_GAP = 10;
const MIN_BOTTOM_MARGIN = 48;
const MAX_BOTTOM_MARGIN = 60;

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
        return [0, 0];
    }

    vfunc_get_preferred_height(_container, _forWidth) {
        return [0, 0];
    }

    vfunc_allocate(container, box) {
        const [screenWidth, screenHeight] = box.get_size();
        const actorBox = new Clutter.ActorBox();

        this._clockBlock?.applyScale?.(screenHeight);

        const topOffset = Math.max(24, Math.round(screenHeight * 0.05));
        this._allocateCentered(this._clockBlock, actorBox, screenWidth, topOffset);

        const [, userNatHeight] = this._userBlock.get_preferred_height(-1);
        const groupHeight = userNatHeight + AUTH_GAP + PILL_HEIGHT + AUTH_GAP + ESC_HINT_HEIGHT;

        const bottomMargin = Math.max(
            MIN_BOTTOM_MARGIN,
            Math.min(MAX_BOTTOM_MARGIN, Math.round(screenHeight * 0.055))
        );

        const [, clockNatHeight] = this._clockBlock.get_preferred_height(-1);
        const minGroupY = topOffset + clockNatHeight + 16;
        let groupY = screenHeight - bottomMargin - groupHeight;
        if (groupY < minGroupY)
            groupY = minGroupY;
        if (groupY + groupHeight > screenHeight - 8)
            groupY = Math.max(minGroupY, screenHeight - 8 - groupHeight);

        const [, userNatWidth] = this._userBlock.get_preferred_width(-1);
        actorBox.x1 = Math.floor((screenWidth - userNatWidth) / 2);
        actorBox.y1 = groupY;
        actorBox.x2 = actorBox.x1 + userNatWidth;
        actorBox.y2 = groupY + userNatHeight;
        this._userBlock.allocate(actorBox);

        const pillWidth = 220;
        const pillY = groupY + userNatHeight + AUTH_GAP;
        actorBox.x1 = Math.floor((screenWidth - pillWidth) / 2);
        actorBox.y1 = pillY;
        actorBox.x2 = actorBox.x1 + pillWidth;
        actorBox.y2 = pillY + PILL_HEIGHT;
        this._dialog._stack.allocate(actorBox);

        const [, escNatWidth] = this._escHint.get_preferred_width(-1);
        const escY = pillY + PILL_HEIGHT + AUTH_GAP;
        actorBox.x1 = Math.floor((screenWidth - escNatWidth) / 2);
        actorBox.y1 = escY;
        actorBox.x2 = actorBox.x1 + escNatWidth;
        actorBox.y2 = escY + ESC_HINT_HEIGHT;
        this._escHint.allocate(actorBox);

        const notifications = this._dialog._notificationsBox;
        if (notifications?.visible) {
            const [, notificationsNatHeight] = notifications.get_preferred_height(-1);
            const [, notificationsNatWidth] = notifications.get_preferred_width(-1);
            const maxHeight = Math.min(notificationsNatHeight, Math.round(screenHeight * 0.2));
            actorBox.x1 = Math.floor((screenWidth - notificationsNatWidth) / 2);
            actorBox.y1 = Math.max(topOffset + clockNatHeight + 8, groupY - maxHeight - 12);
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
