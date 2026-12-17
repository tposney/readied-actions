# Readied Actions

The Ready action for D&D 5e (2024) on Foundry v14 and dnd5e 6.

Choose what you will do and what sets it off. When the trigger happens, you are asked whether to
release it with your reaction.

Version 14.20.0 is the first release, alongside midi-qol 14.20.0 (midi-next). It also works with earlier midi-qol 14.x
or without midi-qol.

## Installation

In Foundry, *Install Module* and paste the manifest URL:

    https://github.com/tposney/readied-actions/releases/download/latest-next-beta/module.json

It is published on the same beta line as midi-qol 14.20 (`latest-next-beta`): Foundry offers its later releases to
those who installed from this URL.

## Readying

- **Readying the next action:** click the hourglass on the token HUD, or use the "Ready the next action" keybinding. The next weapon, spell or feature you use is readied instead of used, from anywhere: the sheet, the hotbar, Token Action HUD.
- **From the sheet:** right-click an item and choose **Ready**.
- **From a list:** right-click the HUD hourglass for a short searchable list of equipped weapons, prepared spells and action features, favourites first.
- **The trigger dialog then asks:**
  - **The trigger:** a creature comes within, leaves, or moves within a distance of you; it comes to a place you choose on the map (after Ready, click the space; the distance is from that space, 0 for the space itself); it starts or ends its turn; it attacks, casts a spell or does anything; it is attacked (the readied action is then released at the attacker); or you release it yourself.
  - **The distance:** starts at the action's reach (melee reach, touch, a self-centred area's size, or normal range); you can change it.
  - **The creature:** hostile, any, an ally, or the creature you have targeted. For "is attacked" this is the creature attacked.
  - **Perceiving it:** a trigger is something you perceive. A creature you can't see or otherwise sense (invisible, out of sight) doesn't set it off.
  - **Confirm target:** "unless it is hostile" (the default, set in the settings), always, or never.

## Paying

| | When readied | When released |
|---|---|---|
| Spell | Everything the cast costs, through dnd5e's own usage dialog: slot and upcasting, material components, uses, charges | Nothing: cast at the readied level |
| Weapon or feature | Nothing | Normal use: ammunition, uses |

- **Holding a spell:** a readied spell is held with concentration. Losing concentration loses the spell.
- **Refunds:** the GM can refund a misclick from the chat card.

## When it triggers

- **Range triggers:** use a zone attached to the token (or at the chosen place), visible only to the GM. Core stops the moving creature at the zone's edge, and its movement waits while you decide. "Moves near you" asks after each step the creature takes inside the zone.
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

- **When it lapses:** the "Readied" effect shows on the token and ends at the start of the actor's next turn (dnd5e's *start of target's turn*; with midi-next, midi lapses it then).
- **Cancelling:** delete the effect, or use Cancel on the chat card.

## With midi-next

With midi-next (midi-qol 14.20 or later), the module readies and releases through midi's deferred uses, and midi watches the trigger:

- **Paying:** the Ready action is spent through midi's action ledger. The release spends the reaction; it is refused, and the action stays readied, while the reaction is already spent. midi holds a readied spell's concentration and lapses it.
- **Range triggers:** no zone. midi stops a mover in the first space within the distance (entering, or coming to the place) or the last space before it (leaving), and a "moves near you" mover before its first step, in or out of combat, with no GM needed. A mover on another level is ignored, as is one the readier can't perceive (midi's senses).
- **Pushes and teleports:** a creature pushed, pulled or teleported into, out of or within the distance is asked about once it has landed (the move isn't stopped: it isn't the creature's own).
- **The prompt:** midi asks the owner once, with this module's wording and target list. While midi's hub is running, the question is answered in the hub's inbox (Release at each creature in reach, or Hold), with a way to this module's dialog.

With earlier midi-qol 14.x, or without midi, everything works as described above.

## Requirements

- **Required:** Foundry v14 and dnd5e 6.
- **Recommended:** midi-qol, which runs the release as a workflow, spends the reaction and cleans up the held concentration; midi-qol 14.20.0 or later (midi-next) for the section above. With midi-next, the armed use is caught at midi's `use.preTargeting` point; with earlier midi through libWrapper, which midi requires; without midi, through dnd5e's `preUseActivity`.
- **Needed for range triggers without midi-next:** a GM must be connected, because only GMs can create regions with behaviours.

More on midi-next and its companion modules: the
[midi-qol wiki](https://github.com/tposney/midi-qol/wiki/midi-next-Companion-Modules).

## Development

- **`npm test`:** unit tests of the pure rules in `scripts/logic.mjs` (node).
- **`dev/readied-actions-tests/`:** the Quench suite, a separate development module.
  - **Setup:** symlink it into the world's `Data/modules`, enable it with Quench, and make "test scene" active. Foundry finds new module folders only when the server starts.
  - **Behaviour:** each test restores the world afterwards. Tests needing midi-qol are skipped without it.


## Releasing

As midi-qol: raise `version` in `package.json` (and `module.json`'s), add the changelog entry, then
`npm run release` (writes `package/module.json` and `package/readied-actions-v<version>.zip`), commit `package/`, and
`npm run tag`. The tag starts `.github/workflows/release.yml`: the GitHub release for the version and the
`latest-next-beta` manifest. A line that isn't a beta is also published to foundryvtt.com (the `foundry`
environment's `FOUNDRY_API_TOKEN`).

## Licence

MIT (LICENSE).
