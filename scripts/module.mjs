import { MODULE_ID, BEHAVIOR_TYPE, t, midiActive, readiedData, readiedEffect } from './constants.mjs';
import { initSocket, registerHandler } from './socket.mjs';
import { openReadyDialog, ready, createRegion, endReadied, holdingFor } from './ready.mjs';
import { release, promptHandler } from './release.mjs';
import { ReadiedTriggerBehavior, onTurnChange, registerActivityHooks } from './triggers.mjs';

Hooks.once('init', () => {
    CONFIG.RegionBehavior.dataModels[BEHAVIOR_TYPE] = ReadiedTriggerBehavior;
    CONFIG.RegionBehavior.typeIcons[BEHAVIOR_TYPE] = 'fa-solid fa-hourglass-half';

    game.settings.register(MODULE_ID, 'promptTimeout', {
        name: 'READIED.Settings.PromptTimeout.Name',
        hint: 'READIED.Settings.PromptTimeout.Hint',
        scope: 'world', config: true, type: Number, default: 30,
        range: { min: 0, max: 300, step: 5 }
    });

    game.modules.get(MODULE_ID).api = { openReadyDialog, ready, release, endReadied, readiedEffect };
});

Hooks.once('ready', () => {
    initSocket();
    registerHandler('prompt', promptHandler);
    registerHandler('createRegion', (data) => game.user.isGM ? createRegion(data) : null);
    registerActivityHooks();
});

Hooks.on('combatTurnChange', onTurnChange);

// midi ends a concentration once its last dependent goes; without midi, end the held one ourselves
Hooks.on('deleteActiveEffect', (effect) => {
    if (midiActive() || !game.users.activeGM?.isSelf || !readiedData(effect)) return;
    const holding = holdingFor(effect);
    if (holding && !holding.getDependents().length) holding.delete();
});

Hooks.on('renderTokenHUD', (hud, html) => {
    const actor = hud.document?.actor;
    if (!actor?.isOwner) return;
    const readied = readiedEffect(actor);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `control-icon${readied ? ' active' : ''}`;
    button.dataset.tooltip = readied ? readied.name : t('HUD.Ready');
    button.setAttribute('aria-label', button.dataset.tooltip);
    button.innerHTML = '<i class="fa-solid fa-hourglass-half" inert></i>';
    button.addEventListener('click', () => {
        hud.close();
        openReadyDialog(actor, { token: hud.document });
    });
    html.querySelector('.col.left')?.append(button);
});

Hooks.on('renderChatMessageHTML', (message, html) => {
    for (const button of html.querySelectorAll('[data-readied]')) {
        const effect = fromUuidSync(button.dataset.effect, { strict: false });
        if (!effect?.isOwner) {
            button.disabled = true;
            continue;
        }
        button.addEventListener('click', async () => {
            const live = fromUuidSync(button.dataset.effect, { strict: false });
            if (!live) return ui.notifications.info(t('Notify.Gone'));
            if (button.dataset.readied === 'release') await release(live, null);
            else await endReadied(live, 'Cancelled');
        });
    }
});
