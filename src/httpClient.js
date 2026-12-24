/* macos-lockscreen@gunjan-ghangare
 * Tiny Soup 3 helpers for weather JSON and remote album art. Requests are
 * asynchronous and cancellable so the lock screen never blocks. Soup 3 follows
 * redirects by default.
 */

import GLib from 'gi://GLib';
import Soup from 'gi://Soup';

const DEFAULT_TIMEOUT_SEC = 12;
const DEFAULT_USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export function createHttpSession() {
    const session = new Soup.Session();
    session.timeout = DEFAULT_TIMEOUT_SEC;
    session.user_agent = DEFAULT_USER_AGENT;
    return session;
}

function decodeBytes(bytes) {
    const data = bytes?.get_data?.() ?? bytes;
    if (!data)
        return '';
    return new TextDecoder().decode(data);
}

export function fetchBytes(session, url, cancellable, {accept = ''} = {}) {
    return new Promise((resolve, reject) => {
        if (!session || !url) {
            reject(new Error('Missing HTTP session or URL'));
            return;
        }

        let message;
        try {
            message = Soup.Message.new('GET', url);
            if (accept) {
                const headers = message.get_request_headers?.() ?? message.request_headers;
                headers?.append?.('Accept', accept);
            }
        } catch (e) {
            reject(e);
            return;
        }

        session.send_and_read_async(
            message,
            GLib.PRIORITY_DEFAULT,
            cancellable,
            (source, result) => {
                try {
                    if (cancellable?.is_cancelled()) {
                        reject(new Error('cancelled'));
                        return;
                    }

                    const bytes = source.send_and_read_finish(result);
                    const status = message.get_status();
                    if (status !== Soup.Status.OK)
                        throw new Error(`HTTP ${status} for ${url}`);
                    resolve(bytes);
                } catch (e) {
                    reject(e);
                }
            }
        );
    });
}

export async function fetchJson(session, url, cancellable) {
    const bytes = await fetchBytes(session, url, cancellable, {
        accept: 'application/json',
    });
    return JSON.parse(decodeBytes(bytes));
}

export const IMAGE_ACCEPT = 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8';
