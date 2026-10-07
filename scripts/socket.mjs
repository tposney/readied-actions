/**
 * Request and reply over the module socket. A handler runs on the addressed user's client and its
 * return value is sent back; calling yourself runs the handler directly.
 */

import { MODULE_ID } from './constants.mjs';

const CHANNEL = `module.${MODULE_ID}`;
const handlers = {};
const pending = new Map();

export function registerHandler(name, fn) {
    handlers[name] = fn;
}

export function initSocket() {
    game.socket.on(CHANNEL, async (msg) => {
        if (msg.to !== game.user.id) return;
        if (msg.reply) {
            const resolve = pending.get(msg.id);
            pending.delete(msg.id);
            resolve?.(msg.result);
            return;
        }
        let result = null;
        try {
            result = await handlers[msg.name]?.(msg.data, msg.from);
        } catch (err) {
            console.error(`${MODULE_ID} | ${msg.name} failed`, err);
        }
        game.socket.emit(CHANNEL, { reply: true, id: msg.id, to: msg.from, result });
    });
}

/**
 * @param {User} user
 * @param {string} name
 * @param {object} data
 * @param {number} [timeout] ms before giving up with null; 0 waits forever
 */
export async function call(user, name, data, timeout = 0) {
    if (!user) return null;
    if (user.isSelf) return handlers[name]?.(data, game.user.id) ?? null;
    return new Promise(resolve => {
        const id = foundry.utils.randomID();
        pending.set(id, resolve);
        if (timeout) setTimeout(() => {
            if (pending.delete(id)) resolve(null);
        }, timeout);
        game.socket.emit(CHANNEL, { id, name, data, from: game.user.id, to: user.id });
    });
}

/**
 * The user who decides for an actor: its active player owner viewing the scene, else the active GM.
 * Releasing may target tokens and place areas, which needs the scene on the canvas.
 */
export function deciderFor(actor, scene = null) {
    const players = game.users.filter(u => u.active && !u.isGM && actor.testUserPermission(u, 'OWNER')
        && (!scene || u.viewedScene === scene.id));
    return players.find(u => u.character?.id === actor.id) ?? players[0] ?? game.users.activeGM;
}
