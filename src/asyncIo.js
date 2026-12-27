/* macos-lockscreen@gunjan-ghangare
 * Asynchronous, cancellable Gio.File helpers for the GNOME Shell process.
 * Shell code must not block the main loop on disk or sysfs reads.
 */

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

export function isIoCancelled(error) {
    if (!error)
        return false;
    try {
        if (error.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
            return true;
    } catch {
        // Some GLib errors do not implement matches().
    }
    return error.code === Gio.IOErrorEnum.CANCELLED;
}

function fileFor(path) {
    return Gio.File.new_for_path(path);
}

function bytesFromContents(contents) {
    if (!contents)
        return null;
    if (contents instanceof Uint8Array)
        return contents;
    if (typeof contents.get_data === 'function')
        return contents.get_data();
    return contents;
}

export function loadFileBytes(path, cancellable = null) {
    return new Promise((resolve, reject) => {
        if (!path) {
            resolve(null);
            return;
        }

        const file = fileFor(path);
        file.load_contents_async(cancellable, (source, result) => {
            try {
                const [, contents] = source.load_contents_finish(result);
                resolve(bytesFromContents(contents));
            } catch (e) {
                if (isIoCancelled(e))
                    resolve(null);
                else
                    reject(e);
            }
        });
    });
}

export async function loadFileText(path, cancellable = null) {
    try {
        const contents = await loadFileBytes(path, cancellable);
        if (!contents?.length)
            return '';
        return new TextDecoder().decode(contents);
    } catch (e) {
        if (isIoCancelled(e))
            return '';
        return '';
    }
}

export function queryFileInfo(path, attributes, cancellable = null) {
    return new Promise((resolve, reject) => {
        if (!path) {
            resolve(null);
            return;
        }

        const file = fileFor(path);
        file.query_info_async(
            attributes,
            Gio.FileQueryInfoFlags.NONE,
            GLib.PRIORITY_DEFAULT,
            cancellable,
            (source, result) => {
                try {
                    resolve(source.query_info_finish(result));
                } catch (e) {
                    if (isIoCancelled(e))
                        resolve(null);
                    else
                        reject(e);
                }
            }
        );
    });
}

export async function fileExists(path, cancellable = null) {
    try {
        const info = await queryFileInfo(path, 'standard::type', cancellable);
        return Boolean(info);
    } catch (e) {
        if (isIoCancelled(e))
            return false;
        return false;
    }
}

export async function fileIsReadable(path, cancellable = null) {
    try {
        const info = await queryFileInfo(
            path,
            'standard::type,access::can-read',
            cancellable
        );
        return Boolean(info) &&
            info.get_file_type() === Gio.FileType.REGULAR &&
            info.get_attribute_boolean('access::can-read');
    } catch (e) {
        if (isIoCancelled(e))
            return false;
        return false;
    }
}

export async function fileMtime(path, cancellable = null) {
    try {
        const info = await queryFileInfo(path, 'time::modified', cancellable);
        return String(info?.get_modification_date_time?.()?.to_unix() ?? 0);
    } catch {
        return '0';
    }
}

export async function fileSize(path, cancellable = null) {
    try {
        const info = await queryFileInfo(path, 'standard::size', cancellable);
        return Number(info?.get_size?.() ?? 0);
    } catch {
        return 0;
    }
}

function makeDirectory(file, cancellable) {
    return new Promise((resolve, reject) => {
        file.make_directory_async(GLib.PRIORITY_DEFAULT, cancellable, (source, result) => {
            try {
                source.make_directory_finish(result);
                resolve();
            } catch (e) {
                if (isIoCancelled(e)) {
                    reject(e);
                    return;
                }
                if (e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.EXISTS)) {
                    resolve();
                    return;
                }
                reject(e);
            }
        });
    });
}

export async function ensureDirectory(path, cancellable = null) {
    if (!path)
        return;

    const file = fileFor(path);
    try {
        await makeDirectory(file, cancellable);
        return;
    } catch (e) {
        if (isIoCancelled(e))
            throw e;
    }

    const parent = file.get_parent();
    if (parent) {
        const parentPath = parent.get_path();
        if (parentPath && parentPath !== path)
            await ensureDirectory(parentPath, cancellable);
    }

    try {
        await makeDirectory(file, cancellable);
    } catch (e) {
        if (isIoCancelled(e))
            throw e;
        if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.EXISTS))
            throw e;
    }
}

export function replaceFileBytes(path, contents, cancellable = null) {
    return new Promise((resolve, reject) => {
        const file = fileFor(path);
        const bytes = contents instanceof GLib.Bytes
            ? contents
            : GLib.Bytes.new(contents ?? new Uint8Array());
        file.replace_contents_bytes_async(
            bytes,
            null,
            false,
            Gio.FileCreateFlags.REPLACE_DESTINATION,
            cancellable,
            (source, result) => {
                try {
                    source.replace_contents_finish(result);
                    resolve(path);
                } catch (e) {
                    reject(e);
                }
            }
        );
    });
}

export function deleteFile(path, cancellable = null) {
    return new Promise((resolve, reject) => {
        const file = fileFor(path);
        file.delete_async(GLib.PRIORITY_DEFAULT, cancellable, (source, result) => {
            try {
                source.delete_finish(result);
                resolve(true);
            } catch (e) {
                if (isIoCancelled(e))
                    reject(e);
                else
                    resolve(false);
            }
        });
    });
}

function nextFiles(enumerator, cancellable) {
    return new Promise((resolve, reject) => {
        enumerator.next_files_async(
            16,
            GLib.PRIORITY_DEFAULT,
            cancellable,
            (source, result) => {
                try {
                    resolve(source.next_files_finish(result) ?? []);
                } catch (e) {
                    reject(e);
                }
            }
        );
    });
}

function closeEnumerator(enumerator) {
    return new Promise(resolve => {
        try {
            enumerator.close_async(GLib.PRIORITY_DEFAULT, null, (source, result) => {
                try {
                    source.close_finish(result);
                } catch {
                    // Enumerator may already be closed.
                }
                resolve();
            });
        } catch {
            resolve();
        }
    });
}

export async function enumerateChildNames(path, cancellable = null) {
    const names = [];
    let enumerator = null;
    try {
        const dir = fileFor(path);
        enumerator = await new Promise((resolve, reject) => {
            dir.enumerate_children_async(
                'standard::name',
                Gio.FileQueryInfoFlags.NONE,
                GLib.PRIORITY_DEFAULT,
                cancellable,
                (source, result) => {
                    try {
                        resolve(source.enumerate_children_finish(result));
                    } catch (e) {
                        reject(e);
                    }
                }
            );
        });

        while (true) {
            const batch = await nextFiles(enumerator, cancellable);
            if (!batch.length)
                break;
            for (const info of batch) {
                const name = info.get_name();
                if (name)
                    names.push(name);
            }
        }
    } catch (e) {
        if (!isIoCancelled(e))
            return names;
        return names;
    } finally {
        if (enumerator)
            await closeEnumerator(enumerator);
    }
    return names;
}
