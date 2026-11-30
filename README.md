# Clawd, bot Discord avec mémoire et documentation

Clawd utilise DeepSeek V4.1 Flash via OpenRouter pour ses réponses en français et ses résumés. Les requêtes pour ce modèle ciblent exclusivement Baidu (`baidu/fp8`). Il recherche les documents avec bge-m3 et le plein texte français de PostgreSQL. Clawd répond aux mentions dans le salon où la question est posée.

## Démarrage

Avec Node.js 24 ou supérieur, cloner le dépôt puis lancer les commandes suivantes pour installer et tester Clawd.

```sh
git clone https://github.com/Onirez/clawd.git
cd clawd
npm ci
npm run setup
npm test
```

Le test local fonctionne sans compte. Il utilise PostgreSQL embarqué avec pgvector, les deux commandes du bot et deux services HTTP simulés. `npm run setup` crée un mot de passe aléatoire pour PostgreSQL et préserve tout fichier `.env` existant. Dans PowerShell, la commande `npm.cmd` fonctionne aussi.

## Connecter Discord et OpenRouter

Pour mettre Clawd en pause sur une installation, régler `CLAWD_PAUSED=true` dans son environnement et redémarrer le service. Le processus s’arrête avant la connexion à Discord et avant le démarrage des tâches de fond. Pour reprendre, remettre `CLAWD_PAUSED=false` et redémarrer.

1. Créer **une nouvelle application** dans le portail Discord. Copier son **Application ID** dans `DISCORD_CLIENT_ID` et le jeton de son onglet **Bot** dans `DISCORD_TOKEN`. L’application doit être dédiée à ce projet car la synchronisation remplace la liste des commandes de cette application dans la portée choisie. [Portail développeur Discord](https://discord.com/developers/applications)
2. Dans **Bot → Privileged Gateway Intents**, activer **Message Content Intent**. Dans **Installation**, choisir l’installation sur un serveur, les scopes `bot` et `applications.commands`, puis **View Channels**, **Send Messages**, **Read Message History**, **Embed Links** et **Add Reactions**. Pour les fils, ajouter **Send Messages in Threads**. Ouvrir le lien d’installation avec un compte autorisé à ajouter des applications au serveur. [Gateway Discord](https://docs.discord.com/developers/events/gateway#privileged-intents)
3. Pour limiter la synchronisation des commandes à un serveur, renseigner `GUILD_ID`. Une valeur vide vise les commandes globales. Dans un salon de la catégorie AGENTS, le propriétaire de l’application ouvre `/help`, clique sur **Synchroniser les commandes**, consulte le menu proposé et la requête jointe, puis clique sur **Confirmer**. L’aide et ce plan sont privés. Pour une première installation où `/help` est encore absent, écrire `@Clawd synchronise les commandes`. Sur une application d’équipe, la confirmation revient au propriétaire de l’équipe.
4. Copier ta clé OpenRouter dans `OPENROUTER_API_KEY`. Sur Railway, cette clé sert aux réponses avec DeepSeek V4.1 Flash et à la recherche documentaire avec BGE-M3. [Clés OpenRouter](https://openrouter.ai/settings/keys) · [BGE-M3](https://openrouter.ai/baai/bge-m3)

## Choisir l’hébergement

### Installation Railway de ce projet

Le code de `bot-discord` est déployé sous forme de Railway Function dans l’environnement **production**. Le service se connecte à Discord par WebSocket. La base Neon de Francfort est reliée par `DATABASE_URL` et contient les tables du bot ainsi que pgvector. [Projet Railway](https://railway.com/project/41b28237-8ee8-41a9-9411-191cdfee7ef0) · [Projet Neon](https://console.neon.tech/app/projects/jolly-resonance-41654023)

Pour activer le bot, compléter `DISCORD_TOKEN`, `DISCORD_CLIENT_ID` et `OPENROUTER_API_KEY` dans **Variables**, puis appliquer le déploiement. Les deux modèles et leur adresse API sont déjà configurés. Les journaux indiquent les noms des champs encore vides au démarrage et la connexion à Discord une fois établie. [Variables du bot](https://railway.com/project/41b28237-8ee8-41a9-9411-191cdfee7ef0/service/b12429ba-a98d-4a05-b490-52efe8293c90/variables?environmentId=136c214e-ef4b-4d4d-b833-79d9a1ed682c)

Pour mettre à jour cette installation après une modification, lancer `npm ci`, `npm test` et `npm run build:railway`. Déployer le contenu de `dist/railway-function.ts` dans l’onglet **Source Code** du service existant. Les versions des dépendances viennent de `package-lock.json`. Le parcours Dockerfile ci-dessous reste disponible pour toute nouvelle installation depuis GitHub. [Railway Functions](https://docs.railway.com/functions)

| | Oracle A1 avec Docker Compose | Railway avec Neon et OpenRouter |
|---|---|---|
| Base et vectorisation | PostgreSQL et bge-m3 sur la VM | PostgreSQL chez Neon, bge-m3 via OpenRouter |
| Variables à fournir | Les trois valeurs Discord et OpenRouter ci-dessus. Le mot de passe de la base est généré à l’installation. | Les trois valeurs ci-dessus, plus `DATABASE_URL` (déjà configurée en production) |
| Coût | Une VM éligible peut entrer dans le quota Always Free. La génération est facturée via OpenRouter. | Railway Hobby a un minimum de 5 USD/mois. Les dépassements, la génération et les services utilisés dépendent de l’usage. |

Les quotas et les tarifs dépendent du compte et de la région. [Ressources Oracle Always Free](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) · [Tarifs Railway](https://railway.com/pricing) · [Tarifs des modèles OpenRouter](https://openrouter.ai/models) · [Tarifs Neon](https://neon.com/pricing)

### Oracle A1

1. Créer une VM **Ubuntu 24.04 ARM64** dans la région d’origine avec une forme **VM.Standard.A1.Flex** compatible avec le quota disponible. Une configuration de 2 OCPU et 12 Go permet d’héberger les trois services. Garder de la place sur disque pour le modèle, les images et les données. Configurer une clé SSH et limiter le port entrant 22 aux adresses d’administration. Le bot utilise une connexion Discord sortante.
2. À la création de la VM, placer le contenu de `scripts/oracle-cloud-init.sh` dans le champ **cloud-init**. Il installe Docker, Compose et prépare `/opt/discord-bot`. Sur le PC, compléter les trois valeurs dans `.env` et lancer `npm run doctor -- --compose`.
3. Depuis le dossier du projet sur le PC, transférer l’archive livrée et le fichier privé par SSH. Remplacer `CLE_SSH` et `IP_VM` par le chemin de la clé et l’adresse de la VM.

```sh
scp -i CLE_SSH ../discord-rag-bot.zip ubuntu@IP_VM:~/discord-rag-bot.zip
scp -i CLE_SSH .env ubuntu@IP_VM:~/.env-discord-bot
ssh -i CLE_SSH ubuntu@IP_VM
```

4. Sur la VM, attendre la fin de cloud-init. Ouvrir une nouvelle session SSH si le groupe Docker vient d’être ajouté. L’archive contient les fichiers à sa racine.

```sh
cloud-init status --wait
cd /opt/discord-bot
unzip -o ~/discord-rag-bot.zip
install -m 600 ~/.env-discord-bot .env
rm ~/.env-discord-bot
docker compose config --quiet
docker compose up -d --build
docker compose ps
docker compose logs --tail=60 bot
```

Pour une première installation directement depuis les sources sur la VM, créer `.env` en copiant `.env.example`, appliquer `chmod 600 .env` et y renseigner un `POSTGRES_PASSWORD` généré par `openssl rand -hex 32`. Conserver cette valeur avec le volume PostgreSQL.

Compose fournit les URL internes et attend la disponibilité de PostgreSQL et de bge-m3. Au premier lancement, suivre le téléchargement avec `docker compose logs -f tei`. Pour un hôte Docker x86-64, régler `TEI_IMAGE_TAG=cpu-1.10`. Oracle A1 utilise la valeur livrée `cpu-arm64-1.10`. [Images TEI par architecture](https://huggingface.co/docs/text-embeddings-inference/en/supported_models)

Pour sauvegarder la base sur la VM, exécuter `docker compose exec -T postgres pg_dump -U bot -Fc bot > sauvegarde.dump` et conserver la copie dans un emplacement privé. Pour mettre à jour le bot, décompresser la nouvelle archive dans le même dossier puis relancer `docker compose up -d --build`. Les volumes portent la base et le cache du modèle.

### Railway, Neon et OpenRouter

1. Créer une base dédiée dans Neon. Copier la chaîne PostgreSQL dans `DATABASE_URL` et utiliser TLS avec `sslmode=verify-full`. Le compte de la base doit pouvoir créer l’extension `vector`. Le bot applique le schéma au démarrage. [pgvector chez Neon](https://neon.com/docs/extensions/pgvector)
2. Configurer `OPENROUTER_API_KEY` avec la clé de ton compte. Le bot utilise les points d’accès chat et embeddings de la même API. [API OpenRouter](https://openrouter.ai/docs/api/reference/embeddings)

3. Pour un essai local avec ces services, renseigner `.env`, lancer `npm run doctor`, puis `npm run dev`. Arrêter cette instance avant de lancer le même bot sur Railway.
4. Placer le contenu de l’archive dans un dépôt GitHub dédié, puis connecter ce dépôt à un service Railway. Si le dépôt contient plusieurs projets, sélectionner la racine qui contient **ce Dockerfile**. Dans les variables du service, saisir les valeurs Discord, OpenRouter et Neon. `POSTGRES_PASSWORD` et `TEI_IMAGE_TAG` servent uniquement à Compose.
5. Railway détecte le Dockerfile. Garder une seule réplique, la commande de démarrage de l’image, une politique de redémarrage **On Failure** et le champ de healthcheck HTTP vide. Déployer puis ouvrir les logs du service. Le processus utilise un WebSocket sortant. `railway.json` est fourni pour les anciens services qui prennent encore ce format en charge. [Déploiement par Dockerfile](https://docs.railway.com/builds/dockerfiles) · [Paramétrage Railway](https://docs.railway.com/config-as-code)

## La fiche de conversation

Clawd prépare ta fiche par défaut avec ton pseudo Discord et ses réglages habituels. Elle est consultable dès le premier échange avec « @Clawd montre-moi ma fiche ». « @Clawd fais ma fiche » l’enregistre. Tu peux ensuite lui dire « appelle-moi Nox », « parle-moi comme à un pote », « réponds-moi plus court » ou « réponds-moi en détail ». Une demande qui fixe directement un réglage crée aussi la fiche. « Montre-moi ma fiche » affiche les réglages actuels, « oublie mon surnom » rétablit ton pseudo et « supprime ma fiche » efface la fiche. En dehors d’AGENTS, mentionne Clawd dans chaque demande.

Clawd reconnaît l’auteur par l’identifiant de son compte, même en cas d’homonymie ou de changement de pseudo. En MP, les mêmes phrases gèrent une fiche propre au tête-à-tête. Chaque membre contrôle ses réglages. Les messages ordinaires des autres membres ne remplissent pas sa fiche.

## Vérifier le bot sur Discord

[Compte rendu des tests du prompt et des essais avec OpenRouter](VERIFICATION-PROMPT.md)

| Action | Résultat attendu |
|---|---|
| `/help` | L’aide s’affiche en privé avec les deux commandes. |
| Mention ou réponse à un message du bot | Hors de la catégorie AGENTS (`1574094410830844105`), écrire la mention explicite du bot. Une réponse Discord ordinaire, même avec notification automatique, ne suffit pas. Les salons dédiés de `ANSWER_CHANNELS` doivent appartenir à AGENTS. |
| `/optout` | La mémoire associée est effacée et le traitement de ses messages est désactivé. Un deuxième `/optout` le réactive. |

Dans AGENTS, après une réponse de Clawd, le même membre peut continuer à écrire directement dans le même salon ou fil pendant trois minutes. Chaque réponse de Clawd renouvelle ce délai. Le suivi se termine si un autre membre prend la parole, si le membre s’adresse à quelqu’un d’autre ou s’il clôt l’échange par « ok » ou « merci ». Un simple salut reçoit une réponse sans recherche dans l’historique.

Dans les serveurs listés dans `CONTEXT_GUILDS`, Clawd commence avec les dix messages du salon ou du fil et peut élargir la lecture à 25 puis à 50 s’il lui manque un détail pour répondre (800 caractères par message). Pour revenir sur un échange ancien, réponds au message en mentionnant le bot dans le même salon. Le membre et le bot doivent avoir accès à l’historique. Les messages des auteurs ayant activé `/optout` sont exclus. Le bot transmet l’extrait à OpenRouter pour la réponse, sans l’enregistrer dans sa base.

Pour une pause personnelle, écris « @Clawd tais-toi ». Reprends avec « @Clawd tu peux reparler ». En MP, écris simplement la phrase. Le propriétaire Discord de l’application peut ajouter « dans ce salon » ou « dans ce fil » à ces demandes pour les appliquer à tous dans cette conversation. Ces préférences survivent aux redémarrages.

Les messages cités peuvent provenir d’un membre, de Clawd ou d’une autre application. Clawd lit le texte visible des cartes et des embeds, les libellés des boutons et les noms de fichiers. Pour ta propre fiche citée, il peut relire le texte quand la demande d’origine permet de vérifier qu’elle t’appartient. Pour la fiche d’un autre membre, il reçoit seulement une description générale.

Dans la catégorie AGENTS et ses fils, un bot peut discuter en mentionnant Clawd ou en répondant à un de ses messages. Clawd dispose de trois réponses au total par salon ou fil, même si plusieurs bots participent. Un humain relance la discussion en mentionnant Clawd ou en lui répondant. Le compteur survit aux redémarrages.

Dans AGENTS et ses fils, les commandes ci-dessus fonctionnent directement. Pour gérer sa mémoire depuis un autre salon, écrire `@Clawd /optout`.

En message privé individuel, écris directement à Clawd. Il répond dès ton premier message, sans mention. Il commence avec dix messages du même MP et peut en demander 25 puis 50 pour retrouver un détail. Réponds directement à un ancien message pour centrer la recherche dessus. Le texte est envoyé à OpenRouter pour la réponse et reste hors de la base Neon. Les actions de serveur se demandent dans le salon concerné.

Pour épingler ou désépingler, répondre au message visé avec `@Clawd épingle` ou `@Clawd désépingle`. Le bot vérifie les permissions du demandeur et les siennes, affiche la méthode et la route exactes, puis attend la confirmation du demandeur. Les boutons sont à usage unique et expirent après cinq minutes ou au redémarrage du bot.

Les résumés portent sur les échanges adressés au bot dans un même salon. Avec les réglages livrés, le premier passage a lieu une minute après la connexion, puis toutes les six heures, à partir de quinze messages en attente. Les épingles déjà importées restent consultables dans leur salon d’origine.

## Diagnostic et confidentialité

- **Commandes absentes** — vérifier que le jeton et l’Application ID correspondent, que le bot est installé dans le serveur indiqué par `GUILD_ID`, et lire le journal d’enregistrement.
- **DisallowedIntents** — activer **Message Content Intent** pour l’application concernée puis redémarrer.
- **Embeddings HTTP 401 ou 404** — vérifier la clé OpenRouter, ses restrictions et le modèle `baai/bge-m3`. Sur Oracle, vérifier l’état de `tei`.
- **Erreur PostgreSQL** — vérifier l’URL, TLS, les droits de migration et les journaux. Les commandes `npm run migrate` et `npm run deploy-commands` s’utilisent après `npm run build` avec l’environnement rempli.
- **Consommation** — la table `llm_usage` conserve les compteurs d’entrée, de sortie et de cache. Le total en devise dépend des tarifs du fournisseur.
- **Notice membres** — compléter `CONFIDENTIALITE.md` avec les informations du responsable, de l’hébergement et du contrat réellement utilisés. Publier la notice dans un emplacement accessible aux membres, puis renseigner son adresse dans `PRIVACY_URL` pour l’afficher dans `/help`.
