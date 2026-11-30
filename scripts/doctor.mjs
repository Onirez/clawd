import 'dotenv/config';

const compose = process.argv.includes('--compose');
const keys = ['DISCORD_TOKEN', 'DISCORD_CLIENT_ID', 'OPENROUTER_API_KEY',
  compose ? 'POSTGRES_PASSWORD' : 'DATABASE_URL'];
const issues = [];
for (const key of keys) if (!process.env[key]?.trim()) issues.push(key + ' à renseigner');
for (const key of ['GUILD_ID', 'DISCORD_CLIENT_ID']) {
  if (process.env[key] && !/^\d{17,20}$/.test(process.env[key])) issues.push(key + ' doit contenir un identifiant Discord');
}
if (compose && process.env.POSTGRES_PASSWORD && !/^[a-f0-9]{32,}$/i.test(process.env.POSTGRES_PASSWORD))
  issues.push('POSTGRES_PASSWORD doit contenir au moins 32 caractères hexadécimaux');
if (!compose) {
  for (const [key, protocols] of [['DATABASE_URL', ['postgres:', 'postgresql:']], ['EMBED_BASE_URL', ['https:', 'http:']]]) {
    if (!process.env[key]) continue;
    try {
      if (!protocols.includes(new URL(process.env[key]).protocol)) throw Error();
    } catch { issues.push(key + ' doit contenir une URL valide'); }
  }
}
if (!issues.length) {
  if (compose) Object.assign(process.env, {
    DATABASE_URL: 'postgresql://bot@postgres/bot', EMBED_BASE_URL: 'http://tei/v1', EMBED_API_KEY: 'local',
  });
  try { await import('../src/config.ts'); }
  catch (err) { issues.push(err.message); }
}
if (issues.length) {
  console.error(issues.join('\n'));
  process.exitCode = 1;
} else {
  console.log('Configuration locale valide pour ' + (compose ? 'Docker Compose.' : 'Node / Railway.'));
}
