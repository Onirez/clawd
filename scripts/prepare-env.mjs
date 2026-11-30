import { readFile, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';

const template = await readFile(new URL('../.env.example', import.meta.url), 'utf8');
try {
  await writeFile(new URL('../.env', import.meta.url),
    template.replace(/^POSTGRES_PASSWORD=$/m, 'POSTGRES_PASSWORD=' + randomBytes(32).toString('hex')),
    { flag: 'wx', mode: 0o600 });
  console.log('.env créé avec un mot de passe PostgreSQL propre à cette installation.');
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.log('Le fichier .env existe déjà.');
}
