import type { PoolClient } from 'pg';
import { pool, guildWrite } from '../db/pool.js';
import { isOptedOut } from './memory.js';
import { privateContent } from './privacy.js';

export interface MemberProfile {
  nickname: string | null;
  length: 'courte' | 'détaillée' | null;
  tone: 'détendu' | 'direct' | 'calme' | null;
}
type Command = { kind: 'show' | 'create' | 'delete' | 'usage' } | { kind: 'edit'; changes: Partial<MemberProfile> };
const blank: MemberProfile = { nickname: null, length: null, tone: null };
const help = 'Tu peux me dire « appelle-moi Nox », « réponds-moi plus court » ou « parle-moi plus calmement ». Pour tout effacer, dis « supprime ma fiche ».';

function preference(clause: string): Partial<MemberProfile> | undefined {
  if (/^(?:oublie mon surnom|utilise mon pseudo discord|ne m['’]appelle plus comme ça)$/iu.test(clause)) return { nickname: null };
  const nick = /^(?:appelle[- ]moi(?: plutôt)?|tu peux m['’]appeler|je (?:préfère|veux) que tu m['’]appelles|(?:change|remplace) mon surnom (?:en|par)|mon surnom (?:est|c['’]est)) (.+)$/iu.exec(clause)?.[1]?.trim();
  if (nick && !/^(?:demain|ce soir|plus tard|un taxi|une ambulance|quand)\b/iu.test(nick) && nick.length <= 32 && /^[\p{L}\p{N}][\p{L}\p{M}\p{N}’'_-]*(?: [\p{L}\p{N}][\p{L}\p{M}\p{N}’'_-]*){0,2}$/u.test(nick) && !privateContent(nick)) return { nickname: nick };
  if (/^(?:fais plus court|réponds?[- ]moi (?:plus |en )?(?:court|bref)|(?:je (?:préfère|veux) |fais[- ]moi )des réponses (?:plus )?(?:courtes|brèves))$/iu.test(clause)) return { length: 'courte' };
  if (/^(?:réponds?[- ]moi (?:plus longuement|en détail)|(?:je (?:préfère|veux) |fais[- ]moi )des réponses (?:plus )?(?:détaillées|longues))$/iu.test(clause)) return { length: 'détaillée' };
  if (/^(?:parle[- ]moi (?:plus )?(?:calmement|gentiment)|(?:sois (?:plus )?|je préfère un ton )calme)$/iu.test(clause)) return { tone: 'calme' };
  if (/^(?:parle[- ]moi (?:comme à un pote|de façon détendue)|(?:sois (?:plus )?|je préfère un ton )détendu)$/iu.test(clause)) return { tone: 'détendu' };
  if (/^(?:parle[- ]moi (?:plus )?(?:directement|franchement)|(?:sois (?:plus )?|je préfère un ton )direct)$/iu.test(clause)) return { tone: 'direct' };
  if (/^reprends ton ton habituel$/iu.test(clause)) return { tone: null };
  if (/^reprends ta longueur habituelle$/iu.test(clause)) return { length: null };
}

export function profileCommand(text: string): Command | undefined {
  const words = text.normalize('NFC').trim().replace(/^clawd[ ,]+/iu, '').replace(/[.!?]+$/u, '')
    .replace(/,?\s+(?:stp|s['’]il te plaît)$/iu, '').trim();
  if (/^(?:ma fiche|(?:montre[- ]moi|affiche|lis) (?:ma fiche|mon profil))$/iu.test(words)) return { kind: 'show' };
  if (/^(?:fais|crée|prépare|génère)(?:[- ]moi)? (?:ma fiche|mon profil)$/iu.test(words)) return { kind: 'create' };
  if (/^(?:supprime|efface|oublie) (?:ma fiche|mon profil)$/iu.test(words)) return { kind: 'delete' };
  const clauses = words.split(/\s*,\s*|\s+et\s+(?=(?:appelle|répond|parle|sois|je préfère|oublie|reprends))/iu);
  const changes: Partial<MemberProfile> = {};
  for (const clause of clauses) {
    const change = preference(clause);
    if (!change) {
      if (Object.keys(changes).length || /^(?:appelle[- ]moi|modifie ma fiche|change ma fiche|tu peux m['’]appeler)\b/iu.test(words)) return { kind: 'usage' };
      return;
    }
    Object.assign(changes, change);
  }
  return { kind: 'edit', changes };
}

// Le contexte partagé ne doit pas reprendre les réglages personnels d’un autre membre.
export function isProfileExchange(content: string, fromClawd: boolean, botId?: string) {
  if (fromClawd) return /^(?:Ta fiche (?:par défaut|sur ce serveur|dans ce MP|est effacée)|Tu n’as (?:pas encore de fiche|aucune fiche enregistrée))/.test(content);
  const question = botId ? content.replace(new RegExp('^\\s*<@!?' + botId + '>[\\s,:]*'), '') : content;
  return !!profileCommand(question);
}

// Les snowflakes de serveur sont numériques. La portée MP est distincte et la clé inclut toujours le véritable auteur.
export async function memberProfile(guild: string | null, user: string, db: Pick<PoolClient, 'query'> = pool) {
  const result = await db.query<MemberProfile>('SELECT nickname,length,tone FROM member_profiles WHERE scope_id=$1 AND user_id=$2', [guild ?? 'dm', user]);
  return result.rows[0];
}

export async function manageProfile(command: Command, guild: string | null, user: string, displayName: string) {
  if (command.kind === 'usage') return help;
  const scope = guild ?? 'dm';
  const where = guild ? 'sur ce serveur' : 'dans ce MP';
  return guildWrite(guild ?? 'dm:' + user, async db => {
    if (guild && await isOptedOut(guild, user, db)) return '';
    const keys = [scope, user];
    if (command.kind === 'delete') {
      const result = await db.query('DELETE FROM member_profiles WHERE scope_id=$1 AND user_id=$2', keys);
      return result.rowCount ? 'Ta fiche est effacée ' + where + '.' : 'Tu n’as aucune fiche enregistrée ' + where + '.';
    }
    const previous = await memberProfile(guild, user, db);
    const profile = { ...blank, ...previous, ...(command.kind === 'edit' && command.changes) };
    if (command.kind === 'edit' || (command.kind === 'create' && !previous)) {
      await db.query('INSERT INTO member_profiles (scope_id,user_id,nickname,length,tone) VALUES ($1,$2,$3,$4,$5) ' +
        'ON CONFLICT (scope_id,user_id) DO UPDATE SET nickname=EXCLUDED.nickname,length=EXCLUDED.length,tone=EXCLUDED.tone,updated_at=now()',
        [...keys, profile.nickname, profile.length, profile.tone]);
    }
    const name = profile.nickname ?? (privateContent(displayName) ? 'ton pseudo Discord' : displayName);
    const heading = !previous && command.kind === 'show' ? 'Ta fiche par défaut ' : 'Ta fiche ';
    return heading + where + ' • ' + name + '\nTon ' + (profile.tone ?? 'habituel') + ' · réponses ' +
      (profile.length === 'courte' ? 'courtes' : profile.length === 'détaillée' ? 'détaillées' : 'selon la question') + '.\n' + help;
  });
}
