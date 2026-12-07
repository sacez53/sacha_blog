// Articles programmés chiffrés : leur contenu et leurs photos privées restent illisibles
// dans le dépôt public jusqu'à leur publication. La clé reste sur l'ordinateur
// (.blog-manager/schedule.key) et dans le secret GitHub BLOG_SCHEDULE_KEY.
import fs from 'node:fs';
import path from 'node:path';
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';

export const scheduledFolder = 'data/scheduled';
export const scheduledMediaFolder = 'data/scheduled/media';
export const keyFile = '.blog-manager/schedule.key';
const MAGIC = Buffer.from('SPB1');
const keyPattern = /^[a-f0-9]{64}$/i;

export class ScheduleKeyError extends Error {}

/** Lit la clé : secret GitHub d'abord, puis fichier local. Avec create, la crée si elle manque. */
export function readKey(root, { create = false } = {}) {
  const fromEnv = process.env.BLOG_SCHEDULE_KEY?.trim();
  if (fromEnv) {
    if (!keyPattern.test(fromEnv)) throw new ScheduleKeyError('Le secret BLOG_SCHEDULE_KEY doit contenir 64 caractères hexadécimaux.');
    return Buffer.from(fromEnv, 'hex');
  }
  const file = path.join(root, keyFile);
  try {
    const value = fs.readFileSync(file, 'utf8').trim();
    if (!keyPattern.test(value)) throw new ScheduleKeyError(`La clé ${keyFile} est invalide. Remettez la clé enregistrée dans GitHub.`);
    return Buffer.from(value, 'hex');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (!create) return null;
  const key = randomBytes(32);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${key.toString('hex')}\n`, { flag: 'wx' });
  return key;
}

export function encrypt(key, plaintext) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), body]);
}

export function decrypt(key, data) {
  if (!key || data.length < 32 || !data.subarray(0, 4).equals(MAGIC)) throw new ScheduleKeyError('Fichier programmé illisible.');
  const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(4, 16));
  decipher.setAuthTag(data.subarray(16, 32));
  try { return Buffer.concat([decipher.update(data.subarray(32)), decipher.final()]); }
  catch { throw new ScheduleKeyError('Fichier programmé illisible avec cette clé.'); }
}

/** Nom de fichier opaque : ne révèle ni l'adresse de l'article ni le nom de la photo. */
export const opaqueName = (key, label) => createHmac('sha256', key).update(label).digest('hex').slice(0, 32);
export const articleName = (key, slug) => `${scheduledFolder}/${opaqueName(key, `article:${slug.toLowerCase()}`)}.enc`;
export const mediaName = (key, relative, sha) => `${scheduledMediaFolder}/${opaqueName(key, `media:${relative}:${sha}`)}.enc`;
export const scheduledArticlePattern = /^data\/scheduled\/[a-f0-9]{32}\.enc$/;

export function packMedia(relative, bytes) {
  const header = Buffer.from(JSON.stringify({ path: relative }));
  const length = Buffer.alloc(4); length.writeUInt32BE(header.length);
  return Buffer.concat([length, header, bytes]);
}
export function unpackMedia(data) {
  const length = data.readUInt32BE(0);
  return { path: JSON.parse(data.subarray(4, 4 + length).toString('utf8')).path, bytes: data.subarray(4 + length) };
}

function encryptedFiles(root, folder) {
  try { return fs.readdirSync(path.join(root, folder)).filter(name => /^[a-f0-9]{32}\.enc$/.test(name)).map(name => `${folder}/${name}`); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
}

/** Articles programmés lisibles avec la clé ; « locked » compte ceux qui ne le sont pas. */
export function readScheduled(root, key = readKey(root)) {
  const articles = [];
  let locked = 0;
  for (const file of encryptedFiles(root, scheduledFolder)) {
    const raw = fs.readFileSync(path.join(root, file));
    try {
      const plaintext = decrypt(key, raw);
      const article = JSON.parse(plaintext.toString('utf8'));
      if (typeof article.slug !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(article.slug) || articleName(key, article.slug) !== file) throw new ScheduleKeyError();
      articles.push({ file, raw, plaintext, article });
    } catch { locked++; }
  }
  return { articles, locked };
}

/** Photos privées chiffrées, indexées par leur chemin dans assets/images. */
export function readScheduledMedia(root, key = readKey(root)) {
  const media = new Map();
  if (!key) return media;
  for (const file of encryptedFiles(root, scheduledMediaFolder)) {
    try { const { path: relative, bytes } = unpackMedia(decrypt(key, fs.readFileSync(path.join(root, file)))); media.set(relative, bytes); }
    catch {}
  }
  return media;
}

export const listScheduledMedia = root => encryptedFiles(root, scheduledMediaFolder);
