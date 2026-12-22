/* macos-lockscreen@gunjan-ghangare
 * Compact lock-screen layout: clock near the top, auth group anchored above
 * the bottom edge with no stretched gaps.
 */

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';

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

        const promptVisible = Boolean(this._dialog._promptBox?.visible);
        const [, userNatHeight] = this._userBlock.get_preferred_height(-1);
        const [, promptNatHeight] = promptVisible
            ? this._dialog._promptBox.get_preferred_height(-1)
            : [0, 0];
        const [, escNatHeight] = promptVisible
            ? this._escHint.get_preferred_height(-1)
            : [0, 0];

        const promptHeight = promptVisible ? Math.max(32, Math.min(promptNatHeight, 120)) : 0;
        const escHeight = promptVisible ? escNatHeight : 0;
        const groupHeight = userNatHeight +
            (promptVisible ? AUTH_GAP + promptHeight + AUTH_GAP + escHeight : 0);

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

        const stack = this._dialog._stack;
        if (promptVisible) {
            const pillWidth = 220;
            actorBox.x1 = Math.floor((screenWidth - pillWidth) / 2);
            actorBox.y1 = groupY + userNatHeight + AUTH_GAP;
            actorBox.x2 = actorBox.x1 + pillWidth;
            actorBox.y2 = actorBox.y1 + promptHeight;
            stack.allocate(actorBox);

            const [, escNatWidth] = this._escHint.get_preferred_width(-1);
            actorBox.x1 = Math.floor((screenWidth - escNatWidth) / 2);
            actorBox.y1 = groupY + userNatHeight + AUTH_GAP + promptHeight + AUTH_GAP;
            actorBox.x2 = actorBox.x1 + escNatWidth;
            actorBox.y2 = actorBox.y1 + escHeight;
            this._escHint.allocate(actorBox);
        } else {
            this._allocateHidden(stack, actorBox);
            this._allocateHidden(this._escHint, actorBox);
        }

        this._allocateHidden(this._dialog._clock, actorBox);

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
