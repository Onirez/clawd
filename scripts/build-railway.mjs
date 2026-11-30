import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

// Railway Functions installe les imports npm du fichier envoyé. Réutiliser
// les versions exactes du projet et lire les secrets dans le service Railway.
const root = fileURLToPath(new URL('../', import.meta.url));
const lock = JSON.parse(await readFile(new URL('../package-lock.json', import.meta.url), 'utf8'));
const packages = ['discord.js', 'pg'];
const persona = await readFile(new URL('../prompt-clawd.txt', import.meta.url), 'utf8');
await build({
  absWorkingDir: root,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'es2022',
  charset: 'utf8',
  minifyWhitespace: true,
  define: { EMBEDDED_CLAWD_PERSONA: JSON.stringify(persona) },
  outfile: 'dist/railway-function.ts',
  stdin: {
    resolveDir: root,
    contents: `
      const required = ['DISCORD_TOKEN', 'DISCORD_CLIENT_ID', 'OPENROUTER_API_KEY', 'DATABASE_URL'];
      const missing = required.filter(key => !process.env[key]?.trim());
      if (missing.length) {
        console.log('Bot hors ligne. Variables à renseigner dans Railway : ' + missing.join(', '));
      } else {
        await import('./src/index.ts');
      }
    `,
  },
  plugins: [{
    name: 'railway-function',
    setup(build) {
      for (const pkg of packages) {
        const version = lock.packages['node_modules/' + pkg].version;
        build.onResolve({ filter: new RegExp('^' + pkg.replaceAll('.', '\\.') + '$') },
          () => ({ path: pkg + '@' + version, external: true }));
      }
      build.onResolve({ filter: /^dotenv\/config$/ }, () => ({ path: 'env', namespace: 'railway' }));
      build.onLoad({ filter: /.*/, namespace: 'railway' }, () => ({ contents: '' }));
    },
  }],
});
