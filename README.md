# Readied Actions

The Ready action for D&D 5e (2024) on Foundry v14 and dnd5e 6.

Choose what you will do and what sets it off. When the trigger happens, you are asked whether to
release it with your reaction.

## Readying

- **Opening the dialog:** use the hourglass on the token HUD, or `game.modules.get("readied-actions").api.openReadyDialog(actor)`.
- **Choosing the action:** pick any action-cost activity, or describe something else, such as moving away.
- **Choosing the trigger:**
  - a creature comes within, or leaves, a distance of you;
  - it starts or ends its turn;
  - it attacks, casts a spell, or does anything;
  - or you release it yourself.
- **Choosing the creature:** hostile, any, an ally, or the creature you have targeted.
- **Choosing the weapon:** the action you choose is what gets released. Each weapon, spell and feature is listed separately, as "Item: Activity" when an item has more than one.
- **The distance:**
  - for "comes within" and "leaves", it starts at the chosen action's reach: melee reach, touch, the size of a self-centred area, or a weapon or spell's normal range;
  - you can change it, and the dialog says where the default came from.

## Range

- **When you're asked:** before asking, the readied action is checked against the creature (midi-qol's range check, or edge-to-edge distance without it).
- **Turn and activity triggers:** don't ask when the creature is out of range.
- **Range triggers:** still ask, but say it is out of range, because you chose the distance.

## What happens

- **The readied effect:** the actor gets a "Readied" effect, which shows on the token. It ends at the start of the actor's next turn (dnd5e's *start of target's turn* expiry).
- **Cancelling:** delete the effect, or use Cancel on the chat card.
- **A readied spell:**
  - spends its slot when readied and is held with concentration;
  - losing concentration loses the spell;
  - releasing it casts it at the slot's level without spending another slot.
- **Range triggers:**
  - use a zone attached to the token, visible only to the GM;
  - core stops the moving creature at the zone's edge, and its movement waits while the readied creature's player decides.
- **The prompt:** goes to the readied creature's active player, or to the GM. It closes as "Hold" after the timeout in the settings.
- **Release:**
  - targets the creature that set it off;
  - with midi-qol, it runs as a midi workflow and spends the reaction.

## Requirements

- **Required:** Foundry v14 and dnd5e 6.
- **Recommended:** midi-qol, which spends the reaction and cleans up the held concentration.
- **Needed for range triggers:** a GM must be connected, because only GMs can create regions with behaviours.
