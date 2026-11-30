import { commandRegistration } from '../deploy-commands.js';
import { BOT_NAME } from '../discord/identity.js';

const { method, route, body } = commandRegistration();
console.log(method, route, JSON.stringify(body, null, 2));
console.log(`Dans AGENTS, ouvre /help puis « Synchroniser les commandes » et confirme le plan. Pour une première installation, écris « @${BOT_NAME} synchronise les commandes ».`);
