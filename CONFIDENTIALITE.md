# Confidentialité de Clawd sur Discord

*Modèle à compléter avant publication. Remplacer les éléments entre crochets, choisir les prestataires effectivement utilisés et ajuster les durées si la configuration change.*

**Responsable du traitement** — [nom de la personne ou de l’organisme], [coordonnées]. Pour exercer un droit ou signaler un problème, écrire à [adresse de contact]. Cette notice s’applique au serveur [nom] à compter du [date].

## Quand l’assistant traite un message

Hors de la catégorie AGENTS, il faut écrire la mention du bot pour obtenir une réponse. Dans AGENTS, tu peux aussi répondre à un de ses messages. Quand Clawd te répond, tu peux continuer pendant trois minutes dans le même salon ou fil. Pour reconnaître la suite, Clawd garde temporairement en mémoire vive les identifiants du salon, du membre et du dernier tour. Si un autre membre intervient, le suivi de ton échange s’arrête. Si le serveur y configure un salon dédié, chaque message de ce salon peut déclencher l’assistant. Ton texte, ton nom d’affichage, les identifiants nécessaires au fonctionnement du bot et la date de réception peuvent entrer dans la mémoire du salon. Le bot peut en produire une synthèse thématique utilisée lors de futurs échanges dans ce salon. Hors AGENTS, tu peux gérer ta mémoire en écrivant la mention du bot suivie de `/optout`.

Si la lecture du contexte est activée sur ce serveur, une question peut inclure un extrait du salon ou du fil courant. L’extrait contient le nom d’affichage et le texte de dix messages au départ, récents ou proches du message indiqué. Si une réponse dépend d’un renseignement plus ancien, Clawd peut consulter et transmettre un extrait de 25 puis de 50 messages au maximum. Le bot vérifie les accès du membre et ses propres permissions. Il exclut les auteurs ayant activé `/optout` et transmet l’extrait à OpenRouter pour la réponse, sans le conserver dans la base du bot.

Les réponses aux mentions sont publiées dans le salon de la question. Clawd peut utiliser la documentation déjà présente dans sa base et les épingles précédemment importées dans leur salon d’origine.

Si tu écris à Clawd dans un MP individuel, il te répond dans cette conversation. Pour générer sa réponse, il transmet à OpenRouter ton message et jusqu’à dix messages précédents de ce MP. Si tu réponds à un ancien message du MP, il lit les messages proches de celui-ci. Il peut élargir cet extrait à 25 puis à 50 messages si nécessaire. Il ne copie pas ces textes dans Neon ni dans la mémoire des serveurs. Pour les MP, les compteurs de consommation dans Neon contiennent le modèle, l’heure et le nombre de jetons, sans identifiant de compte ou de conversation.

Ces traitements servent à répondre aux questions, retrouver les sources pertinentes et mémoriser les échanges utiles. Des compteurs de jetons par serveur et salon servent à suivre les coûts. La base juridique retenue par le responsable est [base juridique applicable et justification pour chaque finalité].

Tu peux aussi faire une pause en écrivant « @Clawd tais-toi », puis reprendre avec « @Clawd tu peux reparler ». En MP, « tais-toi » et « tu peux reparler » suffisent. Neon garde ton identifiant et celui de la conversation pendant la pause. Le propriétaire de l’application peut mettre tout un salon en pause. Les filtres écartent des coordonnées et secrets reconnaissables avant envoi au modèle.

Quand tu demandes à Clawd de créer ta fiche ou lui donnes directement un réglage, il peut garder dans Neon ton surnom choisi, le ton et la longueur de réponse souhaités. La fiche est associée à ton identifiant Discord et au serveur, ou à ton MP personnel. Le modèle reçoit les réglages de la personne à qui il répond. Le pseudo Discord courant sert de valeur par défaut. « Montre-moi ma fiche » affiche les réglages dans la conversation où tu écris. « Supprime ma fiche » les efface. Dans un serveur, la commande /optout les efface également.

L’extrait du salon peut inclure les messages visibles d’autres bots ou intégrations. Pour borner les échanges entre bots, la base garde l’identifiant du salon, celui du dernier message compté et le nombre de réponses utilisées. Le compteur ne contient pas le texte de l’échange.

## Qui reçoit les données

Discord assure la réception des commandes et l’affichage des réponses. OpenRouter transmet les questions, le contexte nécessaire aux réponses et les extraits à résumer au fournisseur qui exécute le modèle DeepSeek Flash. Le fournisseur de vectorisation reçoit les textes à rechercher ou à indexer. Le personnel qui gère l’infrastructure peut accéder aux données nécessaires à l’exploitation.

[Préciser la configuration réellement utilisée. Sur Railway, le bot tourne chez Railway, les données résident chez Neon et les textes à vectoriser passent par OpenRouter et le fournisseur choisi pour BGE-M3. Sur Oracle, PostgreSQL et la vectorisation tournent sur la VM Oracle. La génération passe par OpenRouter dans les deux configurations.]

[Préciser les régions effectivement choisies, les transferts hors de l’EEE, selon les fournisseurs autorisés sur le compte OpenRouter, les garanties applicables et le moyen d’en obtenir une copie. Indiquer les durées applicables chez les prestataires.] [Traitement des données chez OpenRouter et ses fournisseurs](https://openrouter.ai/docs/features/privacy-and-logging)

## Combien de temps

| Donnée dans la base du bot | Conservation avec les réglages livrés |
|---|---|
| Messages adressés au bot dans un salon | 60 jours avant éligibilité à la purge |
| Résumés thématiques et notes personnelles | 180 jours après création du résumé ou enregistrement de la note |
| Fiche de conversation | Jusqu’à son effacement ou à la purge après 180 jours sans modification |
| Compteurs de consommation | 90 jours |
| Documentation importée et identifiants de ses contributeurs | Jusqu’au remplacement de la source, à la suppression des données associées ou à la fermeture du service |
| Préférence d’opt-out | Jusqu’à sa désactivation ou à la fermeture du service |

La purge automatique passe toutes les 24 heures lorsque le bot et ses tâches planifiées sont actifs. Les sauvegardes suivent une durée distincte de [durée et modalités]. Les messages publiés dans Discord suivent les réglages de Discord et du serveur.

## Tes choix et tes droits

- **`/optout`** efface les messages et les notes qui te sont associés dans la base de ce serveur, ainsi que les résumés et documents auxquels tu as contribué. Le bot conserve ta préférence pour exclure tes futurs messages. Utilise la commande une seconde fois pour réactiver le traitement.
- Pour demander l’accès, la rectification, l’effacement, la limitation ou, selon la base juridique, l’opposition, la portabilité ou le retrait du consentement, contacter [coordonnées]. En France, une réclamation peut être adressée à la CNIL. [Exercer ses droits auprès de la CNIL](https://www.cnil.fr/fr/plaintes)
