// Remplace les images de dist/ par des versions web. Les originaux du projet ne sont pas modifiés.
// Les noms de fichiers restent identiques : aucune adresse d'image ne change.
// Des versions réduites (dossier @tailles) et data/images.json permettent au navigateur
// de charger la taille adaptée à l'écran et de réserver la place de chaque photo.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const MAX_PHOTO = 2048;
const MAX_AVATAR = 640;
const VARIANT_WIDTHS = [480, 960, 1600];
// « @ » est refusé dans les noms de la médiathèque : aucune photo ne peut être écrasée.
export const VARIANT_FOLDER = '@tailles';
const encoders = {
  '.jpg': image => image.jpeg({ quality: 82, mozjpeg: true }),
  '.jpeg': image => image.jpeg({ quality: 82, mozjpeg: true }),
  '.png': image => image.png({ palette: true, quality: 90, effort: 10 }),
  '.webp': image => image.webp({ quality: 82 }),
  '.avif': image => image.avif({ quality: 60 }),
};

function walk(directory, relative = '') {
  return fs.readdirSync(path.join(directory, relative), { withFileTypes: true }).flatMap(entry => {
    const child = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink() || entry.name === VARIANT_FOLDER) return [];
    return entry.isDirectory() ? walk(directory, child) : [child];
  });
}

export async function optimizeImages(directory, sharp) {
  const settings = JSON.parse(fs.readFileSync(path.join(directory, 'data/site.json'), 'utf8').replace(/^﻿/, ''));
  const avatar = settings.avatar || 'assets/images/author-avatar.jpg';
  const images = path.join(directory, 'assets/images');
  const result = { files: 0, before: 0, after: 0, variants: 0 };
  const manifest = {};
  for (const name of walk(images)) {
    const extension = path.extname(name).toLowerCase();
    const encode = encoders[extension];
    if (!encode) continue;
    const relative = `assets/images/${name}`;
    const file = path.join(images, name);
    const input = fs.readFileSync(file);
    const limit = relative === avatar ? MAX_AVATAR : MAX_PHOTO;
    const metadata = await sharp(input, { failOn: 'none' }).metadata();
    // rotate() applique l'orientation EXIF avant le retrait des métadonnées.
    const resized = sharp(input, { failOn: 'none' }).rotate().resize({ width: limit, height: limit, fit: 'inside', withoutEnlargement: true });
    const { data: output, info } = await encode(resized).toBuffer({ resolveWithObject: true });
    const mustShrink = Math.max(metadata.width, metadata.height) > limit;
    // L'original n'est gardé que s'il est plus léger et ne contient aucune métadonnée (auteur, appareil, GPS).
    const hasMetadata = Boolean(metadata.exif || metadata.xmp || metadata.iptc);
    const kept = mustShrink || hasMetadata || output.length < input.length ? output : input;
    if (kept !== input) fs.writeFileSync(file, kept);
    result.files++; result.before += input.length; result.after += kept.length;
    const turned = (metadata.orientation || 1) >= 5;
    const width = kept === output ? info.width : turned ? metadata.height : metadata.width;
    const height = kept === output ? info.height : turned ? metadata.width : metadata.height;
    const entry = { width, height, variants: [] };
    if (relative !== avatar) {
      for (const variantWidth of VARIANT_WIDTHS.filter(value => value < width)) {
        const variant = `assets/images/${VARIANT_FOLDER}/${name.slice(0, -extension.length)}-${variantWidth}w${extension}`;
        const image = sharp(input, { failOn: 'none' }).rotate().resize({ width: variantWidth, withoutEnlargement: true });
        const { data } = await encode(image).toBuffer({ resolveWithObject: true });
        fs.mkdirSync(path.dirname(path.join(directory, variant)), { recursive: true });
        fs.writeFileSync(path.join(directory, variant), data);
        entry.variants.push({ src: variant, width: variantWidth });
        result.variants++;
      }
    }
    manifest[relative] = entry;
  }
  fs.writeFileSync(path.join(directory, 'data/images.json'), JSON.stringify(manifest, null, 2) + '\n');
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const { default: sharp } = await import('sharp');
  const directory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
  const { files, before, after, variants } = await optimizeImages(directory, sharp);
  const mb = value => (value / 1024 / 1024).toFixed(1);
  console.log(`${files} images optimisées : ${mb(before)} Mo → ${mb(after)} Mo, ${variants} versions réduites`);
}
