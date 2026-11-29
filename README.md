# Readied Actions

The Ready action for D&D 5e (2024) on Foundry v14 and dnd5e 6.

Choose what you will do and what sets it off. When the trigger happens, you are asked whether to
release it with your reaction.

## Readying

- **Readying the next action:** click the hourglass on the token HUD, or use the "Ready the next action" keybinding. The next weapon, spell or feature you use is readied instead of used, from anywhere: the sheet, the hotbar, Token Action HUD.
- **From the sheet:** right-click an item and choose **Ready**.
- **From a list:** right-click the HUD hourglass for a short searchable list of equipped weapons, prepared spells and action features, favourites first.
- **The trigger dialog then asks:**
  - **The trigger:** a creature comes within, or leaves, a distance of you; it starts or ends its turn; it attacks, casts a spell or does anything; or you release it yourself.
  - **The distance:** starts at the action's reach (melee reach, touch, a self-centred area's size, or normal range); you can change it.
  - **The creature:** hostile, any, an ally, or the creature you have targeted.
  - **Confirm target:** "unless it is hostile" (the default, set in the settings), always, or never.

## Paying

| | When readied | When released |
|---|---|---|
| Spell | Everything the cast costs, through dnd5e's own usage dialog: slot and upcasting, material components, uses, charges | Nothing: cast at the readied level |
| Weapon or feature | Nothing | Normal use: ammunition, uses |

- **Holding a spell:** a readied spell is held with concentration. Losing concentration loses the spell.
- **Refunds:** the GM can refund a misclick from the chat card.

## When it triggers

- **Range triggers:** use a zone attached to the token, visible only to the GM. Core stops the moving creature at the zone's edge, and its movement waits while you decide.
- **The prompt:**
  - goes to the readied creature's player if they are viewing the scene, otherwise to the GM;
  - closes as "Hold" after the timeout in the settings;
  - turn and activity triggers don't ask when the creature is out of reach;
  - range triggers ask with a warning.
- **The target:**
  - the creature that set it off;
  - when confirmation applies, the prompt lists the creatures the action can reach, so a party member isn't hit by mistake;
  - area spells are placed as usual.
- **Release:**
  - runs as a midi-qol workflow when midi is active: midi's target, range and reaction checks apply, and the reaction is spent;
  - without midi, it is a plain dnd5e use.

## Ending

- **When it lapses:** the "Readied" effect shows on the token and ends at the start of the actor's next turn (dnd5e's *start of target's turn*).
- **Cancelling:** delete the effect, or use Cancel on the chat card.

## With midi-qol 15

With midi-qol 15 (midi-next), the module readies and releases through midi's deferred uses, and midi watches the trigger:

- **Paying:** the Ready action is spent through midi's action ledger. The release spends the reaction; it is refused, and the action stays readied, while the reaction is already spent. midi holds a readied spell's concentration and lapses it.
- **Range triggers:** no zone. midi stops a mover in the first space within the distance (entering) or the last space before it (leaving), in or out of combat, with no GM needed.
- **The prompt:** midi asks the owner once, with this module's wording and target list. While midi's hub is running, the question is answered in the hub's inbox (Release at each creature in reach, or Hold), with a way to this module's dialog.

With midi-qol 14 or without midi, everything works as described above.

## Requirements

- **Required:** Foundry v14 and dnd5e 6.
- **Recommended:** midi-qol, which runs the release as a workflow, spends the reaction and cleans up the held concentration. With midi, the armed use is caught through libWrapper, which midi requires; without midi, through dnd5e's `preUseActivity`.
- **Needed for range triggers:** a GM must be connected, because only GMs can create regions with behaviours.

## Development

- **`npm test`:** unit tests of the pure rules in `scripts/logic.mjs` (node).
- **`dev/readied-actions-tests/`:** the Quench suite, a separate development module.
  - **Setup:** symlink it into the world's `Data/modules`, enable it with Quench, and make "test scene" active. Foundry finds new module folders only when the server starts.
  - **Behaviour:** each test restores the world afterwards. Tests needing midi-qol are skipped without it.
- **`npm run package`:** builds `dist/readied-actions.zip` with only the released files. Tests, `dev/`, `build/` and `docs/` stay out.
