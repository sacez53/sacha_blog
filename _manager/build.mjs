import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isPublicationDue, readingMinutes } from './publication.mjs';
import { readKey, readScheduled, readScheduledMedia } from './schedule.mjs';

export const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const publicPages = ['index.html', 'articles.html', 'article.html', 'a-propos.html', '404.html'];
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/i;
const parse = bytes => JSON.parse(bytes.toString('utf8').replace(/^﻿/, ''));

/** Une image est publique seulement si un fichier public la cite. */
export function imageReferenced(relative, texts) {
  const variants = [...new Set([relative, encodeURI(relative)])];
  return texts.some(text => variants.some(variant => text.includes(variant)));
}

// Articles publics à cette date : catalogue en clair et articles programmés arrivés à échéance.
function publicContent(root, now) {
  const catalog = parse(fs.readFileSync(path.join(root, 'data/articles.json')));
  const entries = [], articles = new Map();
  for (const article of catalog) {
    if (!slugPattern.test(article.slug)) throw new Error('Adresse invalide dans le catalogue.');
    const raw = fs.readFileSync(path.join(root, `data/articles/${article.slug}.json`)), content = parse(raw);
    if (isPublicationDue(article, now) && isPublicationDue(content, now)) { entries.push({ ...article, readingMinutes: readingMinutes(content.content) }); articles.set(article.slug, raw); }
  }
  const key = readKey(root);
  const { articles: scheduled, locked } = readScheduled(root, key);
  if (locked) console.warn(`::warning::${locked} article(s) programmé(s) illisible(s). Ajoutez le secret BLOG_SCHEDULE_KEY dans GitHub (Settings › Secrets and variables › Actions).`);
  for (const { article, plaintext } of scheduled) {
    if (articles.has(article.slug) || !isPublicationDue(article, now)) continue;
    const { content, ...entry } = article;
    entries.push({ ...entry, readingMinutes: readingMinutes(content) }); articles.set(article.slug, plaintext);
  }
  entries.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const featured = entries.filter(article => article.featured || article.important).sort((a,b) => (Date.parse(b.publishAt || b.date) || 0) - (Date.parse(a.publishAt || a.date) || 0))[0];
  return {
    catalog: entries.map(article => featured ? { ...article, featured: article.slug === featured.slug, important: article.slug === featured.slug } : article),
    articles, key, hasScheduled: scheduled.some(({ article }) => isPublicationDue(article, now))
  };
}

export function publishedCatalog(root, now = Date.now()) {
  return publicContent(root, now).catalog;
}

function collect(root, now) {
  const { catalog, articles, key, hasScheduled } = publicContent(root, now);
  const read = relative => fs.readFileSync(path.join(root, relative));
  const files = publicPages.map(page => [page, read(page)]);
  files.push(['data/articles.json', Buffer.from(JSON.stringify(catalog, null, 2) + '\n')], ['data/site.json', read('data/site.json')]);
  for (const article of catalog) files.push([`data/articles/${article.slug}.json`, articles.get(article.slug)]);
  const walked = [];
  function walk(relative) {
    for (const entry of fs.readdirSync(path.join(root, relative), { withFileTypes: true })) {
      if (entry.isSymbolicLink()) throw new Error('Un lien vers un autre dossier ne peut pas être exporté.');
      if (entry.name.startsWith('.') || entry.name.endsWith('.tmp')) continue;
      if (entry.isDirectory()) walk(`${relative}/${entry.name}`);
      else walked.push(`${relative}/${entry.name}`);
    }
  }
  walk('assets');
  walk('components');
  const isImage = relative => relative.startsWith('assets/images/');
  const texts = [...files, ...walked.filter(relative => !isImage(relative) && /\.(?:html|css|js|json)$/i.test(relative)).map(relative => [relative, read(relative)])]
    .map(([, bytes]) => bytes.toString('utf8'));
  // Les photos inutilisées ou réservées aux brouillons ne sont pas mises en ligne.
  for (const relative of walked) if (!isImage(relative) || imageReferenced(relative, texts)) files.push([relative, read(relative)]);
  if (hasScheduled) {
    const present = new Set(walked);
    for (const [relative, bytes] of readScheduledMedia(root, key)) {
      if (!present.has(relative) && /^assets\/images\/[^?#]+$/.test(relative) && !relative.split('/').includes('..') && imageReferenced(relative, texts)) files.push([relative, bytes]);
    }
  }
  return { catalog, files };
}

export function publicFiles(root, now = Date.now()) {
  return collect(root, now).files.map(([relative]) => relative);
}

const html = value => String(value || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function siteFiles(root, now = Date.now()) {
  const { catalog, files } = collect(root, now);
  const template = fs.readFileSync(path.join(root, 'article.html'), 'utf8');
  if (!/<head(?:\s[^>]*)?>/i.test(template)) throw new Error('La page article.html ne contient pas de balise head.');
  const settings = JSON.parse(fs.readFileSync(path.join(root, 'data/site.json'), 'utf8').replace(/^\uFEFF/, ''));
  let base;
  try {
    base = new URL(settings.siteUrl || 'https://sacez53.github.io/sachaphoto_blog/');
    if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash) throw new Error();
  } catch { throw new Error('Adresse publique du blog invalide dans les réglages.'); }
  if (!base.pathname.endsWith('/')) base.pathname += '/';
  for (const article of catalog) {
    const share = new URL(`partage/${encodeURIComponent(article.slug)}/`, base).href;
    const destination = new URL(`article.html?slug=${encodeURIComponent(article.slug)}`, base).href;
    const image = typeof article.image === 'string' && /^assets\/images\/[^?#]+$/i.test(article.image) ? new URL(article.image, base).href : '';
    const title = html(article.title), description = html(article.excerpt), target = html(destination);
    const metadata = `<base href="../../"><meta property="og:type" content="article"><meta property="og:title" content="${title}"><meta property="og:description" content="${description}"><meta property="og:url" content="${html(share)}">${image ? `<meta property="og:image" content="${html(image)}">` : ''}<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}"><meta name="twitter:title" content="${title}"><meta name="twitter:description" content="${description}">${image ? `<meta name="twitter:image" content="${html(image)}">` : ''}<link rel="canonical" href="${target}">`;
    // Remplacements par fonction : un « $ » dans un titre reste un caractère ordinaire.
    const page = template
      .replace(/<head(?:\s[^>]*)?>/i, match => `${match}\n${metadata}`)
      .replace(/<title>[^<]*<\/title>/i, () => `<title>${title} — Blog</title>`)
      .replace(/<meta\s+name="description"\s+content="[^"]*"\s*\/?\s*>/i, () => `<meta name="description" content="${description}">`)
      // Avec <base>, une ancre seule viserait l'accueil au lieu de cette page.
      .replace(/href="#main-content"/g, () => `href="partage/${article.slug}/#main-content"`);
    files.push([`partage/${article.slug}/index.html`, Buffer.from(page)]);
  }
  // GitHub Pages affiche 404.html à n'importe quelle adresse manquante, même dans un sous-dossier :
  // <base> fait pointer ses liens et ses scripts vers la racine du blog.
  const notFound = files.find(([relative]) => relative === '404.html');
  if (notFound) notFound[1] = Buffer.from(notFound[1].toString('utf8').replace(/<head(?:\s[^>]*)?>/i, match => `${match}\n  <base href="${html(base.pathname)}">`));
  versionAssets(files);
  return files;
}

const fingerprint = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 10);

/**
 * Ajoute « ?v=empreinte » aux styles, scripts et composants cités par les pages exportées.
 * L'adresse change avec le contenu : après une mise en ligne, les navigateurs chargent la nouvelle version.
 */
export function versionAssets(files) {
  const byPath = new Map(files.map(entry => [entry[0], entry]));
  const main = byPath.get('assets/js/main.js');
  if (main) {
    main[1] = Buffer.from(main[1].toString('utf8').replace(/'(components\/(?:header|footer)\.html)'/g, (match, relative) =>
      byPath.has(relative) ? `'${relative}?v=${fingerprint(byPath.get(relative)[1])}'` : match));
  }
  const reference = /(\s(?:href|src)=")((?:\.\/)?(assets\/(?:css|js)\/[^"?#]+\.(?:css|js)))"/gi;
  for (const entry of files) {
    if (!entry[0].endsWith('.html') || entry[0].startsWith('components/')) continue;
    entry[1] = Buffer.from(entry[1].toString('utf8').replace(reference, (match, attribute, address, relative) =>
      byPath.has(relative) ? `${attribute}${address}?v=${fingerprint(byPath.get(relative)[1])}"` : match));
  }
  return files;
}

export function build(root = projectRoot, now = Date.now()) {
  const output = path.resolve(root, 'dist');
  if (path.dirname(output) !== path.resolve(root) || (fs.existsSync(output) && fs.lstatSync(output).isSymbolicLink())) throw new Error('Dossier d’export invalide.');
  const files = siteFiles(root, now);
  // Vérifier les sources avant de remplacer le précédent export.
  const sources = files;
  fs.rmSync(output, { recursive: true, force: true });
  for (const [relative, value] of sources) {
    const destination = path.join(output, relative);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, value);
  }
  fs.writeFileSync(path.join(output, '.nojekyll'), '');
  return { directory: output, files: sources.length + 1 };
}

// ZIP sans compression : les photos sont déjà compressées.
export function zipSite(root, now = Date.now()) {
  const chunks = [], directory = [];
  let offset = 0;
  const table = Array.from({ length: 256 }, (_, n) => {
    for (let i = 0; i < 8; i++) n = (n & 1) ? (0xedb88320 ^ (n >>> 1)) : n >>> 1;
    return n >>> 0;
  });
  for (const [relative, data] of [...siteFiles(root, now), ['.nojekyll', Buffer.alloc(0)]]) {
    const name = Buffer.from(relative);
    let crc = 0xffffffff;
    for (const byte of data) crc = table[(crc ^ byte) & 255] ^ (crc >>> 8);
    crc = (crc ^ 0xffffffff) >>> 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x800, 6);
    local.writeUInt16LE(33, 12); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x800, 8); central.writeUInt16LE(33, 14); central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(name.length, 28); central.writeUInt32LE(offset, 42);
    chunks.push(local, name, data); directory.push(central, name); offset += local.length + name.length + data.length;
  }
  const central = Buffer.concat(directory), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(directory.length / 2, 8); end.writeUInt16LE(directory.length / 2, 10);
  end.writeUInt32LE(central.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, central, end]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const result = build();
  console.log(`${result.files} fichiers exportés dans ${result.directory}`);
}
