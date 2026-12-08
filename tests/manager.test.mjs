import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { createStore } from '../_manager/store.mjs';
import { startServer } from '../_manager/server.mjs';
import { build, publicFiles, publishedCatalog, zipSite, projectRoot, versionAssets } from '../_manager/build.mjs';
import { needsDeploy } from '../_manager/needs-deploy.mjs';
import { checkSite } from '../_manager/check.mjs';
import { isPublicationDue } from '../_manager/publication.mjs';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/2uoAAAAASUVORK5CYII=', 'base64');
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sachaphoto-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (name, value) => { fs.mkdirSync(path.dirname(path.join(root,name)), { recursive:true }); fs.writeFileSync(path.join(root,name),value); };
  for (const page of ['index.html','article.html','articles.html','a-propos.html','404.html']) write(page,'<!doctype html><html lang="fr"><title>Test</title></html>');
  write('article.html','<!doctype html><html lang="fr"><head><title>Test</title><meta name="description" content="Test"></head><body>Article</body></html>');
  write('components/header.html','<header>Test</header>'); write('components/footer.html','<footer>Test</footer>');
  write('assets/css/style.css','body { color: black; }');
  write('assets/images/test.png',png);
  write('data/articles.json','[]');
  write('data/site.json',JSON.stringify({ title:'Blog', description:'Description', author:'Auteur', role:'Photographe', bio:'Texte', avatar:'assets/images/test.png', favicon:'assets/images/test.png', footer:'Texte', email:'',instagram:'',github:'' }));
  write('_manager/public/index.html','<!doctype html><title>Gestionnaire</title>');
  return { root, store:createStore(root), write };
}
const article = (overrides = {}) => ({ slug:'un-article', title:'Un article', author:'Sacha', date:'2026-11-13T12:00', excerpt:'Un résumé', image:'assets/images/test.png', featured:false, status:'draft', content:[
  { type:'heading',level:2,text:'Titre de section' }, { type:'paragraph',text:'Texte avec **gras**.',format:'markdown' },
  { type:'heading',level:3,text:'Sous-titre' }, { type:'image',src:'assets/images/test.png',alt:'Image de test',caption:'Légende' },
  { type:'list',items:['Premier','Second'],ordered:true }, { type:'quote',text:'Une citation',author:'Auteur' }
], ...overrides });

test('la médiathèque ne relit pas les photos inchangées et actualise leurs utilisations', t => {
  const { root, store, write } = fixture(t);
  write('assets/images/autre.png', png);
  const readFile = fs.readFileSync;
  let photoReads = 0, htmlReads = 0;
  t.mock.method(fs, 'readFileSync', function (file, ...args) {
    const name = String(file);
    if (name.startsWith(root) && /\.(?:png|html)$/.test(name)) {
      if (name.endsWith('.png')) photoReads++; else htmlReads++;
    }
    return readFile.call(this, file, ...args);
  });
  const initial = store.listMedia();
  assert.equal(photoReads, 2); assert.ok(htmlReads <= 6);
  photoReads = 0; htmlReads = 0;
  assert.deepEqual(store.listMedia(), initial);
  assert.equal(photoReads, 0); assert.ok(htmlReads <= 6);
  const saved = store.saveArticle(article());
  assert.ok(store.listMedia().find(item => item.name === 'test.png').usedBy.includes('Un article (brouillon)'));
  store.deleteArticle(saved.slug, saved.revision);
  assert.deepEqual(store.listMedia().find(item => item.name === 'test.png').usedBy, ['Portrait de l’auteur', 'Icône du blog']);
});

test('le cache des photos détecte les modifications externes et les remplacements', t => {
  const { root, store, write } = fixture(t);
  const relative = 'assets/images/libre.png';
  write(relative, png);
  const initial = store.listMedia().find(item => item.path === relative);
  const changed = Buffer.from(png); changed[changed.length - 1] ^= 1;
  write(relative, changed);
  fs.utimesSync(path.join(root, relative), new Date(), new Date('2020-01-01'));
  const external = store.listMedia().find(item => item.path === relative);
  assert.notEqual(external.revision, initial.revision);
  assert.throws(() => store.deleteMedia(relative, initial.revision), /changé/);
  const replaced = store.uploadMedia({ name: 'libre.png', replace: relative, revision: external.revision, data: png.toString('base64') });
  assert.equal(store.listMedia().find(item => item.path === relative).revision, replaced.revision);
  store.deleteMedia(relative, replaced.revision);
  assert.ok(!store.listMedia().some(item => item.path === relative));
});

test('les fichiers locaux inchangés sont revalidés sans être renvoyés', async t => {
  const { root, write } = fixture(t), { server, url } = await startServer({ root, port: 0 });
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = new URL(url).origin, asset = `${base}/assets/css/style.css`;
  const first = await fetch(asset), etag = first.headers.get('etag');
  assert.equal(first.status, 200); assert.ok(etag); await first.text();
  const cached = await fetch(asset, { headers: { 'If-None-Match': etag } });
  assert.equal(cached.status, 304); assert.equal(await cached.text(), '');
  write('assets/css/style.css', 'body { color: blue; }');
  const updated = await fetch(asset, { headers: { 'If-None-Match': etag } });
  assert.equal(updated.status, 200); assert.notEqual(updated.headers.get('etag'), etag);
  assert.match(await updated.text(), /blue/);
  const data = await fetch(`${base}/api/media`, { headers: { 'If-None-Match': '*' } });
  assert.equal(data.status, 200); assert.equal(data.headers.get('cache-control'), 'no-store');
  assert.equal((await fetch(`${base}/.git/config`, { headers: { 'If-None-Match': '*' } })).status, 404);
});

test('un brouillon conserve les titres et reste hors du site public', t => {
  const { store,root } = fixture(t), saved = store.saveArticle(article());
  assert.equal(saved.status,'draft'); assert.equal(saved.content[0].level,2); assert.equal(saved.content[2].level,3);
  assert.deepEqual(store.catalog(),[]);
  assert.equal(fs.existsSync(path.join(root,'data/articles/un-article.json')),false);
  assert.equal(store.listArticles()[0].blocks,6);
  assert.ok(saved.revision);
});
test('publication, modification et retour au brouillon synchronisent les fichiers', t => {
  const { store,root } = fixture(t);
  const saved = store.saveArticle(article());
  const published = store.saveArticle({ ...saved,status:'published' },saved.slug);
  assert.equal(store.catalog()[0].slug,saved.slug);
  assert.equal(fs.existsSync(path.join(root,'.blog-manager/drafts/un-article.json')),false);
  const edited = store.saveArticle({ ...published,title:'Nouveau titre' },published.slug);
  assert.equal(store.catalog()[0].title,'Nouveau titre');
  store.saveArticle({ ...edited,status:'draft' },edited.slug);
  assert.deepEqual(store.catalog(),[]);
  assert.equal(fs.existsSync(path.join(root,'data/articles/un-article.json')),false);
});
test('mettre à la une un article retire le précédent de la une sans le supprimer', t => {
  const { store } = fixture(t);
  store.saveArticle(article({ status:'published',featured:true }));
  store.saveArticle(article({ slug:'second',status:'published',featured:true }));
  assert.equal(store.getArticle('un-article').featured,false);
  assert.equal(store.getArticle('second').featured,true);
  assert.equal(store.catalog().filter(a => a.important).length,1);
  assert.equal(store.catalog().length,2);
});
test('une édition périmée ou une adresse déjà utilisée ne remplace aucun article', t => {
  const { store } = fixture(t);
  const saved = store.saveArticle(article());
  store.saveArticle({ ...saved,title:'Version récente' },saved.slug);
  assert.throws(() => store.saveArticle({ ...saved,title:'Version ancienne' },saved.slug), /modifié ailleurs/);
  assert.throws(() => store.saveArticle(article({ slug:'UN-ARTICLE' })), /déjà utilisée/);
  assert.equal(store.getArticle(saved.slug).title,'Version récente');
});
test('les entrées invalides ne créent pas de fichiers', t => {
  const { store } = fixture(t);
  for (const bad of [{ slug:'../secret' },{title:''},{date:'hier'},{status:'unknown'}, { image:'https://example.org/a.png' },
    { content:[{type:'heading',level:1,text:'Titre'}] }, { content:[{type:'script',text:'alert(1)'}] }, { content:[{type:'image',src:'assets/images/missing.png',alt:'',caption:''}] }]) {
    assert.throws(() => store.saveArticle(article(bad)));
  }
  assert.equal(store.listArticles().length,0);
});
test('la suppression puis la restauration récupèrent un article et son catalogue', t => {
  const { store } = fixture(t);
  const saved = store.saveArticle(article({status:'published'}));
  store.deleteArticle(saved.slug,saved.revision);
  assert.equal(store.catalog().length,0);
  assert.throws(() => store.getArticle(saved.slug), /introuvable/);
  const operation = store.history().find(item => item.label.startsWith('Suppression'));
  store.restore(operation.id);
  assert.equal(store.getArticle(saved.slug).title,saved.title);
  assert.equal(store.catalog().length,1);
  assert.ok(store.history().some(item => item.label.startsWith('Restauration')));
});
test('une restauration ancienne ne peut pas écraser une édition récente', t => {
  const { store } = fixture(t);
  const saved = store.saveArticle(article({status:'published'})), creation = store.history()[0];
  store.saveArticle({...saved,title:'Version récente'},saved.slug);
  assert.equal(store.history().find(item => item.id === creation.id).canRestore,false);
  assert.throws(() => store.restore(creation.id), /fichiers ont changé/);
});
test('les imports homonymes reçoivent des noms distincts et le remplacement est récupérable', t => {
  const { store } = fixture(t);
  const first = store.uploadMedia({name:'Ma photo.png',data:png.toString('base64')});
  const second = store.uploadMedia({name:'Ma photo.png',data:png.toString('base64')});
  assert.equal(first.path,'assets/images/ma-photo.png'); assert.equal(second.path,'assets/images/ma-photo-2.png');
  const changed = Buffer.concat([png,Buffer.from('test')]);
  store.uploadMedia({name:'autre.png',data:changed.toString('base64'),replace:first.path,revision:first.revision});
  assert.deepEqual(store.bytes(first.path),changed);
  const backup = store.history().find(item => item.label.startsWith('Remplacement'));
  store.restore(backup.id);
  assert.deepEqual(store.bytes(first.path),png);
});
test('les images utilisées par un brouillon et les visuels du blog ne peuvent pas être supprimés', t => {
  const { store } = fixture(t);
  const imported = store.uploadMedia({name:'brouillon.png',data:png.toString('base64')});
  store.saveArticle(article({image:imported.path}));
  assert.throws(() => store.deleteMedia(imported.path,imported.revision), /utilisée/);
  const icon = store.listMedia().find(m => m.path.endsWith('test.png'));
  assert.throws(() => store.deleteMedia(icon.path,icon.revision), /utilisée/);
  assert.ok(store.listMedia().find(m => m.path === imported.path).usedBy.includes('Un article (brouillon)'));
});
test('une image désormais utilisée ne peut pas être retirée en annulant son import', t => {
  const { store } = fixture(t);
  const imported = store.uploadMedia({name:'nouvelle.png',data:png.toString('base64')}), backup = store.history()[0];
  store.saveArticle(article({image:imported.path}));
  assert.throws(() => store.restore(backup.id), /maintenant utilisée/);
});
test('suppression et récupération d’une image inutilisée', t => {
  const { store } = fixture(t);
  const imported = store.uploadMedia({name:'inutile.png',data:png.toString('base64')});
  store.deleteMedia(imported.path,imported.revision);
  assert.equal(store.bytes(imported.path),null);
  store.restore(store.history().find(m => m.label.startsWith('Suppression')).id);
  assert.deepEqual(store.bytes(imported.path),png);
});
test('les faux fichiers image et les SVG actifs sont refusés', t => {
  const { store } = fixture(t);
  for (const [name,source] of [['image.png','<script>bad</script>'], ['image.svg','<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'],
    ['image.svg','<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>'], ['image.html','<svg></svg>']]) {
    assert.throws(() => store.uploadMedia({name,data:Buffer.from(source).toString('base64')}));
  }
  const safe = store.uploadMedia({name:'icone.svg',data:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0h10v10z"/></svg>').toString('base64')});
  assert.ok(safe.path.endsWith('.svg'));
});
test('les réglages conservent les images choisies et détectent les éditions concurrentes', t => {
  const { store } = fixture(t), settings = store.getSettings();
  store.saveSettings({...settings,title:'Autre nom'});
  assert.equal(store.getSettings().title,'Autre nom');
  assert.throws(() => store.saveSettings(settings), /réglages ont changé/);
  assert.throws(() => store.saveSettings({...store.getSettings(),github:'javascript:alert(1)'}), /https/);
});
test('les sorties de dossier et les liens de fichiers sont refusés', t => {
  const { store,root } = fixture(t);
  for (const value of ['../package.json','assets/../data/site.json','C:/Windows/win.ini','assets\\images\\test.png']) assert.throws(() => store.file(value));
  try {
    fs.symlinkSync(path.join(root,'data'),path.join(root,'assets/images/linked'),'junction');
    assert.throws(() => store.file('assets/images/linked/site.json'), /liens/);
  } catch (error) { if (error.code !== 'EPERM') throw error; }
});
test('une erreur pendant l’écriture rétablit le catalogue et les articles', t => {
  const { store } = fixture(t);
  const saved = store.saveArticle(article({status:'published'}));
  const before = store.bytes('data/articles/un-article.json'), catalog = store.bytes('data/articles.json');
  const original = fs.renameSync;
  let injected = false;
  fs.renameSync = (source,target) => {
    if (!injected && target.endsWith(path.join('data','articles.json'))) { injected = true; throw new Error('Disque indisponible'); }
    return original(source,target);
  };
  try { assert.throws(() => store.saveArticle({...saved,title:'Modification interrompue'},saved.slug),/Disque/); }
  finally { fs.renameSync = original; }
  assert.deepEqual(store.bytes('data/articles/un-article.json'),before);
  assert.deepEqual(store.bytes('data/articles.json'),catalog);
});
test('une opération interrompue est récupérée au prochain lancement', t => {
  const { store,root,write } = fixture(t);
  const before = store.bytes('data/site.json'), id = '2026-11-13T12-00-00.000Z-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  write(`.blog-manager/backups/${id}/0.bin`,before);
  write(`.blog-manager/backups/${id}/manifest.json`,JSON.stringify({id,label:'Test',state:'pending',entries:[{path:'data/site.json',before:'0.bin',beforeHash:createHash('sha256').update(before).digest('hex'),afterHash:'incomplete'}]}));
  write('data/site.json','{"title":"Incomplet"}');
  const recovered = createStore(root);
  assert.equal(recovered.getSettings().title,'Blog');
  assert.equal(JSON.parse(fs.readFileSync(path.join(root,`.blog-manager/backups/${id}/manifest.json`))).state,'recovered');
});
test('export et archive contiennent seulement les fichiers publics, sans brouillons ni utilitaire', t => {
  const { store,root } = fixture(t);
  store.saveArticle(article({slug:'public',status:'published'}));
  store.saveArticle(article({slug:'secret'}));
  const result = build(root);
  assert.ok(result.files > 0);
  assert.ok(fs.existsSync(path.join(root,'dist/data/articles/public.json')));
  assert.equal(fs.existsSync(path.join(root,'dist/data/articles/secret.json')),false);
  assert.equal(fs.existsSync(path.join(root,'dist/_manager')),false);
  const zip = zipSite(root), names = [];
  let offset = 0;
  while (zip.readUInt32LE(offset) === 0x04034b50) {
    const length = zip.readUInt32LE(offset+18), nameLength = zip.readUInt16LE(offset+26), extra = zip.readUInt16LE(offset+28);
    names.push(zip.toString('utf8',offset+30,offset+30+nameLength));
    offset += 30+nameLength+extra+length;
  }
  assert.deepEqual(names,[...publicFiles(root),'partage/public/index.html','.nojekyll']);
  const share = fs.readFileSync(path.join(root,'dist/partage/public/index.html'),'utf8');
  assert.match(share, /property="og:title" content="Un article"/);
  assert.match(share, /property="og:image" content="https:\/\/sacez53\.github\.io\/sachaphoto_blog\/assets\/images\/test\.png"/);
  assert.match(share, /<base href="\.\.\/\.\.\/">/);
  assert.doesNotMatch(share, /http-equiv="refresh"/);
  assert.ok(!names.some(name => name.includes('secret') || name.includes('_manager') || name.includes('backups')));
});
test('une page de partage garde son titre et son lien d’évitement', t => {
  const { store, root } = fixture(t);
  fs.writeFileSync(path.join(root,'article.html'),'<!doctype html><html><head><title>Blog</title><meta name="description" content="x"></head><body><a href="#main-content">Aller</a></body></html>');
  store.saveArticle(article({slug:'prix',status:'published',title:"Tirage 100$' promo"}));
  build(root);
  const share = fs.readFileSync(path.join(root,'dist/partage/prix/index.html'),'utf8');
  assert.match(share, /<title>Tirage 100\$&#39; promo — Blog<\/title>/);
  assert.match(share, /href="partage\/prix\/#main-content"/);
});
test('un passage planifié ne déploie que si le catalogue en ligne diffère', async t => {
  const { store, root } = fixture(t);
  store.saveArticle(article({slug:'public',status:'published'}));
  const expected = publishedCatalog(root);
  const reply = body => async () => ({ ok:true, json:async () => body });
  assert.equal((await needsDeploy(root,'schedule',reply(expected))).deploy,false);
  assert.equal((await needsDeploy(root,'schedule',reply([]))).deploy,true);
  assert.equal((await needsDeploy(root,'schedule',async () => ({ ok:false, status:503 }))).deploy,true);
  assert.equal((await needsDeploy(root,'schedule',async () => { throw new Error('réseau'); })).deploy,true);
  assert.equal((await needsDeploy(root,'push',reply(expected))).deploy,true);
});
test('un article programmé reste hors du catalogue, des pages et du ZIP avant son échéance', t => {
  const { store, root } = fixture(t);
  const publishAt = '2035-06-12T12:00:00+02:00', due = Date.parse(publishAt);
  store.saveArticle(article({ slug: 'maintenant', status: 'published', featured: true }));
  const future = store.saveArticle(article({ slug: 'demain', status: 'published', publishAt, featured: true }));
  assert.equal(future.publishAt, publishAt);
  assert.equal(store.catalog().find(item => item.slug === 'maintenant').featured, true);
  assert.equal(isPublicationDue(future, due - 1), false); assert.equal(isPublicationDue(future, due), true);
  build(root, due - 1);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, 'dist/data/articles.json'))).map(item => item.slug), ['maintenant']);
  assert.equal(fs.existsSync(path.join(root, 'dist/data/articles/demain.json')), false);
  assert.equal(fs.existsSync(path.join(root, 'dist/partage/demain/index.html')), false);
  const zip = zipSite(root, due - 1);
  assert.equal(zip.includes(Buffer.from('data/articles/demain.json')), false);
  assert.equal(zip.includes(Buffer.from('partage/demain/index.html')), false);
  build(root, due);
  assert.ok(fs.existsSync(path.join(root, 'dist/data/articles/demain.json')));
  assert.ok(fs.existsSync(path.join(root, 'dist/partage/demain/index.html')));
  const catalog = JSON.parse(fs.readFileSync(path.join(root, 'dist/data/articles.json')));
  assert.equal(catalog.filter(item => item.featured).length, 1);
  assert.equal(catalog.find(item => item.featured).slug, 'demain');
  build(root, due - 1);
  assert.equal(fs.existsSync(path.join(root, 'dist/data/articles/demain.json')), false);
});

test('la programmation exige un fuseau horaire et un brouillon reste privé après son échéance', t => {
  const { store, root } = fixture(t);
  assert.throws(() => store.saveArticle(article({publishAt:'2035-06-12T12:00'})), /publication invalide/);
  assert.throws(() => store.saveArticle(article({publishAt:'invalide'})), /publication invalide/);
  store.saveArticle(article({publishAt:'2020-01-01T00:00:00Z'}));
  assert.ok(!publicFiles(root).some(name => name.includes('un-article')));
  assert.equal(isPublicationDue({publishAt:'2035-12-12T12:00:00+01:00'}, Date.parse('2035-12-12T11:00:00Z')), true);
});

test('les catégories et mots-clés restent dans l’article et le catalogue', t => {
  const {store} = fixture(t);
  const saved = store.saveArticle(article({status:'published',category:'Nature',tags:['forêt','oiseaux']}));
  assert.equal(saved.category,'Nature');
  assert.deepEqual(store.catalog()[0].tags,['forêt','oiseaux']);
  assert.throws(() => store.saveArticle(article({slug:'autre',tags:Array(21).fill('mot')})),/20 mots-clés/);
});
test('une galerie est enregistrée, protège ses images et reste récupérable', t => {
  const {store} = fixture(t);
  const image = store.uploadMedia({name:'galerie.png',data:png.toString('base64')});
  const saved = store.saveArticle(article({status:'published',content:[{type:'gallery',images:[{src:image.path,alt:'Un oiseau',caption:'Au matin'}]}]}));
  assert.deepEqual(store.getArticle(saved.slug).content[0].images,[{src:image.path,alt:'Un oiseau',caption:'Au matin'}]);
  assert.throws(() => store.deleteMedia(image.path,image.revision),/utilisée/);
  assert.throws(() => store.saveArticle(article({slug:'vide',content:[{type:'gallery',images:[]}]})), /entre 1 et 50/);
  store.deleteArticle(saved.slug,saved.revision);
  store.restore(store.history().find(item => item.label.startsWith('Suppression :')).id);
  assert.equal(store.getArticle(saved.slug).content[0].images[0].caption,'Au matin');
});
test('la vérification signale les descriptions manquantes et exclut les brouillons', t => {
  const {store} = fixture(t);
  store.saveArticle(article({status:'published',excerpt:'',image:'',content:[{type:'gallery',images:[{src:'assets/images/test.png',alt:'',caption:''}]},{type:'paragraph',text:'[site](https://example.org)',format:'markdown'}]}));
  store.saveArticle(article({slug:'brouillon',excerpt:'',image:''}));
  const report = checkSite(store);
  assert.equal(report.published,1); assert.equal(report.drafts,1); assert.equal(report.externalLinks,1);
  assert.ok(report.issues.some(issue => issue.detail.includes('résumé')));
  assert.ok(report.issues.some(issue => issue.detail.includes('couverture')));
  assert.ok(report.issues.some(issue => issue.detail.includes('lecteurs d’écran')));
  assert.ok(report.issues.every(issue => issue.slug !== 'brouillon'));
});
test('la photo de la page d’entrée est validée, signalée dans la médiathèque et publiée', t => {
  const { root, store, write } = fixture(t);
  write('assets/images/entree.png', png);
  const settings = store.getSettings();
  assert.equal(settings.welcomeText, 'Saisir l’instant, garder le souvenir.');
  assert.ok(!publicFiles(root).includes('assets/images/entree.png'));
  const saved = store.saveSettings({ ...settings, welcomeImage: 'assets/images/entree.png', welcomeText: 'Bienvenue' });
  assert.equal(saved.welcomeImage, 'assets/images/entree.png');
  assert.equal(saved.welcomeText, 'Bienvenue');
  assert.ok(store.listMedia().find(item => item.path === 'assets/images/entree.png').usedBy.includes('Page d’entrée'));
  assert.ok(publicFiles(root).includes('assets/images/entree.png'));
  assert.throws(() => store.saveSettings({ ...saved, welcomeImage: 'assets/images/absente.png' }), /médiathèque/);
  assert.equal(store.saveSettings({ ...saved, welcomeImage: '' }).welcomeImage, '');
});
test('la page À propos conserve ses valeurs après la modification des réglages', t => {
  const {store} = fixture(t);
  const settings = store.getSettings();
  const saved = store.saveSettings({...settings,aboutTitle:'Mon histoire',aboutIntro:'Premier paragraphe.\n\nDeuxième paragraphe.'});
  assert.equal(saved.aboutTitle,'Mon histoire');
  assert.equal(saved.aboutIntro,'Premier paragraphe.\n\nDeuxième paragraphe.');
  assert.throws(() => store.saveSettings({...saved,siteUrl:'javascript:alert(1)'}),/HTTPS/);
});
test('le serveur exige une session locale et masque ses fichiers privés', async t => {
  const { root } = fixture(t), {server,url} = await startServer({root,port:0});
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = new URL(url).origin;
  const session = await (await fetch(`${base}/api/session`)).json();
  assert.ok(session.token);
  const call = (route,headers={},method='POST',data={}) => fetch(`${base}${route}`,{method,headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(data)});
  assert.equal((await call('/api/articles',{},'POST',article())).status,403);
  assert.equal((await call('/api/articles',{'X-Blog-Token':session.token,Origin:'https://evil.invalid'},'POST',article())).status,403);
  assert.equal((await call('/api/articles',{'X-Blog-Token':session.token},'POST',article())).status,201);
  assert.equal((await fetch(`${base}/data/articles/un-article.json`)).status,404);
  for (const route of ['/.git/config','/.blog-manager/drafts/un-article.json','/_manager/server.mjs','/package.json','/assets/images/..%2f..%2f..%2fpackage.json']) assert.ok((await fetch(`${base}${route}`)).status >= 400);
  assert.equal((await fetch(`${base}/manager/`)).status,200);
  const wrongHost = await new Promise((resolve,reject) => {
    const request = http.request(`${base}/api/session`,{headers:{Host:'attacker.invalid'}},response => { resolve(response.statusCode); response.resume(); });
    request.on('error',reject); request.end();
  });
  assert.equal(wrongHost,403);
});
test('un catalogue illisible ne peut pas être remplacé par une liste vide', t => {
  const {store,write} = fixture(t);
  write('data/articles.json','{broken');
  assert.throws(() => store.saveArticle(article({status:'published'})), /JSON invalide/);
  assert.equal(store.bytes('data/articles/un-article.json'),null);
});

test('les albums persistent, partagent les photos et restent hors de l’export public', t => {
  const { store, root } = fixture(t), initial = store.getAlbums();
  assert.deepEqual(initial, { albums: [], revision: null });
  const saved = store.saveAlbums({ ...initial, albums: [
    { id: 'sortie', name: 'Sortie photo', images: ['assets/images/test.png', 'assets/images/test.png'] },
    { id: 'selection', name: 'Sélection', images: ['assets/images/test.png'] }
  ] });
  assert.equal(saved.albums[0].images.length, 1);
  assert.deepEqual(createStore(root).getAlbums(), saved);
  const renamed = store.saveAlbums({ ...saved, albums: saved.albums.map(album => ({ ...album, name: album.name + ' 2026' })) });
  store.saveAlbums({ ...renamed, albums: [renamed.albums[1]] });
  assert.ok(store.bytes('assets/images/test.png'));
  assert.ok(publicFiles(root).every(name => !name.includes('albums.json')));
  assert.ok(!zipSite(root).includes(Buffer.from('.blog-manager/albums.json')));
});

test('les albums refusent les éditions périmées et les références invalides', t => {
  const { store } = fixture(t), initial = store.getAlbums();
  store.saveAlbums({ ...initial, albums: [{ id: 'sortie', name: 'Sortie', images: [] }] });
  assert.throws(() => store.saveAlbums({ ...initial, albums: [] }), /albums ont changé/);
  const current = store.getAlbums();
  for (const albums of [
    [{ id: '../bad', name: 'Sortie', images: [] }], [{ id: 'sortie', name: ' ', images: [] }],
    [{ id: 'sortie', name: 'Sortie', images: ['assets/images/absente.png'] }],
    [{ id: 'sortie', name: 'Sortie', images: ['../secret.png'] }],
    [{ id: 'a', name: 'Sortie', images: [] }, { id: 'b', name: 'SORTIE', images: [] }],
    [{ id: 'a', name: 'A', images: [] }, { id: 'a', name: 'B', images: [] }]
  ]) assert.throws(() => store.saveAlbums({ ...current, albums }));
  assert.deepEqual(store.getAlbums(), current);
});

test('l’import dans un album est atomique et peut être annulé', t => {
  const { store } = fixture(t);
  store.saveAlbums({ ...store.getAlbums(), albums: [{ id: 'sortie', name: 'Sortie', images: [] }] });
  const imported = store.uploadMedia({ name: 'photo.png', data: png.toString('base64'), albumId: 'sortie' });
  assert.deepEqual(store.getAlbums().albums[0].images, [imported.path]);
  store.restore(store.history().find(item => item.label.startsWith('Import')).id);
  assert.deepEqual(store.getAlbums().albums[0].images, []);
  assert.equal(store.bytes(imported.path), null);
  assert.throws(() => store.uploadMedia({ name: 'absent.png', data: png.toString('base64'), albumId: 'absent' }), /n’existe plus/);
  assert.equal(store.bytes('assets/images/absent.png'), null);
});

test('supprimer et restaurer une photo restaure aussi ses appartenances aux albums', t => {
  const { store } = fixture(t), imported = store.uploadMedia({ name: 'photo.png', data: png.toString('base64') });
  store.saveAlbums({ ...store.getAlbums(), albums: [{ id: 'sortie', name: 'Sortie', images: [imported.path] }] });
  store.deleteMedia(imported.path, imported.revision);
  assert.deepEqual(store.getAlbums().albums[0].images, []);
  store.restore(store.history().find(item => item.label.startsWith('Suppression')).id);
  assert.deepEqual(store.getAlbums().albums[0].images, [imported.path]);
  assert.deepEqual(store.bytes(imported.path), png);
});

test('la restauration ne laisse pas un album avec une image supprimée', t => {
  const { store } = fixture(t), imported = store.uploadMedia({ name: 'photo.png', data: png.toString('base64') });
  const upload = store.history().find(item => item.label.startsWith('Import'));
  store.saveAlbums({ ...store.getAlbums(), albums: [{ id: 'sortie', name: 'Sortie', images: [imported.path] }] });
  assert.throws(() => store.restore(upload.id), /appartient maintenant à un album/);
  assert.ok(store.bytes(imported.path));
});

test('un fichier d’albums corrompu est conservé sans écrasement', t => {
  const { store, write } = fixture(t);
  for (const value of ['{broken', '{}', '[{"id":"a","name":"A","images":null}]']) {
    write('.blog-manager/albums.json', value);
    assert.throws(() => store.saveAlbums({ revision: null, albums: [] }));
    assert.equal(store.bytes('.blog-manager/albums.json').toString(), value);
  }
});

test('le serveur expose les albums avec protection de session et sert le créateur de carrousels', async t => {
  const { root, write } = fixture(t);
  write('_manager/public/carousel.js', fs.readFileSync(path.join(projectRoot, '_manager/public/carousel.js')));
  const { server, url } = await startServer({ root, port: 0 });
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = new URL(url).origin, { token } = await (await fetch(`${base}/api/session`)).json();
  const initial = await (await fetch(`${base}/api/albums`)).json();
  const body = JSON.stringify({ ...initial, albums: [{ id: 'sortie', name: 'Sortie', images: [] }] });
  assert.equal((await fetch(`${base}/api/albums`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body })).status, 403);
  const response = await fetch(`${base}/api/albums`, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Blog-Token': token }, body });
  assert.equal(response.status, 200); assert.equal((await response.json()).albums[0].name, 'Sortie');
  assert.equal((await fetch(`${base}/.blog-manager/albums.json`)).status, 404);
  const script = await fetch(`${base}/manager/carousel.js`);
  assert.equal(script.status, 200); assert.match(script.headers.get('content-type'), /javascript/);
});

function filesUnder(directory) {
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? filesUnder(path.join(directory, entry.name)) : [path.join(directory, entry.name)]);
}
test('un article programmé est chiffré dans le dépôt jusqu’à son échéance', t => {
  const { store, root, write } = fixture(t);
  write('assets/images/secret-photo.png', png);
  const publishAt = '2035-06-12T12:00:00+02:00', due = Date.parse(publishAt);
  const saved = store.saveArticle(article({ slug: 'surprise', title: 'Titre confidentiel', status: 'published', publishAt, image: 'assets/images/secret-photo.png' }));
  assert.equal(saved.status, 'published'); assert.equal(saved.title, 'Titre confidentiel');
  assert.deepEqual(store.catalog(), []);
  assert.equal(fs.existsSync(path.join(root, 'data/articles/surprise.json')), false);
  for (const name of filesUnder(path.join(root, 'data'))) {
    const content = fs.readFileSync(name);
    assert.ok(!content.includes('confidentiel') && !content.includes('surprise') && !content.includes('secret-photo'), name);
  }
  assert.equal(filesUnder(path.join(root, 'data/scheduled/media')).length, 1);
  assert.match(fs.readFileSync(path.join(root, 'assets/images/.gitignore'), 'utf8'), /^\/secret-photo\.png$/m);
  assert.deepEqual(store.listArticles().map(item => item.slug), ['surprise']);
  assert.ok(!publicFiles(root, due - 1).some(name => name.includes('secret-photo') || name.includes('surprise')));
  // GitHub n'a pas la photo ignorée : elle vient de sa copie chiffrée.
  fs.rmSync(path.join(root, 'assets/images/secret-photo.png'));
  build(root, due);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'dist/data/articles/surprise.json'))).title, 'Titre confidentiel');
  assert.deepEqual(fs.readFileSync(path.join(root, 'dist/assets/images/secret-photo.png')), png);
  assert.ok(fs.existsSync(path.join(root, 'dist/partage/surprise/index.html')));
  assert.ok(checkSite(store).issues.every(issue => issue.severity !== 'error'));
});
test('sans la clé, GitHub ignore les articles programmés ; le secret les publie', t => {
  const { store, root } = fixture(t);
  const publishAt = '2035-06-12T12:00:00+02:00', due = Date.parse(publishAt);
  store.saveArticle(article({ slug: 'plus-tard', status: 'published', publishAt }));
  const key = fs.readFileSync(path.join(root, '.blog-manager/schedule.key'), 'utf8').trim();
  fs.rmSync(path.join(root, '.blog-manager/schedule.key'));
  t.mock.method(console, 'warn', () => {});
  assert.deepEqual(publishedCatalog(root, due), []);
  assert.equal(store.scheduleStatus().locked, 1);
  const previous = process.env.BLOG_SCHEDULE_KEY;
  process.env.BLOG_SCHEDULE_KEY = key;
  t.after(() => { if (previous === undefined) delete process.env.BLOG_SCHEDULE_KEY; else process.env.BLOG_SCHEDULE_KEY = previous; });
  assert.deepEqual(publishedCatalog(root, due).map(item => item.slug), ['plus-tard']);
  process.env.BLOG_SCHEDULE_KEY = 'abc';
  assert.throws(() => publishedCatalog(root, due), /64 caractères/);
});
test('à l’échéance, le gestionnaire publie l’article en clair ; un retour en brouillon retire la copie chiffrée', t => {
  const { store, root } = fixture(t);
  const publishAt = '2035-06-12T12:00:00+02:00', due = Date.parse(publishAt);
  store.saveArticle(article({ slug: 'bientot', status: 'published', publishAt }));
  t.mock.method(Date, 'now', () => due + 1000);
  assert.deepEqual(store.syncSchedule(), ['bientot']);
  assert.deepEqual(store.catalog().map(item => item.slug), ['bientot']);
  assert.ok(fs.existsSync(path.join(root, 'data/articles/bientot.json')));
  assert.deepEqual(filesUnder(path.join(root, 'data/scheduled')), []);
  t.mock.restoreAll();
  const later = store.saveArticle(article({ slug: 'encore', status: 'published', publishAt }));
  store.saveArticle({ ...later, status: 'draft' }, 'encore');
  assert.deepEqual(filesUnder(path.join(root, 'data/scheduled')), []);
  assert.equal(store.getArticle('encore').status, 'draft');
});
test('une suppression puis une restauration d’article programmé restent chiffrées', t => {
  const { store, root } = fixture(t);
  const saved = store.saveArticle(article({ slug: 'cache', status: 'published', publishAt: '2035-06-12T12:00:00+02:00' }));
  store.deleteArticle('cache', saved.revision);
  assert.deepEqual(filesUnder(path.join(root, 'data/scheduled')), []);
  store.restore(store.history()[0].id);
  assert.equal(store.getArticle('cache').title, 'Un article');
  assert.equal(filesUnder(path.join(root, 'data/scheduled')).length, 1);
});
test('les photos inutilisées ou réservées aux brouillons ne sont pas exportées', t => {
  const { store, root, write } = fixture(t);
  write('assets/images/brouillon.png', png); write('assets/images/inutile.png', png);
  store.saveArticle(article({ slug: 'prive', image: 'assets/images/brouillon.png' }));
  const files = publicFiles(root);
  assert.ok(files.includes('assets/images/test.png'));
  assert.ok(!files.includes('assets/images/brouillon.png') && !files.includes('assets/images/inutile.png') && !files.includes('assets/images/.gitignore'));
  const ignore = fs.readFileSync(path.join(root, 'assets/images/.gitignore'), 'utf8');
  assert.match(ignore, /^\/brouillon\.png$/m); assert.match(ignore, /^\/inutile\.png$/m); assert.doesNotMatch(ignore, /test\.png/);
});
test('les anciennes sauvegardes sont purgées, les récentes conservées', t => {
  const { store } = fixture(t);
  for (let i = 0; i < 5; i++) store.saveArticle(article({ slug: `article-${i}` }));
  assert.equal(store.history().length, 5);
  assert.equal(store.pruneHistory(Date.now() + 40 * 86400000, { keep: 2 }), 3);
  assert.equal(store.history().length, 2);
  assert.equal(store.pruneHistory(Date.now(), { keep: 0 }), 0);
});
test('l’optimisation retire les métadonnées et crée les versions réduites', async t => {
  const { root } = fixture(t);
  const { optimizeImages } = await import('../_manager/optimize-images.mjs');
  const directory = path.join(root, 'site');
  fs.mkdirSync(path.join(directory, 'assets/images/reportage'), { recursive: true }); fs.mkdirSync(path.join(directory, 'data'));
  fs.writeFileSync(path.join(directory, 'data/site.json'), JSON.stringify({ avatar: 'assets/images/portrait.jpg' }));
  for (const name of ['portrait.jpg', 'reportage/photo.jpg', 'petite.png', 'icone.svg']) fs.writeFileSync(path.join(directory, 'assets/images', name), Buffer.from(`original ${name}`));
  // Faux sharp : photo 3000 × 2000 avec EXIF, petite image de 400 × 300 sans métadonnées.
  const fake = input => {
    const big = !input.includes('petite');
    let width = big ? 3000 : 400, height = big ? 2000 : 300;
    const pipeline = {
      metadata: async () => ({ width, height, orientation: 1, exif: big ? Buffer.from('exif') : undefined }),
      rotate: () => pipeline,
      resize: options => { const scale = Math.min(1, options.width / width, (options.height || Infinity) / height); width = Math.round(width * scale); height = Math.round(height * scale); return pipeline; },
      jpeg: () => pipeline, png: () => pipeline, webp: () => pipeline, avif: () => pipeline,
      toBuffer: async () => ({ data: Buffer.from(`web ${width}`.padEnd(big ? 1 : 500, '.')), info: { width, height } })
    };
    return pipeline;
  };
  const result = await optimizeImages(directory, fake);
  assert.equal(result.files, 3);
  const manifest = JSON.parse(fs.readFileSync(path.join(directory, 'data/images.json')));
  assert.deepEqual(manifest['assets/images/reportage/photo.jpg'], { width: 2048, height: 1365, variants: [480, 960, 1600].map(w => ({ src: `assets/images/@tailles/reportage/photo-${w}w.jpg`, width: w })) });
  assert.deepEqual(manifest['assets/images/portrait.jpg'], { width: 640, height: 427, variants: [] });
  assert.deepEqual(manifest['assets/images/petite.png'], { width: 400, height: 300, variants: [] });
  assert.equal(fs.readFileSync(path.join(directory, 'assets/images/petite.png'), 'utf8'), 'original petite.png');
  assert.equal(fs.readFileSync(path.join(directory, 'assets/images/reportage/photo.jpg'), 'utf8'), 'web 2048');
  assert.ok(fs.existsSync(path.join(directory, 'assets/images/@tailles/reportage/photo-480w.jpg')));
  assert.equal(manifest['assets/images/icone.svg'], undefined);
});
test('« Mettre en ligne » enregistre les fichiers puis les envoie sur le dépôt distant', async t => {
  const { execFileSync } = await import('node:child_process');
  const { publish, publishStatus } = await import('../_manager/publish.mjs');
  const { root, store } = fixture(t);
  const remote = fs.mkdtempSync(path.join(os.tmpdir(), 'sachaphoto-remote-'));
  t.after(() => fs.rmSync(remote, { recursive: true, force: true }));
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
  git(remote, 'init', '--quiet', '--bare', '--initial-branch=main');
  git(root, 'init', '--quiet', '--initial-branch=main');
  git(root, 'config', 'user.name', 'Test'); git(root, 'config', 'user.email', 'test@example.invalid'); git(root, 'config', 'core.autocrlf', 'false');
  fs.writeFileSync(path.join(root, '.gitignore'), '.blog-manager/\ndist/\n');
  git(root, 'add', '-A'); git(root, 'commit', '--quiet', '-m', 'Départ');
  git(root, 'remote', 'add', 'origin', remote); git(root, 'push', '--quiet', '-u', 'origin', 'main');
  assert.equal((await publish(root, {})).published, false);
  store.saveArticle(article({ slug: 'en-ligne', status: 'published' }));
  store.saveArticle(article({ slug: 'brouillon-local' }));
  const status = await publishStatus(root);
  assert.equal(status.branch, 'main');
  assert.ok(status.changes.some(change => change.label === 'Article « en-ligne »'));
  assert.ok(!status.changes.some(change => change.path.includes('.blog-manager')));
  await assert.rejects(publish(root, { checkSite: () => ({ issues: [{ severity: 'error' }] }) }), /erreur/);
  const result = await publish(root, { message: 'Nouvel article', checkSite: () => checkSite(store) });
  assert.equal(result.published, true); assert.equal(result.deploys, true);
  assert.equal(git(remote, 'log', '-1', '--format=%s', 'main').trim(), 'Nouvel article');
  assert.match(git(remote, 'show', '--stat', 'main'), /data\/articles\/en-ligne\.json/);
  assert.equal((await publishStatus(root)).changes.length, 0);
});
test('la page 404 est exportée avec une base vers la racine du blog', t => {
  const { store, root, write } = fixture(t);
  write('404.html', '<!doctype html><html lang="fr"><head><title>Introuvable</title></head><body></body></html>');
  store.saveArticle(article({ slug: 'public', status: 'published' }));
  build(root);
  assert.match(fs.readFileSync(path.join(root, 'dist/404.html'), 'utf8'), /<base href="\/sachaphoto_blog\/">/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'dist/data/articles.json')))[0].readingMinutes, 1);
});

test('l’export ajoute une version aux styles, scripts et composants', () => {
  const files = [
    ['index.html', Buffer.from('<link rel="stylesheet" href="./assets/css/style.css"><script src="assets/js/main.js"></script><script src="assets/js/absent.js"></script><a href="assets/images/a.png">')],
    ['components/header.html', Buffer.from('<nav>v1</nav>')],
    ['components/footer.html', Buffer.from('<footer></footer>')],
    ['assets/css/style.css', Buffer.from('body{}')],
    ['assets/js/main.js', Buffer.from("load('.site-header', 'components/header.html');")]
  ];
  const page = () => files[0][1].toString('utf8');
  versionAssets(files);
  assert.match(page(), /href="\.\/assets\/css\/style\.css\?v=[0-9a-f]{10}"/);
  assert.match(page(), /src="assets\/js\/main\.js\?v=[0-9a-f]{10}"/);
  assert.match(page(), /src="assets\/js\/absent\.js"/);
  assert.match(page(), /href="assets\/images\/a\.png"/);
  assert.match(files[4][1].toString('utf8'), /'components\/header\.html\?v=[0-9a-f]{10}'/);
  assert.equal(files[1][1].toString('utf8'), '<nav>v1</nav>');
});
