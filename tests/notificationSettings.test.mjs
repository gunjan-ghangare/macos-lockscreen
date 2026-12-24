import assert from 'node:assert/strict';
import test from 'node:test';

import {
    KEY_N,
    KEY_N_UPPER,
    isCtrlNToggle,
    notificationsRevealedOnLock,
    notificationsVisibleOnLock,
    shouldHandleCtrlN,
    toggleNotificationsRevealed,
} from '../src/notificationSettings.js';

test('detects Ctrl+N without treating plain typing as a toggle', () => {
    assert.equal(isCtrlNToggle({keySymbol: 'n', ctrl: true}), true);
    assert.equal(isCtrlNToggle({keySymbol: 'N', ctrl: true}), true);
    assert.equal(isCtrlNToggle({keySymbol: KEY_N, ctrl: true}), true);
    assert.equal(isCtrlNToggle({keySymbol: KEY_N_UPPER, ctrl: true}), true);
    assert.equal(isCtrlNToggle({keySymbol: 'n', ctrl: false}), false);
    assert.equal(isCtrlNToggle({keySymbol: 'n', ctrl: true, alt: true}), false);
    assert.equal(isCtrlNToggle({keySymbol: 'n', ctrl: true, superKey: true}), false);
    assert.equal(isCtrlNToggle({keySymbol: 'm', ctrl: true}), false);
    assert.equal(shouldHandleCtrlN({hideUntilToggle: true, keySymbol: 'n', ctrl: true}), true);
    assert.equal(shouldHandleCtrlN({hideUntilToggle: false, keySymbol: 'n', ctrl: true}), false);
});

test('hides notifications until Ctrl+N and resets them on the next lock', () => {
    assert.equal(notificationsRevealedOnLock(), false);
    assert.equal(notificationsVisibleOnLock({hideUntilToggle: true, revealed: false}), false);
    assert.equal(notificationsVisibleOnLock({hideUntilToggle: true, revealed: true}), true);
    assert.equal(notificationsVisibleOnLock({hideUntilToggle: false, revealed: false}), true);

    let revealed = notificationsRevealedOnLock();
    revealed = toggleNotificationsRevealed(revealed);
    assert.equal(notificationsVisibleOnLock({hideUntilToggle: true, revealed}), true);
    revealed = toggleNotificationsRevealed(revealed);
    assert.equal(notificationsVisibleOnLock({hideUntilToggle: true, revealed}), false);

    revealed = true;
    revealed = notificationsRevealedOnLock();
    assert.equal(notificationsVisibleOnLock({hideUntilToggle: true, revealed}), false);
});
