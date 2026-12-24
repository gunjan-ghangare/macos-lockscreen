/* macos-lockscreen@gunjan-ghangare
 * Pure helpers for lock screen notification hiding and the Ctrl+N toggle.
 */

export const KEY_N = 110;
export const KEY_N_UPPER = 78;

export function isCtrlNToggle({
    keySymbol = '',
    ctrl = false,
    alt = false,
    superKey = false,
} = {}) {
    if (!ctrl || alt || superKey)
        return false;

    if (keySymbol === KEY_N || keySymbol === KEY_N_UPPER)
        return true;

    const key = String(keySymbol ?? '').toLowerCase();
    return key === 'n';
}

export function notificationsVisibleOnLock({
    hideUntilToggle = true,
    revealed = false,
} = {}) {
    return hideUntilToggle ? Boolean(revealed) : true;
}

export function toggleNotificationsRevealed(revealed) {
    return !revealed;
}

export function notificationsRevealedOnLock() {
    return false;
}

export function shouldHandleCtrlN({
    hideUntilToggle = true,
    keySymbol = '',
    ctrl = false,
    alt = false,
    superKey = false,
} = {}) {
    return Boolean(hideUntilToggle) && isCtrlNToggle({keySymbol, ctrl, alt, superKey});
}
