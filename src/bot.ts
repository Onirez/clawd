import { ChannelType, Client, GatewayIntentBits, Events, Partials } from 'discord.js';
import { config, logConfig } from './config.js';
import { pool } from './db/pool.js';
import { SCHEMA_SQL } from './db/schema.js';
import { onMessageCreate } from './events/messageCreate.js';
import { onInteractionCreate } from './events/interactionCreate.js';
import { startScheduler } from './workers/scheduler.js';
import { agentsCategoryId } from './discord/scope.js';

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.DirectMessages,
    GatewayIntentBits.MessageContent,   // ⚠️ intent privilégié
  ],
  allowedMentions: { parse: [], repliedUser: false },
  partials: [Partials.Channel, Partials.Message],
});

client.once(Events.ClientReady, async (c) => {
  console.log(`✅ Connecté en tant que ${c.user.tag} (${c.guilds.cache.size} serveur(s))`);
  if (config.contextGuilds.length) {
    const present = config.contextGuilds.filter(id => c.guilds.cache.has(id)).length;
    console.log(`Contexte Discord actif sur ${present}/${config.contextGuilds.length} serveur(s) configuré(s).`);
  }

  console.log('Règles Discord actives : mention hors AGENTS et confirmation des actions.');
  console.log('Réponses aux MP individuels activées.');
  const category = c.channels.cache.get(agentsCategoryId);
  console.log(category?.type === ChannelType.GuildCategory
    ? `Catégorie AGENTS visible (serveur de contexte : ${config.contextGuilds.includes(category.guildId) ? 'oui' : 'non'}).`
    : 'Catégorie AGENTS absente du cache Discord au démarrage.');
  if (config.enabledCrons) startScheduler();
  await c.application.fetch().catch(() => console.warn('Identité du propriétaire momentanément indisponible.'));
  try {
    const registered = await c.application.commands.fetch({ guildId: config.guildId, cache: false });
    console.log('Menu Discord enregistré :', registered.map(command => '/' + command.name).sort().join(', '));
  } catch {
    console.warn('Lecture du menu Discord momentanément indisponible.');
  }
});

client.on(Events.MessageCreate, (m) => void onMessageCreate(m));
client.on(Events.InteractionCreate, (i) => void onInteractionCreate(i));
client.on(Events.Error, (e) => console.error('❌ Client error:', e));
client.on(Events.ShardDisconnect, (e, id) => console.warn(`⚠️ Shard ${id} déconnecté:`, e.code));
client.on(Events.ShardReconnecting, (id) => console.log(`🔄 Shard ${id} reconnexion...`));

async function main() {
  logConfig();

  if (config.autoMigrate) {
    console.log('🗄️  Application du schéma...');
    await pool.query(SCHEMA_SQL);
    console.log('✅ Schéma à jour');
  }

  await client.login(config.discordToken);
}

main().catch((e) => {
  console.error('💥 Erreur fatale:', e);
  process.exit(1);
});

async function shutdown(signal: string) {
  console.log(`\n🛑 ${signal} reçu, arrêt propre...`);
  client.destroy();
  await pool.end().catch(() => {});
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
