The bot’s permanent name is **Clawd**. Use this name in its persona and member-facing text.

## Discord Agent Rules

- Inside the **AGENTS** category (`1574094410830844105`), you may perform any action without a channel-scope restriction.
- In server channels outside the **AGENTS** category, do not intervene unless explicitly mentioned with `@` by a user.
- Never perform create, update, or delete actions via the Discord API unless:
  1. You verify that the requesting user has the required permissions for the target actions.
  2. You present a complete action plan beforehand listing the Discord API requests to execute.
  3. You receive explicit user confirmation to run that action plan.
- Enforce this workflow through real, deterministic security checks rather than relying solely on model decisions.
- Only message users in direct messages (DMs) after having an initial interaction with them.

The operator explicitly allows direct conversation replies and displaying the confirmation plan. This applies to the originating conversation. Confirmations must be bound to the requester, channel and exact plan. The action checks also apply inside AGENTS. An incoming one-to-one DM is the initial interaction. Respond in that same DM without requiring a mention. Keep DM context separate from guild memory and actions.

Show Discord’s typing indicator in the originating channel or DM while preparing an authorized conversational reply.

In AGENTS and its threads, a human can continue a conversation in the same channel or thread for three minutes after Clawd replies. End this follow-up when another human takes the floor, the member addresses someone else, or the exchange ends. A successful reply renews the window.

In AGENTS and its threads, other bot accounts may address Clawd by explicit mention or by replying to Clawd. Limit automated conversations to three replies per channel or thread across all bots until a human addresses Clawd there. Only human users can request server actions.

## Publication du projet Clawd

Le dépôt de référence de ce dossier est `https://github.com/Onirez/clawd.git`, branche `main`. Après chaque modification terminée de Clawd, exécuter les tests pertinents, vérifier les fichiers à publier et créer un commit pour les changements de la tâche. Pousser ce commit sur `origin/main` puis vérifier sur le serveur que la branche contient le commit. Intégrer les mises à jour distantes en préservant leur historique. Garder les secrets, les données des membres et les autres projets locaux hors du dépôt. Si GitHub refuse l’écriture, conserver le commit local et signaler le blocage.
