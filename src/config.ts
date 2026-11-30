import 'dotenv/config';

function req(name: string): string {
  const v = process.env[name];
  if (!v || v.trim() === '') throw new Error(`❌ Variable d'environnement manquante : ${name}`);
  return v.trim();
}
function num(n: string, d: number, min = 1, max = 100_000) {
  const value = Number(process.env[n]?.trim() || d);
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new Error(`${n} doit être un entier entre ${min} et ${max}.`);
  return value;
}
function bool(n: string, d: boolean) {
  const value = process.env[n]?.trim().toLowerCase();
  if (!value) return d;
  if (!['true','false'].includes(value)) throw new Error(`${n} doit valoir true ou false.`);
  return value === 'true';
}
const list = (n: string) =>
  (process.env[n] ?? '').split(',').map((s) => s.trim()).filter(Boolean);

const openRouterKey = req('OPENROUTER_API_KEY');
const openRouterBaseUrl = (process.env.OPENROUTER_BASE_URL?.trim() || 'https://openrouter.ai/api/v1').replace(/\/+$/, '');
const embedBaseUrl = (process.env.EMBED_BASE_URL?.trim() || openRouterBaseUrl).replace(/\/+$/, '');
const flashModel = 'deepseek/deepseek-v4.1-flash';
const genModel = process.env.GEN_MODEL?.trim() || flashModel;

export const config = {
  // Discord
  discordToken:    req('DISCORD_TOKEN'),
  discordClientId: req('DISCORD_CLIENT_ID'),
  guildId:         process.env.GUILD_ID || undefined,
  privacyUrl:      process.env.PRIVACY_URL?.trim() || undefined,
  autoMigrate:        bool('AUTO_MIGRATE', true),

  // LLM
  openRouterKey,
  openRouterBaseUrl,
  genModel,
  genProvider:     genModel === flashModel ? 'baidu/fp8' : undefined,
  maxOutputTokens: num('MAX_OUTPUT_TOKENS', 500),

  // Embeddings
  embedBaseUrl,
  embedApiKey:  embedBaseUrl === openRouterBaseUrl ? openRouterKey : req('EMBED_API_KEY'),
  embedModel:   process.env.EMBED_MODEL?.trim() || 'baai/bge-m3',
  embedDim:     1024,

  // Base
  databaseUrl: req('DATABASE_URL'),

  // Comportement
  answerChannels:    list('ANSWER_CHANNELS'),
  contextGuilds:     list('CONTEXT_GUILDS'),
  channelBufferSize: num('CHANNEL_BUFFER_SIZE', 40),
  ragTopK:           num('RAG_TOP_K', 6),
  chunkChars:        num('CHUNK_CHARS', 2000),
  chunkOverlap:      num('CHUNK_OVERLAP', 300, 0),

  // Crons
  enabledCrons:          bool('ENABLE_CRONS', true),
  summarizeEveryHours:   num('SUMMARIZE_EVERY_HOURS', 6, 1, 596),
  retentionEveryHours:   num('RETENTION_EVERY_HOURS', 24, 1, 596),
  retentionDays:         num('RETENTION_DAYS', 60),
};

if (config.chunkOverlap >= config.chunkChars) throw new Error('CHUNK_OVERLAP doit être inférieur à CHUNK_CHARS.');
export const logConfig = () => {
  console.log('⚙️  Configuration :');
  console.log(`   modèle          : ${config.genModel}`);
  if (config.genProvider) console.log(`   fournisseur     : ${config.genProvider}`);
  console.log(`   embeddings      : ${config.embedModel} (${config.embedDim}d)`);
  console.log(`   salons "toujours" : ${config.answerChannels.length || 'aucun (mention uniquement)'}`);
  console.log(`   crons           : ${config.enabledCrons ? 'actifs' : 'désactivés'}`);
};
