import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite-pgvector';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

test('L’indicateur se renouvelle pendant une réponse longue et cesse après la dernière réponse du salon', async t => {
  const { startTyping } = await import('../dist/discord/typing.js');
  t.mock.timers.enable({ apis: ['setInterval'] });
  let pulses = 0;
  const channel = { id: 'test-typing', sendTyping: async () => {
    if (++pulses === 1) throw Error('indicateur indisponible');
  } };
  const stopFirst = startTyping(channel);
  const stopSecond = startTyping(channel);
  assert.equal(pulses, 1);
  await Promise.resolve();
  t.mock.timers.tick(8000);
  assert.equal(pulses, 2);
  await Promise.resolve();
  stopFirst();
  assert.equal(pulses, 3);
  await Promise.resolve();
  t.mock.timers.tick(8000);
  assert.equal(pulses, 4);
  stopSecond();
  await Promise.resolve();
  t.mock.timers.tick(16000);
  assert.equal(pulses, 4);
});

test('Le suivi expire trois minutes après la dernière publication et se ferme quand la discussion change', async t => {
  const { beginHumanTurn } = await import('../dist/discord/followUp.js');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let id = 4000;
  const next = (direct, extra = {}) => beginHumanTurn({
    id: String(++id), channelId: 'suivi', author: { id: 'Lou' }, type: 0, content: 'Et ensuite ?', ...extra,
  }, direct);
  for (const extra of [
    { author: { id: 'Alex' } }, { content: '<@123> tu en penses quoi ?' }, { content: 'merci !' },
    { type: 19, reference: { messageId: '200' } }, { content: '' },
  ]) {
    const first = next(true);
    first.published(String(++id));
    assert.equal(next(false, extra), undefined);
    assert.equal(next(false), undefined);
  }
  const pending = next(true);
  assert.equal(next(false, { author: { id: 'Alex' } }), undefined);
  pending.published(String(++id));
  assert.equal(next(false), undefined);

  next(true).published(String(++id));
  t.mock.timers.tick(120_000);
  assert.equal(next(false, { channelId: 'autre-fil' }), undefined);
  const second = next(false);
  second.published(String(++id));
  t.mock.timers.tick(120_000);
  const third = next(false);
  assert.equal(third.priorReply, String(id - 1));
  third.published(String(++id));
  t.mock.timers.tick(180_001);
  assert.equal(next(false), undefined);
});

test('Intégration locale du bot', async t => {
  const db = await PGlite.create({ extensions: { vector } });
  const socket = new PGLiteSocketServer({ db, host: '127.0.0.1', port: 0, maxConnections: 10 });
  await socket.start();
  t.after(async () => { await socket.stop(); await db.close(); });

  const calls = [];
  const persona = readFileSync(new URL('../prompt-clawd.txt', import.meta.url), 'utf8').trim();
  function checkClawdVoice() {
    const system = calls.at(-1).body.messages.find(m => m.role === 'system').content;
    assert.match(persona, /^Tu es Clawd,/);
    assert.ok(persona.includes('un pote arrogant, borné et sans gêne'));
    assert.ok(system.startsWith(persona));
  }
  const scriptedReplies = [];
  let delayNextChat;
  let invalidEmbedding = false;
  const api = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString());
    calls.push({ path: req.url, body });
    res.setHeader('Content-Type','application/json');
    if (req.headers.authorization !== 'Bearer openrouter-test') { res.writeHead(401); return res.end(); }
    if (req.url === '/embeddings') {
      const embedding = Array(invalidEmbedding ? 3 : 1024).fill(0);
      embedding[0] = 1;
      return res.end(JSON.stringify({ data: body.input.map((_, index) => ({ embedding, index })).reverse() }));
    }
    if (req.url !== '/chat/completions') { res.writeHead(404); return res.end(); }
    if (delayNextChat && !body.response_format) {
      const delay = delayNextChat;
      delayNextChat = undefined;
      await delay();
    }
    const content = body.response_format ? '{"resume":"Le salon a retenu le mardi pour la permanence."}' : (scriptedReplies.shift() ?? 'Mardi [guide].');
    res.end(JSON.stringify({ choices: [{ message: { content } }], usage: { prompt_tokens: 10, completion_tokens: 4 } }));
  });
  api.listen(0, '127.0.0.1');
  await once(api, 'listening');
  t.after(() => new Promise(resolve => api.close(resolve)));
  const url = 'http://127.0.0.1:' + api.address().port;
  const contextGuild = '1095123126746099834';
  const category = '1574094410830844105';
  Object.assign(process.env, {
    DOTENV_CONFIG_PATH: '.env.inexistant-tests', DISCORD_TOKEN: 'test', DISCORD_CLIENT_ID: '111111111111111111',
    OPENROUTER_API_KEY: 'openrouter-test', OPENROUTER_BASE_URL: url, EMBED_BASE_URL: '', EMBED_API_KEY: '',
    GEN_MODEL: '', EMBED_MODEL: '', DATABASE_URL: 'postgresql://postgres@' + socket.getServerConn() + '/postgres',
    CHUNK_CHARS: '100', CHUNK_OVERLAP: '12', RETENTION_DAYS: '60', ANSWER_CHANNELS: '', PRIVACY_URL: '',
    CONTEXT_GUILDS: contextGuild,
  });

  const { pool } = await import('../dist/db/pool.js');
  const { SCHEMA_SQL } = await import('../dist/db/schema.js');
  const { commandMap } = await import('../dist/commands/index.js');
  const { onInteractionCreate } = await import('../dist/events/interactionCreate.js');
  const { onMessageCreate } = await import('../dist/events/messageCreate.js');
  const { answerQuestion } = await import('../dist/services/answer.js');
  const memory = await import('../dist/core/memory.js');
  const { chunkText, ingest } = await import('../dist/rag/ingest.js');
  const { retrieveKnowledge, retrieveSummaries } = await import('../dist/rag/retrieve.js');
  const { runSummarize } = await import('../dist/workers/summarize.js');
  const { runRetention } = await import('../dist/workers/retention.js');
  // Libérer les clients PG avant d'arrêter le serveur dans le finally.
  const guild = 'g1', channel = 'salon1', member = 'm1';
  const vectorValue = JSON.stringify([1, ...Array(1023).fill(0)]);
  const doc = 'La permanence a lieu le mardi dans le salon public. Le guide décrit les horaires en détail.';
  async function command(name, overrides = {}) {
    const responses = [];
    const i = {
      isChatInputCommand: () => true, isButton: () => false, inGuild: () => true, guildId: guild, channelId: channel,
      applicationId: '111111111111111111',
      client: { application: { fetch: async () => ({ owner: { id: 'propriétaire' } }) } },
      commandName: name, user: { id: member, displayName: 'Membre' }, memberPermissions: { has: () => true },
      channel: { parentId: category, isThread: () => false },
      deferReply: async () => { i.deferred = true; },
      reply: async payload => { i.replied = true; responses.push(payload); },
      editReply: async payload => { i.replied = true; responses.push(payload); },
      ...overrides,
    };
    await onInteractionCreate(i);
    return responses.at(-1);
  }

  try {
    await pool.query(SCHEMA_SQL);
    await pool.query(SCHEMA_SQL);
    await t.test('Le registre et l’aide contiennent exactement les deux commandes actives', async () => {
      const active = ['help', 'optout'];
      assert.deepEqual([...commandMap.values()].map(c => c.data.toJSON().name).sort(),
        active);
      const help = (await command('help')).embeds[0].toJSON();
      assert.equal(help.title, 'Clawd');
      assert.deepEqual(help.fields.map(field => field.name).sort(), active.map(name => '/' + name));
      for (const name of ['ask', 'reset', 'recall', 'ingest', 'forget-me']) {
        assert.equal(await command(name), undefined);
      }
    });

    await t.test('Découpage complet même avec une coupure de phrase anticipée', () => {
      const content = Array.from({ length: 70 }, (_, i) => 'mot' + i + '.').join(' ');
      const parts = chunkText(content);
      for (const word of content.split(' ')) assert.ok(parts.some(p => p.includes(word)), word);
      assert.ok(parts.every(p => p.length <= 100));
      assert.deepEqual(chunkText('  '), []);
    });

    await t.test('Les réponses utilisent la documentation existante et une seule vectorisation par question', async () => {
      await ingest(guild, 'guide', [{ authorId: 'staff', text: doc }], 'staff', null);
      calls.length = 0;
      assert.match(await answerQuestion({guildId: guild, channelId: channel, userId: member, displayName: 'Membre',
        question: 'Quand ?', canReadHistory: true}), /\[guide\]/);
      assert.deepEqual(calls.map(c => c.path), ['/embeddings','/chat/completions']);
      assert.deepEqual(calls.map(c => c.body.model), ['baai/bge-m3','deepseek/deepseek-v4.1-flash']);
      assert.equal(calls[0].body.provider, undefined);
      assert.deepEqual(calls[1].body.provider, { only: ['baidu/fp8'] });
      assert.deepEqual(calls[1].body.reasoning, { enabled: false });
      assert.match(calls[1].body.messages.find(m => m.role === 'system').content, /^Tu es Clawd,/);
      checkClawdVoice();
      const prompt = JSON.parse(calls[1].body.messages.at(-1).content);
      assert.equal(prompt.documentation[0].source, 'guide');
      assert.equal(prompt.documentation[0].chunk, doc);
      assert.equal((await retrieveKnowledge('autre', channel, 'permanence', vectorValue)).length, 0);
    });

    await t.test('Une réingestion invalide préserve la version publiée', async () => {
      invalidEmbedding = true;
      try {
        await assert.rejects(ingest(guild, 'guide', [{ authorId: 'staff', text: doc.repeat(3) }], 'staff', null), /Vecteur/);
      } finally { invalidEmbedding = false; }
      const { rows } = await pool.query("SELECT chunk FROM knowledge WHERE source='guide'");
      assert.deepEqual(rows, [{ chunk: doc }]);
    });

    await t.test('Épingles isolées dans le salon source et effaçables par leur auteur', async () => {
      await ingest(guild, 'prive', [{ authorId: 'auteur-epingle', text: doc }], 'staff', channel);
      assert.ok((await retrieveKnowledge(guild, channel, 'permanence', vectorValue)).some(r => r.source === 'prive'));
      assert.ok(!(await retrieveKnowledge(guild, 'ailleurs', 'permanence', vectorValue)).some(r => r.source === 'prive'));
      assert.ok(!(await retrieveKnowledge(guild, null, 'permanence', vectorValue)).some(r => r.source === 'prive'));
      const beforeErasure = await memory.memoryRevision(guild);
      await command('optout', { user: { id: 'auteur-epingle' } });
      await assert.rejects(ingest(guild, 'prive', [{ authorId: 'auteur-epingle', text: doc }], 'staff', channel, beforeErasure), /effacement/);
      assert.equal((await pool.query("SELECT 1 FROM knowledge WHERE source='prive'")).rowCount, 0);
    });

    await t.test('Les mentions déclenchent le bot et les conversations ordinaires restent hors mémoire', async () => {
      const sent = [];
      const events = [];
      let mention = false;
      const message = {
        id: 'discord-un', guildId: guild, channelId: channel, inGuild: () => true, content: '<@42> Quand ?',
        author: { id: 'orateur', displayName: 'Orateur' }, client: { user: { id: '42' } },
        mentions: { users: { has: () => mention } }, channel: { id: channel, sendTyping: async () => { events.push('typing'); } },
        reply: async payload => { events.push('reply'); sent.push(payload); },
      };
      await onMessageCreate(message);
      assert.deepEqual(events, []);
      assert.equal((await pool.query('SELECT 1 FROM messages')).rowCount, 0);
      mention = true;
      await onMessageCreate(message);
      assert.match(sent[0].content, /guide/);
      assert.deepEqual(events, ['typing', 'reply']);
      await onMessageCreate(message);
      assert.deepEqual(events, ['typing', 'reply']);
      checkClawdVoice();
      assert.equal((await pool.query('SELECT 1 FROM messages')).rowCount, 1);
      await memory.deleteUserData(guild, 'orateur');
    });

    await t.test('Contexte Discord à la demande, borné au salon et filtré avant envoi', async () => {
      const room = '111111111111111111';
      const first = 222222222222222200n;
      const snowflake = offset => String(first + BigInt(offset));
      const id = snowflake(90);
      const anchor = snowflake(3);
      const reads = [];
      const messages = Array.from({ length: 11 }, (_, n) => ({
        id: snowflake(n), guildId: contextGuild, channelId: room, type: 0,
        author: { id: n === 2 ? 'exclu' : 'contributeur', displayName: 'Luc' }, flags: { has: () => false },
        content: n === 3 ? 'Nous avons choisi vendredi.' : 'Réplique ' + n,
      })).reverse();
      const source = { id: room, guildId: contextGuild, parentId: category, isThread: () => false, messages: { fetch: async request => {
        reads.push(request);
        return new Map(messages.map(m => [m.id, m]));
      } }, sendTyping: async () => {} };
      const answer = (history = {}, canReadHistory = true) => answerQuestion({
        guildId: contextGuild, channelId: room, userId: member, displayName: 'Membre', question: 'Quel jour ?',
        canReadHistory, history: { channel: source, before: id, botCanRead: true, ...history },
      });
      const excerpts = () => JSON.parse(calls.at(-1).body.messages.at(-1).content).messages_du_salon;
      await memory.toggleOptOut(contextGuild, 'exclu');

      await answer();
      assert.deepEqual(reads, [{ before: id, limit: 10, cache: false }]);
      assert.equal(excerpts().length, 10);
      assert.equal(excerpts()[0].content, 'Réplique 0');
      assert.ok(!JSON.stringify(excerpts()).includes('Réplique 2'));
      await answer({ anchor });
      assert.deepEqual(reads.at(-1), { around: anchor, limit: 10, cache: false });
      assert.deepEqual(excerpts().filter(m => m.cible), [{ author_name: 'Luc', content: 'Nous avons choisi vendredi.', cible: true }]);
      assert.equal((await pool.query('SELECT 1 FROM messages WHERE guild_id=$1', [contextGuild])).rowCount, 0);

      const attempts = calls.length;
      for (const other of [{id: 'ailleurs'}, {guildId: 'ailleurs'}]) {
        assert.match(await answer({ anchor, channel: { ...source, ...other } }), /inaccessible/);
      }
      assert.match(await answer({anchor, botCanRead: false}), /consulter l’historique/);
      assert.match(await answer({anchor}, false), /consulter l’historique/);
      assert.equal(reads.length, 2);
      for (const target of [snowflake(2), snowflake(42)]) {
        assert.match(await answer({ anchor: target }), /autre message/);
      }
      assert.equal(calls.length, attempts);
      await answer({ botCanRead: false });
      assert.deepEqual(excerpts(), []);
      assert.equal(reads.length, 5);
      messages.find(m => m.id === anchor).mentions = {repliedUser: {id:'exclu'}};
      assert.match(await answer({anchor}), /autre message/);
      delete messages.find(m => m.id === anchor).mentions;

      const sent = [];
      let mentioned = false;
      const allowed = { permissionsIn: () => ({ has: () => true }) };
      const reply = {
        id, type: 19, guildId: contextGuild, channelId: room, channel: source, inGuild: () => true,
        guild: { members: { me: allowed } }, member: allowed, author: { id: 'lecteur', displayName: 'Lecteur' },
        client: { user: { id: '42' } }, reference: { channelId: room, messageId: anchor },
        mentions: { users: { has: () => mentioned }, repliedUser: { id: 'contributeur', bot: false } },
        content: '<@42> Quel jour ?', reply: async payload => sent.push(payload),
      };
      await onMessageCreate(reply);
      assert.equal(reads.length, 6);
      mentioned = true;
      await onMessageCreate(reply);
      assert.match(sent.at(-1).content, /guide/);
      assert.equal(reads.length, 7);
      assert.equal(reads.at(-1).around, anchor);
      assert.ok(excerpts().some(m => m.cible));
      const { rows } = await pool.query('SELECT message_id FROM messages WHERE guild_id=$1', [contextGuild]);
      assert.deepEqual(rows, [{ message_id: id }]);
      await memory.deleteUserData(contextGuild, 'lecteur');
    });

    await t.test('Catégorie exacte, fil, mention explicite, commandes et DM', async () => {
      const { inAgents } = await import('../dist/discord/scope.js');
      const outer = { id: 'ailleurs', name: 'AGENTS', parentId: 'autre', isThread: () => false };
      assert.equal(inAgents(outer), false);
      assert.equal(inAgents({ ...outer, parentId: category }), true);
      assert.equal(inAgents({ ...outer, isThread: () => true, parent: { parentId: category } }), true);
      assert.equal(inAgents({ ...outer, isThread: () => true, parentId: category, parent: null }), false);
      const out = { channel: outer };
      assert.equal(await command('help', out), undefined);
      assert.equal(await command('help', { inGuild: () => false }), undefined);
      const before = calls.length;
      const implicit = {
        inGuild: () => true, guildId: guild, channelId: channel, channel: outer, type: 19,
        reference: { channelId: channel, messageId: 'source' }, author: { id: 'direct' }, client: { user: { id: '42' } },
        mentions: { users: { has: () => true }, repliedUser: { id: '42' } }, content: 'Clawd ?',
        reply: async () => assert.fail('Réponse hors périmètre'),
      };
      await onMessageCreate(implicit);
      await onMessageCreate({ ...implicit, author: { id: 'bot', bot: true }, content: '<@42> bonjour' });
      await onMessageCreate({ ...implicit, inGuild: () => false, content: '<@42> bonjour' });
      assert.equal(calls.length, before);
    });

    await t.test('MP individuels : premier contact sans mention, suivi privé et réponse dans le MP d’origine', async () => {
      const { ChannelType, MessageType } = await import('discord.js');
      const room = '123456789012345678', sender = 'membre-prive', bot = '42';
      const sent = [], reads = [], events = [];
      const chat = { id: room, type: ChannelType.DM, sendTyping: async () => { events.push('typing'); }, messages: { fetch: async options => {
        events.push('history');
        reads.push(options);
        return new Map(history.map(m => [m.id, m]));
      } } };
      const line = (id, author, content, extra = {}) => ({ id, channelId: room, author: { id: author }, content,
        type: MessageType.Default, guildId: null, ...extra });
      let history = [];
      const incoming = (id, content, extra = {}) => ({ id, channelId: room, channel: chat, type: MessageType.Default,
        guildId: null, inGuild: () => false, author: { id: sender, displayName: 'Alex', bot: false },
        content, client: { user: { id: bot } }, reply: async payload => sent.push({ id, payload }), ...extra });
      const before = calls.length;
      await onMessageCreate(incoming('100', 'Salut Clawd !'));
      assert.deepEqual(events, ['typing', 'history']);
      assert.equal(sent.length, 1);
      assert.match(sent[0].payload.content, /Mardi/);
      assert.deepEqual(sent[0].payload.allowedMentions, { parse: [], repliedUser: false });
      assert.deepEqual(reads, [{ before: '100', limit: 10, cache: false }]);
      assert.equal(calls.length, before + 1);
      assert.equal(calls.at(-1).path, '/chat/completions');
      checkClawdVoice();
      assert.match(calls.at(-1).body.messages[0].content, /tête-à-tête en MP/);
      assert.deepEqual(JSON.parse(calls.at(-1).body.messages.at(-1).content), { interlocuteur: 'Alex', question: 'Salut Clawd !' });

      history = [line('101', bot, 'On part sur mardi.'), line('100', sender, 'Salut Clawd !'),
        line('90', sender, 'secret du serveur', { guildId: guild }), line('91', sender, 'autre MP', {channelId: 'ailleurs'}),
        line('92', 'tiers', 'pas lui'), line('119', sender, 'message ultérieur')];
      await onMessageCreate(incoming('102', 'Tu avais dit quel jour ?'));
      const messages = calls.at(-1).body.messages;
      assert.deepEqual(messages.slice(1, -1), [{ role: 'user', content: 'Salut Clawd !' }, {role: 'assistant', content: 'On part sur mardi.'}]);
      assert.equal(JSON.parse(messages.at(-1).content).question, 'Tu avais dit quel jour ?');
      assert.equal((await pool.query('SELECT 1 FROM messages WHERE channel_id=$1 OR author_id=$2', [room, sender])).rowCount, 0);
      assert.equal((await pool.query('SELECT 1 FROM llm_usage WHERE channel_id=$1 OR user_id=$2', [room, sender])).rowCount, 0);
      const attempts = calls.length;
      for (const overrides of [{ author: { id: bot, bot: true } }, { webhookId: 'webhook' }, { system: true },
        {channel: { ...chat, type: ChannelType.GroupDM }}]) {
        await onMessageCreate(incoming('103', 'yo', overrides));
      }
      assert.equal(calls.length, attempts);
      assert.equal(sent.length, 2);
      assert.deepEqual(events, ['typing', 'history', 'typing', 'history']);
      await onMessageCreate(incoming('104', ''));
      assert.match(sent.at(-1).payload.content, /décrire/);
      assert.equal(calls.length, attempts);

      const unavailable = { ...chat, messages: { fetch: async () => { throw Error('lecture indisponible'); } } };
      await Promise.all([onMessageCreate(incoming('105', 'Toujours là ?', { channel: unavailable })),
        onMessageCreate(incoming('106', 'Et maintenant ?', { channel: unavailable }))]);
      assert.deepEqual(sent.slice(-2).map(m => m.id), ['105','106']);
      assert.equal(calls.at(-1).body.messages.length, 2);
    });

    await t.test('Actions Discord : droits, plan exact, identité, expiration et confirmation unique', async () => {
      const { Routes, PermissionFlagsBits } = await import('discord.js');
      const room = '333333333333333333', target = '444444444444444444';
      const route = Routes.channelMessagesPin(room, target);
      const sent = [], apiWrites = [], statuses = [];
      let owns = true;
      const perms = { has: mask => (mask & PermissionFlagsBits.PinMessages) !== 0n };
      const account = { permissionsIn: () => perms };
      const actor = { id: 'demandeur' };
      const client = { user: { id: '42' }, application: { fetch: async () => ({ owner: { id: owns ? actor.id : 'autre' } }) },
        rest: { put: async (...args) => apiWrites.push(['PUT', ...args]), delete: async (...args) => apiWrites.push(['DELETE', ...args]) } };
      const inner = { id: room, parentId: category, isThread: () => false, sendTyping: async () => {} };
      const msg = { type: 19, guildId: guild, inGuild: () => true, channelId: room, channel: inner, author: actor,
        content: 'épingle', client, mentions: { users: { has: () => false } }, member: account,
        guild: { members: { me: account } }, reference: { channelId: room, messageId: target },
        reply: async value => { sent.push(value); return { id: 'plan-' + sent.length }; } };
      const propose = async (extra = {}) => {
        await onMessageCreate({ ...msg, ...extra });
        return sent.at(-1);
      };
      const click = async (payload, extra = {}, cancel = false) => {
        const customId = payload.components[0].toJSON().components[cancel ? 1 : 0].custom_id;
        await onInteractionCreate({ customId, isButton: () => true, inGuild: () => true, user: actor, client,
          guildId: guild, channelId: room, channel: inner, message: { id: 'plan-' + (sent.indexOf(payload) + 1) },
          memberPermissions: perms, appPermissions: perms, deferUpdate: async () => {},
          editReply: async p => statuses.push(p.content), update: async p => statuses.push(p.content), ...extra });
      };
      assert.match(await propose({ member: { permissionsIn: () => ({ has: () => false }) } }), /devez/);
      assert.match(await propose({ guild: { members: { me: null } } }), /devez/);
      assert.match(await propose({ reference: { channelId: 'autre', messageId: target } }), /Réponds au message/);
      const good = await propose();
      assert.ok(good.content.includes('PUT ' + route));
      await click(good, { user: { id: 'tiers' } });
      await click(good, { channelId: 'ailleurs' });
      await click(good, { message: { id: 'copie' } });
      await click(good, { channel: { ...inner, parentId: 'déplacé' } });
      assert.deepEqual(apiWrites, []);
      await Promise.all([click(good), click(good)]);
      assert.deepEqual(apiWrites, [['PUT', route]]);
      for (const key of ['memberPermissions', 'appPermissions']) {
        const forbidden = await propose();
        await click(forbidden, { [key]: { has: () => false } });
        await click(forbidden);
        assert.match(statuses.at(-1), /refusé/);
      }
      const canceled = await propose();
      await click(canceled, {}, true);
      await click(canceled);
      assert.match(statuses.at(-1), /annulé/);
      const expired = await propose();
      const now = Date.now;
      try {
        Date.now = () => now() + 310000;
        await click(expired);
      } finally { Date.now = now; }
      assert.equal(apiWrites.length, 1);
      const undo = await propose({ content: 'désépingle' });
      assert.ok(undo.content.includes('DELETE ' + route));
      await click(undo);
      assert.deepEqual(apiWrites[1], ['DELETE', route]);

      const registration = {content: 'synchronise les commandes'};
      owns = false;
      assert.match(await propose(registration), /propriétaire/);
      owns = true;
      const denied = await propose(registration);
      owns = false;
      await click(denied);
      assert.equal(apiWrites.length, 2);
      owns = true;
      const commands = await propose(registration);
      const exactBody = JSON.parse(commands.files[0].attachment.toString());
      assert.deepEqual(exactBody.map(item => item.name).sort(), ['help', 'optout']);
      await click(commands);
      assert.deepEqual(JSON.parse(JSON.stringify(apiWrites[2])), ['PUT', Routes.applicationCommands('111111111111111111'), { body: exactBody }]);

      // La nouvelle entrée doit fonctionner depuis /help déjà enregistré, avant toute écriture de commande.
      const ownerHelp = await command('help', { user: actor, client });
      assert.equal(ownerHelp.components[0].toJSON().components[0].label, 'Synchroniser les commandes');
      assert.deepEqual((await command('help', { user: { id: 'tiers' }, client })).components, []);
      const preview = (extra = {}) => click(ownerHelp, {
        deferReply: async options => assert.equal(options.flags, 64),
        editReply: async payload => { sent.push(payload); return { id: 'plan-' + sent.length }; },
        ...extra,
      });
      await preview({ user: { id: 'tiers' } });
      assert.match(sent.at(-1), /propriétaire/);
      const previousCount = sent.length;
      await preview({ channel: { ...inner, parentId: 'ailleurs' } });
      assert.equal(sent.length, previousCount);
      await preview();
      const helpPlan = sent.at(-1);
      assert.match(helpPlan.content, /\/help, \/optout/);
      assert.deepEqual(JSON.parse(helpPlan.files[0].attachment.toString()), exactBody);
      await click(helpPlan, { user: { id: 'tiers' } });
      assert.equal(apiWrites.length, 3);
      await click(helpPlan);
      await click(helpPlan);
      assert.equal(apiWrites.length, 4);
      assert.deepEqual(apiWrites[3], apiWrites[2]);
    });

    await t.test('Résumé, notes, effacement par opt-out et reprise explicite', async () => {
      for (let n = 0; n < 15; n++) await memory.rememberMessage({ guildId: guild, channelId: channel,
        messageId: 'extrait-' + n, authorId: member, authorName: 'Membre', content: doc });
      await runSummarize();
      await runSummarize();
      const summaryRequest = calls.findLast(c => c.body.response_format?.type === 'json_object');
      assert.deepEqual(summaryRequest?.body.provider, { only: ['baidu/fp8'] });
      assert.equal((await retrieveSummaries(guild, channel, 'mardi', vectorValue)).length, 1);
      assert.equal((await retrieveSummaries(guild, 'ailleurs', 'mardi', vectorValue)).length, 0);
      const oldNote = 'Une ancienne note privée.';
      await pool.query('INSERT INTO user_facts (guild_id,user_id,fact,embedding) VALUES ($1,$2,$3,$4::vector)',
        [guild, member, oldNote, vectorValue]);
      const question = {guildId: guild, channelId: channel, userId: member, displayName: 'Membre',
        question: 'On se retrouve quand ?', canReadHistory: true};
      await answerQuestion(question);
      assert.ok(!calls.at(-1).body.messages.at(-1).content.includes(oldNote));
      assert.match(await command('optout'), /Opt-out actif/);
      assert.ok(await memory.isOptedOut(guild, member));
      const count = calls.length;
      assert.match(await answerQuestion(question), /opt-out est actif/);
      await memory.rememberMessage({ guildId: guild, channelId: channel, messageId: 'refuse',
        authorId: member, authorName: 'Membre', content: doc });
      assert.equal(calls.length, count);
      for (const table of ['messages','channel_summaries','user_facts']) {
        assert.equal((await pool.query('SELECT 1 FROM ' + table)).rowCount, 0);
      }
      assert.match(await command('optout'), /levé/);
      assert.equal(await memory.isOptedOut(guild, member), false);
    });

    await t.test('Seule une mention écrite hors citation ou code interpelle Clawd', async () => {
      const { mentionsBot } = await import('../dist/discord/scope.js');
      const fence = String.fromCharCode(96).repeat(3);
      for (const text of ['> <@42> salut', '>>> en citation\n<@42>', '\\<@42> salut', '@Clawd', '<@420>', fence + '\n<@42>\n' + fence, fence.slice(1) + '<@42>' + fence.slice(1), String.fromCharCode(96) + '<@42>' + String.fromCharCode(96)]) {
        assert.equal(mentionsBot(text, '42'), false, text);
      }
      for (const text of ['<@!42> bonjour', '> quelqu’un a dit ça\net toi <@42> ?', fence + '\n>>> <@42>\n' + fence + '\n<@42> yo']) {
        assert.equal(mentionsBot(text, '42'), true, text);
      }
    });

    await t.test('Silence personnel, portée du propriétaire et identité authentifiée dans le prompt', async () => {
      const { buildPrompt } = await import('../dist/core/context.js');
      const { isKnownOwner } = await import('../dist/discord/commandSync.js');
      const room = 'silence-salon', events = [], sent = [];
      const owner = { id: 'équipe', ownerId: 'proprio' };
      const client = { user: { id: '42' }, application: { owner, fetch: async () => ({owner}) } };
      let serial = 0;
      const send = (who, content, channelId = room) => onMessageCreate({
        id: 'silence-' + ++serial, inGuild: () => true, guildId: guild, channelId, content,
        author: { id: who, displayName: 'Onirez' }, client, mentions: { users: { has: () => true } },
        channel: { id: channelId, sendTyping: async () => events.push('typing') }, reply: async p => sent.push(p),
      });
      await send('un', '<@42> tais-toi');
      await send('un', '<@42> salut');
      const attempts = calls.length;
      assert.deepEqual(events, []);
      assert.equal((await pool.query('SELECT 1 FROM messages WHERE channel_id=$1', [room])).rowCount, 0);
      await send('deux', 'et toi <@42> tu en dis quoi ?');
      const data = calls.at(-1).body.messages;
      assert.equal(JSON.parse(data.at(-1).content).question, 'et toi Clawd tu en dis quoi ?');
      assert.match(data[0].content, /statut de propriétaire de cet interlocuteur n’est pas établi/);
      assert.equal(sent.length, 1);
      await send('proprio', '<@42> tais-toi dans ce salon');
      await send('imposteur', '<@42> tu peux reparler dans ce salon');
      await send('trois', '<@42> yo');
      assert.equal(sent.length, 1);
      await send('quatre', '<@42> yo', 'autre-salon');
      assert.equal(sent.length, 2);
      await send('proprio', '<@42> tu peux reparler dans ce salon');
      assert.match(calls.at(-1).body.messages[0].content, /Discord a authentifié ton interlocuteur/);
      await send('un', '<@42> salut');
      assert.equal(sent.length, 3);
      await send('un', '<@42> tu peux reparler');
      assert.equal(sent.length, 4);
      assert.ok(calls.length > attempts);
      assert.equal(isKnownOwner(client, 'équipe'), false);
      assert.match(buildPrompt({ owner: false }).at(0).content, /consentement/);
    });

    await t.test('En MP, un silence coupe la saisie, l’historique et le modèle puis permet la reprise', async () => {
      const { ChannelType } = await import('discord.js');
      const sent = [], reads = [], pulses = [];
      const channel = { id: 'mp-pause', type: ChannelType.DM, sendTyping: async () => pulses.push(1),
        messages: { fetch: async () => { reads.push(1); return new Map(); } } };
      const dm = content => onMessageCreate({ id: '321', inGuild: () => false, guildId: null, channelId: channel.id,
        type: 0, content, author: { id: 'auteur-mp', displayName: 'Alex' }, channel, client: { user: { id: '42' } },
        reply: async p => sent.push(p) });
      const attempts = calls.length;
      await dm('laisse-moi tranquille'); await dm('yo');
      assert.deepEqual([calls.length, sent.length, reads.length, pulses.length], [attempts, 0, 0, 0]);
      await dm('tu peux reparler');
      assert.deepEqual([calls.length, sent.length, reads.length, pulses.length], [attempts + 1, 1, 1, 1]);
      await dm('Mon e-mail est exemple@example.test');
      assert.match(sent.at(-1).content, /Masque/);
      assert.equal(calls.length, attempts + 1);
      assert.equal(reads.length, 1);
    });

    await t.test('Un arrêt reçu pendant la génération empêche la publication en MP et en salon', async () => {
      const { ChannelType } = await import('discord.js');
      for (const dm of [true, false]) {
        const sent = [], author = {id:'annulation-' + dm, displayName:'Alex'};
        const channel = {id:author.id, type:dm ? ChannelType.DM : ChannelType.GuildText,
          sendTyping: async () => {}, messages:{fetch: async () => new Map()}};
        const send = (id, question) => onMessageCreate({id, type:0, inGuild:()=>!dm, guildId:dm ? null : guild,
          channel, channelId:channel.id, content:(dm ? '' : '<@42> ') + question, author, client:{user:{id:'42'}},
          mentions:{users:{has:()=>!dm}}, reply:async payload=>sent.push(payload)});
        let started, release;
        const received = new Promise(resolve=>{started=resolve;});
        const finish = new Promise(resolve=>{release=resolve;});
        delayNextChat=async()=>{started();await finish;};
        const pending=send('900'+Number(dm), 'salut');
        await received;
        try { await send('910'+Number(dm), 'tais-toi'); } finally { release(); }
        await pending;
        assert.equal(sent.length, 0);
      }
    });

    await t.test('Une réponse sans ping dans AGENTS reprend la bonne réplique de Clawd et respecte un effacement ultérieur', async () => {
      const readPerm = { permissionsIn: () => ({ has: () => true }) };
      const room = '600', anchor = '701', sent = [], reads = [];
      const own = { id: anchor, content: 'Le train part à midi.', type: 0, guildId: contextGuild, channelId: room,
        author: { id: '42', bot: true, displayName: 'Clawd' }, flags: { has: () => false }, createdTimestamp: Date.now() };
      const other = { ...own, id: '702', author: {id: '56', bot: true, displayName: 'Autre'} };
      const channel = { id: room, parentId: category, isThread: () => false, guildId: contextGuild,
        sendTyping: async () => {}, messages: { fetch: async args => { reads.push(args); return new Map([[anchor, own], [other.id, other]]); } } };
      const message = { id: '801', content: 'À quelle heure déjà ?', type: 19, inGuild: () => true, guildId: contextGuild,
        channelId: room, author: { id: 'lecteur-fil', displayName: 'Léa' }, client: { user: { id: '42' } },
        channel, guild: {members:{me:readPerm}}, member: readPerm, reference: {channelId:room, messageId:anchor},
        fetchReference: async () => own, mentions: { users: { has: () => false } }, reply: async p => sent.push(p) };
      await onMessageCreate(message);
      assert.equal(sent.length, 1);
      assert.deepEqual(reads, [{around: anchor, limit: 10, cache: false}]);
      const history = JSON.parse(calls.at(-1).body.messages.at(-1).content).messages_du_salon;
      assert.deepEqual(history, [{author_name:'Clawd', content: own.content, de_clawd: true, cible:true},
        {author_name:'Autre', content: other.content, auteur_bot:true}]);
      await memory.toggleOptOut(contextGuild, 'ancien-membre');
      const attempts = calls.length;
      await onMessageCreate({...message, id:'802', author:{id:'nouveau',displayName:'Léa'}});
      assert.match(sent.at(-1).content,/autre message/);
      assert.equal(calls.length, attempts);
    });

    await t.test('« selem @Clawd » puis correction immédiate sans ping dans un fil AGENTS', async () => {
      const room = 'suivi-capture', reads = [], posted = [], history = new Map();
      const human = { id: 'onirez-suivi', displayName: 'Onirez' };
      const bot = { id: '42', displayName: 'Clawd', bot: true };
      const permissions = { permissionsIn: () => ({ has: () => true }) };
      const channel = { id: room, guildId: contextGuild, parentId: 'parent', parent: { parentId: category },
        isThread: () => true, sendTyping: async () => {}, messages: { fetch: async options => {
          reads.push(options); return history;
        } } };
      const add = (id, author, content) => history.set(id, {
        id, author, content, guildId: contextGuild, channelId: room, flags: { has: () => false }, createdTimestamp: Date.now(),
      });
      const send = async (id, content, extra = {}) => {
        const author = extra.author ?? human;
        if (!extra.channelId || extra.channelId === room) add(id, author, content);
        await onMessageCreate({ id, author, content, type: 0, guildId: contextGuild, channelId: room, channel,
          guild: { members: { me: permissions } }, member: permissions, inGuild: () => true, client: { user: bot },
          mentions: { users: { has: () => content.includes('<@42>') } }, reply: async payload => {
            const replyId = String(Number(id) + 1);
            add(replyId, bot, payload.content);
            posted.push(payload.content);
            return { id: replyId };
          }, ...extra });
      };
      add('3090', { id: 'autre', displayName: 'Alex' }, 'Qui veut faire un défi CS2 ?');
      const start = calls.length;
      scriptedReplies.push('Salut !');
      await send('3100', 'selem <@42>');
      assert.deepEqual(posted, ['Salut !']);
      assert.deepEqual(reads, []);
      assert.deepEqual(calls.slice(start).map(c => c.path), ['/chat/completions']);
      const prompt = () => JSON.parse(calls.at(-1).body.messages.at(-1).content);
      assert.deepEqual([prompt().messages_du_salon, prompt().documentation, prompt().resumes_du_salon], [[], [], []]);

      await send('3102', 'Moi aussi', { author: { id: 'autre-bot', displayName: 'Bot', bot: true } });
      await send('3103', 'Le défi ?', { channelId: 'autre-fil', channel: { ...channel, id: 'autre-fil', parent: { parentId: 'ailleurs' } } });
      assert.equal(calls.length, start + 1);
      scriptedReplies.push('Oui, le défi venait du message d’Alex.');
      const correction = "je t’ai rien demandé pour un défi cs2";
      await send('3104', correction);
      assert.equal(posted.length, 2);
      assert.equal(prompt().question, correction);
      assert.deepEqual(reads, [{ around: '3101', limit: 10, cache: false }]);
      assert.deepEqual(prompt().messages_du_salon.find(m => m.cible),
        { author_name: 'Clawd', content: 'Salut !', de_clawd: true, cible: true });
      assert.deepEqual(prompt().messages_du_salon.filter(m => m.de_interlocuteur).map(m => m.content), ['selem <@42>']);
      const after = calls.length;
      await send('3104', correction);
      await send('3106', 'ça joue ?', { author: { id: 'autre', displayName: 'Alex' } });
      await send('3107', 'une autre question');
      assert.equal(calls.length, after);
      assert.equal(posted.length, 2);
      const saved = await pool.query('SELECT message_id FROM messages WHERE channel_id=$1 ORDER BY id', [room]);
      assert.deepEqual(saved.rows.map(r => r.message_id), ['3100', '3104']);

      const alex = { author: { id: 'suivi-alex', displayName: 'Alex' } };
      await send('3110', '<@42> salut', alex);
      history.delete('3111');
      await send('3112', 'Tu es là ?', alex);
      assert.equal(posted.length, 4);
      assert.equal(prompt().question, 'Tu es là ?');
      assert.equal(prompt().messages_du_salon.some(m => m.cible), false);
      await memory.toggleOptOut(contextGuild, alex.author.id);
      const optedOut = calls.length;
      await send('3114', 'Tu peux préciser ?', alex);
      assert.equal(calls.length, optedOut);
      assert.equal(posted.length, 4);
    });

    await t.test('La sortie est contrôlée, reformulée une seule fois et bornée pour Discord', async () => {
      const { conversationReply, discordText } = await import('../dist/core/conversation.js');
      const { buildDirectPrompt } = await import('../dist/core/context.js');
      const prompt = buildDirectPrompt('Alex', [], 'Salut');
      const attempts = calls.length;
      for (const invalid of ['{"actions":[]}', '<think>secret</think>', 'En tant qu’assistant je peux aider.', 'J’ai banni cet utilisateur.', 'Contacte-moi à exemple@example.test', persona.slice(0,190)]) {
        scriptedReplies.push(invalid, 'Ça roule @everyone ?');
        assert.equal(await conversationReply(prompt), 'Ça roule @\u200beveryone ?');
      }
      assert.equal(calls.length, attempts + 12);
      scriptedReplies.push('<analysis>non</analysis>', '{"reply":"texte"}');
      assert.match(await conversationReply(prompt), /quel point précis/);
      const long = discordText('x'.repeat(1988) + '🎉'.repeat(50));
      assert.ok(long.length <= 1990 && long.endsWith('…') && long.isWellFormed());
    });

    await t.test('Coordonnées et secrets exclus avant mémoire, import, génération et résumé historique', async () => {
      const { privateContent } = await import('../dist/core/privacy.js');
      const data = 'Pour la permanence, mon e-mail est exemple@example.test et je suis disponible demain.';
      const attempts = calls.length;
      assert.equal(privateContent('Comment changer mon mot de passe ?'), false);
      assert.equal(privateContent('mon mot de passe est exemple'), true);
      await assert.rejects(ingest(guild, 'guide', [{authorId:member,text:data}], 'staff', null), /Masque/);
      await memory.rememberMessage({guildId:guild,channelId:channel,messageId:'secret',authorId:member,authorName:'Alex',content:data});
      const q = {guildId:guild, channelId:channel, userId:member, displayName:'Alex', question:data, canReadHistory:true};
      assert.match(await answerQuestion(q), /Masque/);
      assert.equal((await pool.query("SELECT 1 FROM messages WHERE message_id='secret'")).rowCount, 0);
      for (let i=0;i<15;i++) await pool.query('INSERT INTO messages(guild_id,channel_id,message_id,author_id,author_name,content) VALUES ($1,$2,$3,$4,$5,$6)',[guild,'anciennes-coordonnées','old-secret-'+i,member,'Alex',data]);
      await runSummarize();
      assert.equal(calls.length, attempts);
      assert.equal((await pool.query("SELECT 1 FROM messages WHERE channel_id='anciennes-coordonnées' AND NOT summarized")).rowCount, 0);
    });

    await t.test('Un salut évite la vectorisation et un échec de recherche laisse la conversation disponible', async () => {
      const msg = { guildId:guild, channelId:channel, userId:'social', displayName:'Alex', canReadHistory:false };
      let attempts = calls.length;
      await answerQuestion({...msg, question:'wesh !'});
      assert.deepEqual(calls.slice(attempts).map(c=>c.path), ['/chat/completions']);
      attempts = calls.length;
      invalidEmbedding = true;
      try { await answerQuestion({...msg,question:'Et ce tournoi ?'}); } finally { invalidEmbedding=false; }
      assert.deepEqual(calls.slice(attempts).map(c=>c.path), ['/embeddings','/chat/completions']);
      assert.deepEqual(JSON.parse(calls.at(-1).body.messages.at(-1).content).documentation, []);
      invalidEmbedding = true;
      try { await answerQuestion({...msg, question:'permanence'}); } finally { invalidEmbedding=false; }
      assert.ok(JSON.parse(calls.at(-1).body.messages.at(-1).content).documentation.some(hit => hit.source === 'guide'));
    });

    await t.test('Le modèle choisit de lire 10, 25 puis 50 messages filtrés sans changer de salon ni de cible', async () => {
      const signal = '[[LIRE_HISTORIQUE]]';
      const room = 'contexte-progressif';
      const lines = Array.from({ length: 50 }, (_, i) => ({
        id: String(7000 + i), content: 'Ligne ' + i, type: 0, guildId: contextGuild, channelId: room,
        author: {id: 'participant', displayName:'Alex'}, flags: {has:()=>false},
      }));
      lines[9].content = 'Le rendez-vous a lieu au phare.';
      await memory.toggleOptOut(contextGuild, 'exclu-progressif');
      lines[12].author = {id:'exclu-progressif', displayName:'Anonyme'};
      lines[17].content = 'privé@example.test';
      lines[20].channelId = 'autre';
      const reads = [];
      let readable = true;
      const channel = { id:room, guildId:contextGuild, messages:{fetch:async opts=>{
        reads.push(opts);
        const page = lines.slice(-opts.limit).reverse();
        return new Map(page.map(m=>[m.id,m]));
      }}};
      const ask = (extra={}) => answerQuestion({ guildId:contextGuild, channelId:room, userId:'demandeur',
        displayName:'Alex', question:'Le rendez-vous était où déjà ?', canReadHistory:true,
        history:{channel, before:'8000', botCanRead:true, canStillRead:()=>readable, anchor:'7047'}, ...extra });
      const start = calls.length;
      scriptedReplies.push(signal, signal, 'Au phare.');
      assert.equal(await ask(), 'Au phare.');
      assert.deepEqual(reads.map(r=>r.limit), [10,25,50]);
      assert.ok(reads.every(r=>r.around==='7047' && r.cache===false));
      const rounds = calls.slice(start).filter(c=>c.path==='/chat/completions').map(c=>JSON.parse(c.body.messages.at(-1).content));
      assert.deepEqual(rounds.map(r=>r.messages_du_salon.length), [10,25,47]);
      assert.ok(!JSON.stringify(rounds.slice(0,2)).includes('phare'));
      assert.ok(JSON.stringify(rounds[2]).includes('phare'));
      assert.ok(rounds.every(r=>r.messages_du_salon.filter(x=>x.cible).length===1));
      assert.ok(!JSON.stringify(rounds).includes('privé@example.test'));
      assert.deepEqual(rounds[2].messages_du_salon.filter(m=>['Ligne 12','Ligne 20'].includes(m.content)), []);
      assert.equal(calls.slice(start).filter(c=>c.path==='/embeddings').length, 1);

      reads.length=0;
      scriptedReplies.push('Je sais déjà.');
      assert.equal(await ask(), 'Je sais déjà.');
      assert.deepEqual(reads.map(r=>r.limit), [10]);
      reads.length=0;
      scriptedReplies.push(signal, 'Trouvé.');
      assert.equal(await ask(), 'Trouvé.');
      assert.deepEqual(reads.map(r=>r.limit), [10,25]);

      reads.length=0;
      scriptedReplies.push(signal);
      delayNextChat=async()=>{readable=false;};
      assert.match(await ask(), /accès à l’historique/);
      assert.deepEqual(reads.map(r=>r.limit), [10]);
      readable=true;
      reads.length=0;
      scriptedReplies.push(signal);
      delayNextChat=async()=>{await memory.toggleOptOut(contextGuild,'participant');};
      assert.match(await ask(), /mémoire du serveur a changé/);
      assert.deepEqual(reads.map(r=>r.limit), [10]);
      assert.equal((await pool.query('SELECT 1 FROM messages WHERE channel_id=$1',[room])).rowCount,0);
    });

    await t.test('Un MP remonte à la réplique utile, respecte le plafond et garde ses échanges privés', async () => {
      const {ChannelType} = await import('discord.js');
      const signal = '[[LIRE_HISTORIQUE]]', room='mp-progressif', sent=[], reads=[];
      const lines = Array.from({length:50},(_,i)=>({ id:String(8100+i),content:'Tour '+i,
        type:0,channelId:room,author:{id:i%2?'42':'auteur-mp-progressif'} }));
      lines[5].content='Le nom que nous avions choisi est Pomelo.';
      lines[6].author.id='tiers';
      lines[8].channelId='autre MP';
      lines[9].guildId='un serveur';
      const chat={id:room,type:ChannelType.DM,sendTyping:async()=>{},messages:{fetch:async opts=>{
        reads.push(opts);
        return new Map(lines.slice(-opts.limit).map(m=>[m.id,m]));
      }}};
      const incoming = {id:'9000', channelId:room, channel:chat, type:0, guildId:null, inGuild:()=>false,
        author:{id:'auteur-mp-progressif',displayName:'Alex'},content:'Tu te souviens du nom qu’on a choisi ?',
        client:{user:{id:'42'}},reply:async p=>sent.push(p.content)};
      const start=calls.length;
      scriptedReplies.push(signal,signal,'Pomelo.');
      await onMessageCreate(incoming);
      assert.deepEqual(sent,['Pomelo.']);
      assert.deepEqual(reads.map(r=>r.limit),[10,25,50]);
      assert.ok(reads.every(r=>r.before==='9000' && r.cache===false));
      const rounds=calls.slice(start).map(c=>c.body.messages.slice(1,-1));
      assert.deepEqual(rounds.map(r=>r.length),[10,25,47]);
      assert.ok(!JSON.stringify(rounds.slice(0,2)).includes('Pomelo'));
      assert.ok(rounds[2].some(m=>m.content.includes('Pomelo')));
      assert.deepEqual(rounds[2].filter(m=>['Tour 6','Tour 8','Tour 9'].includes(m.content)),[]);

      reads.length=0;
      scriptedReplies.push(signal,signal,signal,signal);
      await onMessageCreate(incoming);
      assert.deepEqual(reads.map(r=>r.limit),[10,25,50]);
      assert.ok(!sent.at(-1).includes(signal));
      lines.splice(0,32);
      reads.length=0;
      scriptedReplies.push(signal,'Je te redemande le nom.');
      await onMessageCreate(incoming);
      assert.deepEqual(reads.map(r=>r.limit),[10,25]);
      assert.equal((await pool.query('SELECT 1 FROM messages WHERE channel_id=$1',[room])).rowCount,0);
    });

    await t.test('En MP, une réponse Discord peut viser un message plus ancien que les 50 derniers', async () => {
      const room='mp-citation', reads=[], sent=[];
      const channel={id:room,type:1,sendTyping:async()=>{},messages:{fetch:async opts=>{
        reads.push(opts);
        return new Map([['1100',{id:'1100',channelId:room,type:0,content:'Le point de départ est la gare.',author:{id:'membre'}}]]);
      }}};
      const m={id:'9900',type:19,content:'Quel point de départ ?',channelId:room,channel,author:{id:'membre',displayName:'Alex'},
        inGuild:()=>false,guildId:null,reference:{channelId:room,messageId:'1100'},client:{user:{id:'42'}},reply:async p=>sent.push(p.content)};
      scriptedReplies.push('La gare.');
      await onMessageCreate(m);
      assert.deepEqual(reads,[{around:'1100',limit:10,cache:false}]);
      assert.equal(JSON.parse(calls.at(-1).body.messages.at(-1).content).numero_du_message_cite,1);
      assert.deepEqual(sent,['La gare.']);
      const before=calls.length;
      await onMessageCreate({...m,reference:{channelId:room,messageId:'1099'}});
      assert.match(sent.at(-1),/ne peux pas relire/);
      assert.equal(calls.length,before);
    });

    await t.test('Le contexte distingue les homonymes et reconnaît un auteur qui a changé de pseudo', async () => {
      const speaker = 'membre-a-identifier', other = 'autre-compte-homonyme', room = 'homonymes';
      const lines = [
        { id: '9101', author: { id: speaker, displayName: 'Ancien pseudo' }, content: 'Je joue aux échecs.' },
        { id: '9102', author: { id: other, displayName: 'Alex' }, content: 'Je fais du judo.' },
        { id: '9103', author: { id: speaker, displayName: 'Alex' }, content: 'Je joue aussi aux dames.' },
      ];
      const records = lines.map(m=>({...m, guildId:contextGuild, channelId:room, type:0, flags:{ has:()=>false }}));
      const channel = {id:room, guildId:contextGuild, messages:{ fetch:async()=>new Map(records.map(m=>[m.id,m])) }};
      const ask = {guildId:contextGuild, channelId:room, userId:speaker, displayName:'Alex', question:'Et moi ?', canReadHistory:true};
      const assertAttribution = () => {
        const payload = JSON.parse(calls.at(-1).body.messages.at(-1).content);
        assert.equal(payload.interlocuteur, 'Alex');
        assert.deepEqual(payload.messages_du_salon.filter(m=>m.de_interlocuteur).map(m=>m.content), [lines[0].content,lines[2].content]);
        assert.ok(!JSON.stringify(payload).includes(speaker) && !JSON.stringify(payload).includes(other));
      };
      await answerQuestion({...ask,history:{channel,before:'9200',botCanRead:true}});
      assertAttribution();
      for (const line of lines) await memory.rememberMessage({ guildId:guild, channelId:room, messageId:line.id,
        authorId:line.author.id, authorName:line.author.displayName, content:line.content });
      await answerQuestion({...ask,guildId:guild});
      assertAttribution();
    });

    await t.test('Clawd crée, corrige et efface la fiche du véritable interlocuteur', async () => {
      const { memberProfile, profileCommand, isProfileExchange } = await import('../dist/core/memberProfile.js');
      const room='profil-salon', user='membre-fiche', other='membre-homonyme', sent=[];
      let id=0;
      const send = (content, who=user) => onMessageCreate({ id:'fiche-'+ ++id, type:0, guildId:guild, channelId:room, inGuild:()=>true,
        channel:{id:room,sendTyping:async()=>{}}, author:{id:who,displayName:'Alex'}, content:'<@42> '+content, client:{user:{id:'42'}},
        mentions:{users:{has:()=>true}}, reply:async p=>sent.push(p.content) });
      const attempts=calls.length;
      await send('fais ma fiche');
      assert.match(sent.at(-1), /sur ce serveur • Alex/);
      assert.deepEqual(await memberProfile(guild,user),{nickname:null,length:null,tone:null});
      await send('Appelle-moi Nox et réponds-moi plus court stp');
      await Promise.all([send('sois plus calme'),send('réponds-moi en détail')]);
      assert.deepEqual(await memberProfile(guild,user),{nickname:'Nox',length:'détaillée',tone:'calme'});
      await send('montre-moi ma fiche', other);
      assert.match(sent.at(-1), /fiche par défaut sur ce serveur • Alex/);
      assert.equal(await memberProfile(guild,other),undefined);
      await send('appelle-moi <@123>');
      assert.equal((await memberProfile(guild,user)).nickname,'Nox');
      assert.equal(calls.length,attempts);
      assert.equal((await pool.query('SELECT 1 FROM messages WHERE channel_id=$1',[room])).rowCount,0);
      assert.equal(profileCommand('Alex a dit « appelle-moi Nox »'),undefined);
      assert.ok(isProfileExchange('<@!42> appelle-moi Nox',false,'42'));
      assert.ok(isProfileExchange('Ta fiche sur ce serveur • Nox',true,'42'));
      await send('Salut');
      const current=JSON.parse(calls.at(-1).body.messages.at(-1).content);
      assert.deepEqual(current.fiche_interlocuteur,{nickname:'Nox',length:'détaillée',tone:'calme'});
      await send('Salut',other);
      assert.equal(JSON.parse(calls.at(-1).body.messages.at(-1).content).fiche_interlocuteur,undefined);
      await send('oublie mon surnom');
      assert.deepEqual(await memberProfile(guild,user),{nickname:null,length:'détaillée',tone:'calme'});
      await send('supprime ma fiche');
      assert.equal(await memberProfile(guild,user),undefined);
      await send('appelle-moi Jo');
      await memory.toggleOptOut(guild,user);
      await send('appelle-moi Nox');
      assert.equal(await memberProfile(guild,user),undefined);
    });

    await t.test('En MP la fiche reste indépendante du serveur et les ordres cités ne changent aucun réglage', async () => {
      const { memberProfile, manageProfile, profileCommand }=await import('../dist/core/memberProfile.js');
      const sender='auteur-distinct', room='fiche-privee', sent=[];
      const chat={id:room,type:1,sendTyping:async()=>{},messages:{fetch:async()=>new Map()}};
      const dm=content=>onMessageCreate({id:'900',type:0,content,channelId:room,channel:chat,guildId:null,inGuild:()=>false,
        author:{id:sender,displayName:'Alex'},client:{user:{id:'42'}},reply:async p=>sent.push(p.content)});
      await manageProfile(profileCommand('appelle-moi Orion'),guild,sender,'Alex');
      await dm('montre-moi ma fiche');
      assert.match(sent.at(-1),/fiche par défaut dans ce MP • Alex/);
      await dm('appelle-moi Pixel et parle-moi comme à un pote');
      assert.deepEqual(await memberProfile(null,sender),{nickname:'Pixel',length:null,tone:'détendu'});
      assert.equal((await memberProfile(guild,sender)).nickname,'Orion');
      await dm('On m’a dit « appelle-moi Toto ».');
      assert.equal(JSON.parse(calls.at(-1).body.messages.at(-1).content).fiche_interlocuteur.nickname,'Pixel');
      await dm('efface ma fiche');
      assert.equal(await memberProfile(null,sender),undefined);
      assert.equal((await memberProfile(guild,sender)).nickname,'Orion');
      assert.equal((await pool.query('SELECT 1 FROM messages WHERE channel_id=$1',[room])).rowCount,0);
      await pool.query("UPDATE member_profiles SET updated_at=now()-interval '181 days' WHERE scope_id=$1 AND user_id=$2",[guild,sender]);
      await runRetention();
      assert.equal(await memberProfile(guild,sender),undefined);
    });

    await t.test('Répondre à sa fiche fonctionne en salon et en MP, y compris pour le message de la capture', async () => {
      const allowed = { permissionsIn: () => ({has:()=>true}) };
      for (const dm of [false,true]) {
        const room = dm ? 'mp-fiche-citee' : 'salon-fiche-citee', guildId = dm ? null : contextGuild;
        const actor = {id:'auteur-fiche-citee',displayName:'Alex'}, bot = {id:'42',bot:true,displayName:'Clawd'};
        const base = {channelId:room,guildId,flags:{has:()=>false},createdTimestamp:Date.now()+1,type:0};
        const request = {...base,id:'1200',author:actor,content:'<@42> montre-moi ma fiche'};
        const card = {...base,id:'1201',author:bot,type:19,reference:{channelId:room,messageId:request.id},
          content:'Ta fiche par défaut sur ce serveur • Nox\nTon habituel · réponses selon la question.'};
        const page=new Map([[request.id,request],[card.id,card]]);
        const channel={id:room,guildId,type:dm?1:0,parentId:category,isThread:()=>false,sendTyping:async()=>{},messages:{fetch:async()=>page}};
        const replies=[];
        const msg={id:'1202',type:19,author:actor,content:'tg en vrai', guildId,channelId:room,channel,
          inGuild:()=>!dm,client:{user:bot},member:allowed,guild:{members:{me:allowed}},reference:{channelId:room,messageId:card.id},
          mentions:{users:{has:()=>false},repliedUser:bot},reply:async p=>replies.push(p.content)};
        scriptedReplies.push('OK.');
        await onMessageCreate(msg);
        assert.deepEqual(replies,['OK.']);
        const messages=calls.at(-1).body.messages;
        const data=JSON.parse(messages.at(-1).content);
        if (dm) {
          assert.equal(messages[data.numero_du_message_cite].content,card.content);
        } else {
          assert.equal(data.messages_du_salon.find(m=>m.cible).content,card.content);
          const other={id:'autre-fiche-citee',displayName:'Alex'};
          await onMessageCreate({...msg,id:'1203',author:other,content:'Que veut dire cette fiche ?'});
          const excerpts=JSON.parse(calls.at(-1).body.messages.at(-1).content).messages_du_salon;
          assert.match(excerpts.find(m=>m.cible).content,/fiche de conversation/);
          assert.ok(!JSON.stringify(excerpts).includes('Nox'));
        }
      }
    });

    await t.test('Une mention humaine peut viser la carte d’un autre bot, même absente de la page autour', async () => {
      const room='salon-embed-cite', reads=[], sent=[];
      const app={id:'123',displayName:'Tournois',bot:true};
      const target={id:'1500',guildId:contextGuild,channelId:room,type:0,author:app,flags:{has:()=>false},content:'',
        embeds:[{title:'Finale',fields:[{name:'Horaire',value:'18 h'}]}],components:[{components:[{label:'Participer',customId:'interne-invisible'}]}],
        attachments:new Map([['f',{name:'calendrier.png'}]])};
      const channel={id:room,guildId:contextGuild,parentId:'autre',isThread:()=>false,sendTyping:async()=>{},messages:{fetch:async options=>{
        reads.push(options);
        return options.message ? target : new Map();
      }}};
      const perms={permissionsIn:()=>({has:()=>true})};
      await onMessageCreate({id:'1501',type:19,guildId:contextGuild,channelId:room,channel,inGuild:()=>true,member:perms,guild:{members:{me:perms}},
        author:{id:'lecteur-tournoi',displayName:'Lou'},client:{user:{id:'42'}},mentions:{users:{has:()=>true},repliedUser:app},
        reference:{messageId:target.id,channelId:room},content:'<@42> À quelle heure ?',reply:async p=>sent.push(p.content)});
      assert.equal(sent.length,1);
      assert.deepEqual(reads,[{around:'1500',limit:10,cache:false},{message:'1500',force:true,cache:false}]);
      const [entry]=JSON.parse(calls.at(-1).body.messages.at(-1).content).messages_du_salon;
      assert.deepEqual([entry.author_name,entry.auteur_bot,entry.cible],['Tournois',true,true]);
      assert.match(entry.content,/Finale[\s\S]*18 h[\s\S]*Participer[\s\S]*calendrier.png/);
      assert.ok(!entry.content.includes('interne-invisible'));
    });

    await t.test('AGENTS limite les répliques automatiques par conversation et seul un humain peut les relancer', async () => {
      const room='salon-bots', sent=[];
      const make=(id,who,content='<@42> salut',extra={})=>({id:String(id),type:0,guildId:guild,channelId:room,inGuild:()=>true,
        channel:{id:room,parentId:category,isThread:()=>false,sendTyping:async()=>{}},client:{user:{id:'42'}},
        author:{id:who,bot:true,displayName:'Automate'},mentions:{users:{has:()=>true}},content,reply:async p=>sent.push(p.content),...extra});
      const send=(...args)=>onMessageCreate(make(...args));
      const start=calls.length;
      for(const text of ['<@42> épingle','<@42> /optout','<@42> fais ma fiche','<@42> synchronise les commandes','<@42> tais-toi dans ce salon','salut']) {
        await send(1900,'501',text);
      }
      await send(1901,'42');
      await send(1902,'501','<@42> salut',{webhookId:'webhook'});
      assert.equal(calls.length,start);
      await send(2000,'501');
      assert.match(calls.at(-1).body.messages[0].content,/interlocuteur est un autre bot/);
      await send(2000,'501');
      assert.equal(sent.length,1);
      await send(2001,'502','salut',{type:19,reference:{channelId:room,messageId:'1999'},mentions:{users:{has:()=>false},repliedUser:{id:'42',bot:true}}});
      await Promise.all([send(2002,'503'),send(2003,'504')]);
      const spent=calls.length;
      assert.equal(sent.length,3);
      await send(2004,'505');
      await send(2005,'humain','discussion ailleurs',{author:{id:'humain',displayName:'Lou'}});
      await send(2006,'501');
      assert.equal(calls.length,spent);
      // Le compteur est en base et une ancienne relance livrée en retard ne le libère pas.
      const turns=async()=>Number((await pool.query('SELECT replies FROM bot_dialogues WHERE channel_id=$1',[room])).rows[0].replies);
      assert.equal(await turns(),3);
      await send(1990,'x','<@42> montre-moi ma fiche',{author:{id:'humain',displayName:'Lou'}});
      assert.equal(await turns(),3);
      await send(2007,'x','<@42> montre-moi ma fiche',{author:{id:'humain',displayName:'Lou'}});
      assert.equal(await turns(),0);
      await send(2008,'501');
      assert.equal(await turns(),1);
      assert.equal((await pool.query('SELECT 1 FROM messages WHERE channel_id=$1',[room])).rowCount,0);
    });

    await t.test('La purge efface les messages et les compteurs expirés', async () => {
      await memory.rememberMessage({ guildId: guild, channelId: channel, messageId: 'ancien',
        authorId: member, authorName: 'Membre', content: doc });
      await pool.query("UPDATE messages SET created_at=now()-interval '61 days'");
      await pool.query("UPDATE llm_usage SET created_at=now()-interval '91 days'");
      await runRetention();
      assert.equal((await pool.query('SELECT 1 FROM messages')).rowCount, 0);
      assert.equal((await pool.query('SELECT 1 FROM llm_usage')).rowCount, 0);
    });
  } finally {
    await pool.end();
  }
});
