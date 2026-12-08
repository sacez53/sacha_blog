'use strict';

const $ = (selector, scope = document) => scope.querySelector(selector);
const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)];
const esc = escapeHTML;
const state = { token: '', root: '', articles: [], media: [], settings: {}, editor: null, original: null,
  dirty: false, route: '', filter: 'all', search: '', mediaFilter: 'all', mediaSearch: '', picker: null, selectedMedia: null, saving: false,
  albums: { albums: [], revision: null }, mediaAlbum: 'all', mediaSelection: new Set() };
const workspace = $('#workspace'), modal = $('#modal');
let dialogResolve = null, toastTimer, draftTimer, routeVersion = 0;
let storyState = null, storyVersion = 0;
let carouselState = null, carouselVersion = 0, carouselExporting = false, carouselTimer;
const MEDIA_BATCH = 48;
let mediaLimit = MEDIA_BATCH, pickerLimit = MEDIA_BATCH;
const carouselImages = new Map();
const formatSize = size => size >= 1048576 ? `${(size / 1048576).toFixed(1)} Mo` : `${Math.max(1, Math.round(size / 1024))} Ko`;
const localDate = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const localDateValue = value => { if (!value) return ''; const d = new Date(value); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0,16); };
const scheduledArticle = article => article.status === 'published' && !!article.publishAt && Date.parse(article.publishAt) > Date.now();
function publicationFields(article) {
  return `<label class="fieldset py-1"><span class="fieldset-legend">Publication à partir du</span><input id="publication-date" class="input w-full" type="datetime-local" data-field="publishAt" value="${esc(localDateValue(article.publishAt))}" aria-describedby="publication-hint"></label><p class="text-xs text-base-content/60 leading-relaxed" id="publication-hint"></p>`;
}
function updatePublicationHint() {
  const article = state.editor, hint = $('#publication-hint');
  if (!article || !hint) return;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  hint.textContent = article.status === 'draft' ? `Brouillon privé. Passez sur « Dans le blog » pour activer la publication. Heure : ${zone}.` :
    article.publishAt ? `Publication à partir du ${formatDate(article.publishAt)} (${zone}). Après envoi sur GitHub, le site est actualisé environ toutes les 15 minutes ; un retard est possible.` :
    `Sans date : publication au prochain déploiement. Heure : ${zone}. La date de l’article reste indépendante.`;
}
const slugify = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 100).replace(/-$/, '');
const imageURL = value => '/' + value.split('/').map(encodeURIComponent).join('/');
const iconPaths = {
  articles: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/>',
  media: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
  settings: '<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  grip: '<circle cx="9" cy="6" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="18" r="1"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  save: '<path d="M5 3h11l3 3v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M7 3v5h8M7 21v-7h10v7"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  check: '<path d="m20 6-11 11-5-5"/>',
  cloud: '<path d="M17.5 19H7a5 5 0 1 1 .9-9.9A6 6 0 0 1 19 11a4 4 0 0 1-1.5 8z"/><path d="m9 15 3-3 3 3M12 12v7"/>',
  power: '<path d="M12 2v10M18.4 6.6a9 9 0 1 1-12.8 0"/>',
  arrowLeft: '<path d="M19 12H5M12 19l-7-7 7-7"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
  gallery: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  text: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  heading: '<path d="M6 4v16M18 4v16M6 12h12"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
  quote: '<path d="M7 7h4v4c0 3-2 5-4 6M15 7h4v4c0 3-2 5-4 6"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>',
  check2: '<path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  restore: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>'
};

function icon(name, className = 'size-4') {
  return `<svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name] || ''}</svg>`;
}
const BUTTON_STYLES = { '': 'btn', primary: 'btn btn-primary', small: 'btn btn-sm', danger: 'btn btn-error btn-soft', 'text-button': 'btn btn-ghost btn-sm font-normal text-base-content/70' };
const button = (action, label, extra = '', style = '') => `<button type="button" data-action="${action}" ${extra} class="${BUTTON_STYLES[style] ?? style}">${label}</button>`;
const iconButton = (action, name, label, extra = '', style = 'btn btn-ghost btn-xs btn-square') => button(action, icon(name), `${extra} aria-label="${label}" title="${label}"`, style);
const hint = (text, attrs = '') => `<p class="text-xs text-base-content/60 leading-relaxed" ${attrs}>${text}</p>`;
const field = (label, control) => `<label class="fieldset py-1"><span class="fieldset-legend">${label}</span>${control}</label>`;
const panel = (title, body, attrs = '') => `<section class="card bg-base-100 border border-base-300" ${attrs}><div class="card-body gap-1.5 p-5">${title ? `<h2 class="card-title text-base mb-1" ${attrs.includes('aria-labelledby') ? `id="${attrs.match(/aria-labelledby="([^"]+)"/)[1]}"` : ''}>${title}</h2>` : ''}${body}</div></section>`;
const emptyState = (title, text = '', actions = '', tag = 'h2') => `<div class="card bg-base-100 border border-dashed border-base-300"><div class="card-body items-center text-center py-14"><${tag} class="text-lg font-semibold">${title}</${tag}>${text ? `<p class="text-base-content/65 max-w-md leading-relaxed">${text}</p>` : ''}${actions ? `<div class="card-actions mt-3">${actions}</div>` : ''}</div></div>`;
const loadingState = () => '<div class="grid place-items-center py-24"><span class="loading loading-spinner loading-lg text-primary"></span><span class="sr-only">Chargement…</span></div>';
const tabs = (action, current, entries, label) => `<div role="group" aria-label="${label}" class="tabs tabs-box tabs-sm bg-base-100 border border-base-300">${entries.map(([value, text]) => `<button type="button" class="tab ${current === value ? 'tab-active' : ''}" data-action="${action}" data-value="${value}" aria-pressed="${current === value}">${text}</button>`).join('')}</div>`;
const searchField = (id, label, value = '') => `<label class="input w-full sm:w-72">${icon('search', 'size-4 opacity-50')}<span class="sr-only">${label}</span><input id="${id}" type="search" placeholder="${label}…" value="${esc(value)}"></label>`;
const modalHeader = (title, close = true, subtitle = '') => `<div class="flex items-start justify-between gap-4 mb-4"><div class="min-w-0"><h2 id="modal-title" class="text-xl font-semibold break-words">${title}</h2>${subtitle ? `<p class="text-sm text-base-content/60 mt-1">${subtitle}</p>` : ''}</div>${close ? iconButton('cancel-dialog', 'x', 'Fermer', '', 'btn btn-ghost btn-sm btn-circle shrink-0') : ''}</div>`;
const modalActions = content => `<div class="modal-action flex-wrap">${content}</div>`;
const alertBox = (text, tone = 'warning') => `<div role="alert" class="alert alert-${tone} alert-soft text-sm my-2">${text}</div>`;

function toast(message, error = false) {
  clearTimeout(toastTimer);
  const notifications = $('#notifications');
  const host = modal.open ? modal : $('#carousel-dialog')?.open ? $('#carousel-dialog') : $('#story-dialog')?.open ? $('#story-dialog') : document.body;
  host.appendChild(notifications);
  notifications.innerHTML = `<div role="${error ? 'alert' : 'status'}" class="alert ${error ? 'alert-error' : 'alert-success'} alert-soft shadow-lg max-w-md items-start"><span class="whitespace-pre-line">${esc(message)}</span>${iconButton('dismiss-toast', 'x', 'Fermer le message', '', 'btn btn-ghost btn-xs btn-circle')}</div>`;
  if (!error) toastTimer = setTimeout(() => { $('#notifications').innerHTML = ''; }, 6000);
}
async function api(endpoint, method = 'GET', data, retry = true) {
  let response;
  try {
    response = await new Promise((resolve, reject) => {
      let request, frame;
      try { request = new XMLHttpRequest(); }
      catch {
        frame = document.createElement('iframe');
        frame.hidden = true;
        frame.setAttribute('sandbox', 'allow-same-origin');
        document.body.appendChild(frame);
        request = new frame.contentWindow.XMLHttpRequest();
      }
      request.open(method, `/api/${endpoint}`, true);
      request.timeout = 60000;
      request.responseType = endpoint === 'export' ? 'blob' : 'json';
      if (method !== 'GET') {
        request.setRequestHeader('Content-Type', 'application/json');
        request.setRequestHeader('X-Blog-Token', state.token);
      }
      request.onload = () => { resolve({ status: request.status, response: request.response }); frame?.remove(); };
      request.onerror = request.ontimeout = request.onabort = () => { frame?.remove(); reject(new Error('Connexion interrompue')); };
      request.send(method === 'GET' ? null : JSON.stringify(data || {}));
    });
  } catch (error) {
    console.error('Connexion au gestionnaire impossible :', error);
    throw new Error('Le gestionnaire ne répond plus. Relancez gerer-blog.bat ; votre saisie reste dans ce navigateur.');
  }
  if (response.status === 403 && retry && method !== 'GET') {
    state.token = (await api('session')).token;
    return api(endpoint, method, data, false);
  }
  if (response.status < 200 || response.status >= 300) {
    let error = response.response || {};
    if (error instanceof Blob) { try { error = JSON.parse(await error.text()); } catch { error = {}; } }
    throw new Error(error.error || 'L’opération n’a pas pu aboutir.');
  }
  return response.response;
}
async function run(task) {
  try { return await task(); }
  catch (error) { toast(error.message, true); }
}
function openModal(html, size = 'max-w-2xl') {
  closeModal();
  $('#modal-content').className = `modal-box ${size}`;
  $('#modal-content').innerHTML = html;
  modal.showModal();
}
function closeModal(value = false) {
  if ($('#notifications')?.parentElement === modal) document.body.appendChild($('#notifications'));
  modal.close();
  state.picker = null;
  if (dialogResolve) { const resolve = dialogResolve; dialogResolve = null; resolve(value); }
}
function ask(title, message, confirmLabel = 'Confirmer', danger = false) {
  openModal(`${modalHeader(esc(title), false)}<p class="text-base-content/75 whitespace-pre-line leading-relaxed">${esc(message)}</p>${modalActions(button('cancel-dialog', 'Annuler', '', 'btn btn-ghost') + button('confirm-dialog', esc(confirmLabel), '', danger ? 'btn btn-error' : 'btn btn-primary'))}`, 'max-w-md');
  return new Promise(resolve => { dialogResolve = resolve; });
}
modal.addEventListener('cancel', event => { event.preventDefault(); closeModal(); });
// Un clic sur le fond (en dehors de la fenêtre) la ferme.
modal.addEventListener('click', event => { if (event.target === modal) closeModal(); });

function scratchKey(slug = state.original || 'new') { return `sachaphoto:${state.root}:article:${slug}`; }
function storeScratch() {
  clearTimeout(draftTimer);
  if (!state.editor || !state.dirty) return;
  try {
    localStorage.setItem(scratchKey(), JSON.stringify({ article: state.editor, at: new Date().toISOString() }));
    const label = $('#save-state');
    if (label) label.textContent = 'Saisie conservée dans ce navigateur · À enregistrer dans le blog';
  } catch {
    const label = $('#save-state');
    if (label) label.textContent = 'Saisie non sauvegardée · Enregistrez avant de fermer';
  }
}
function removeScratch(key) { try { localStorage.removeItem(key); } catch {} }
function markDirty() {
  state.dirty = true;
  const label = $('#save-state');
  if (label) label.textContent = 'Modifications non enregistrées';
  if (state.editor) { clearTimeout(draftTimer); draftTimer = setTimeout(storeScratch, 450); updateWordCount(); }
}
window.addEventListener('beforeunload', event => {
  if (carouselState) rememberCarousel();
  if (state.dirty) { storeScratch(); event.preventDefault(); event.returnValue = ''; }
});
function pageHeading(eyebrow, title, description, actions = '') {
  return `<header class="flex flex-wrap items-end justify-between gap-4 mb-6"><div><p class="text-xs font-semibold tracking-wider text-primary mb-1">${eyebrow}</p><h1 class="text-3xl font-semibold tracking-tight">${title}</h1><p class="text-base-content/65 mt-1">${description}</p></div><div class="flex flex-wrap gap-2">${actions}</div></header>`;
}
function updateNav(route) {
  const group = route.startsWith('/edit') || route === '/new' ? 'articles' : route.split('/')[1];
  $$('[data-nav]').forEach(link => {
    const current = link.dataset.nav === group;
    link.classList.toggle('menu-active', current);
    if (current) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
  });
  $('#article-count').textContent = state.articles.length;
}
async function route() {
  const next = location.hash.slice(1) || '/articles';
  if (next === state.route) return;
  if (carouselExporting) { history.replaceState(null, '', `#${state.route}`); return; }
  if (state.dirty) {
    storeScratch();
    if (!await ask('Quitter cette page ?', state.editor ? 'Votre saisie est conservée dans ce navigateur. Elle n’est pas encore enregistrée dans les fichiers du blog.' : 'Les réglages modifiés n’ont pas été enregistrés.', 'Quitter')) {
      history.replaceState(null, '', `#${state.route}`); return;
    }
  }
  if (carouselState) { rememberCarousel(); carouselState = null; carouselVersion++; carouselImages.clear(); }
  closeModal();
  for (const dialog of $$('dialog[open]')) dialog.close();
  const version = ++routeVersion;
  state.route = next; state.dirty = false; state.editor = null; state.original = null;
  clearTimeout(draftTimer);
  workspace.innerHTML = loadingState();
  updateNav(next);
  $('#drawer-toggle').checked = false;
  try {
    if (next === '/articles') {
      state.articles = await api('articles'); if (version !== routeVersion) return;
      renderArticles();
    } else if (next === '/new' || next.startsWith('/edit/')) {
      const slug = next === '/new' ? null : decodeURIComponent(next.slice(6));
      const [settings, article] = await Promise.all([api('settings'), slug ? api(`articles/${encodeURIComponent(slug)}`) : Promise.resolve(null)]);
      if (version !== routeVersion) return;
      state.settings = settings; state.original = slug;
      state.editor = article || {
        slug: '', title: '', author: state.settings.author || 'Sacha G. Photographe', date: localDate(), excerpt: '', image: '',
        featured: false, status: 'draft', category: '', tags: [], content: [{ type: 'paragraph', text: '', format: 'markdown' }]
      };
      if (version !== routeVersion) return;
      let scratch;
      try { scratch = JSON.parse(localStorage.getItem(scratchKey())); } catch {}
      if (scratch?.article && await ask('Reprendre votre saisie ?', `Une saisie non enregistrée a été conservée le ${formatDate(scratch.at)}.`, 'Reprendre')) {
        state.editor = scratch.article; state.dirty = true;
      }
      renderEditor();
    } else if (next === '/media') {
      await loadMedia(); if (version !== routeVersion) return;
      renderMedia();
    } else if (next === '/settings') {
      [state.settings, state.schedule] = await Promise.all([api('settings'), api('schedule')]); if (version !== routeVersion) return;
      renderSettings();
    } else if (next === '/history') {
      const items = await api('history'); if (version !== routeVersion) return;
      renderHistory(items);
    } else { location.hash = '/articles'; return; }
    updateNav(next);
    window.scrollTo({ top: 0 });
  } catch (error) {
    workspace.innerHTML = emptyState('Impossible d’ouvrir cette page', esc(error.message), button('reload-page', 'Réessayer', '', 'primary'));
  }
}
window.addEventListener('hashchange', () => run(route));

function renderArticles() {
  const published = state.articles.filter(a => a.status === 'published' && !scheduledArticle(a)).length;
  const drafts = state.articles.filter(a => a.status === 'draft').length;
  const scheduled = state.articles.filter(scheduledArticle).length;
  const stat = (value, label) => `<div class="stat py-3"><div class="stat-value text-2xl">${value}</div><div class="stat-desc text-sm">${label}</div></div>`;
  workspace.innerHTML = pageHeading('VOTRE JOURNAL', 'Les articles', 'Écrivez vos récits et retrouvez vos articles.',
    button('check-site', `${icon('check2')} Vérifier le site`, '', 'btn btn-ghost') + button('export', `${icon('download')} Exporter le site`, '', 'btn btn-ghost') + button('new-article', `${icon('plus')} Nouvel article`, '', 'primary')) +
    `<div class="stats stats-vertical sm:stats-horizontal w-full bg-base-100 border border-base-300 mb-6">${stat(published, `article${published > 1 ? 's' : ''} dans le blog`)}${stat(drafts, `brouillon${drafts > 1 ? 's' : ''}`)}${stat(scheduled, `programmé${scheduled > 1 ? 's' : ''}`)}</div>
    <div class="flex flex-wrap items-center justify-between gap-3 mb-4">${tabs('filter-articles', state.filter, [['all','Tous les articles'],['published','Dans le blog'],['scheduled','Programmés'],['draft','Brouillons']], 'Filtrer les articles')}${searchField('article-search', 'Rechercher un article', state.search)}</div>
    <div id="article-results"></div><p class="text-xs text-base-content/55 mt-6 max-w-3xl">« Dans le blog » signifie que l’article est présent dans les fichiers du site. Les articles programmés sont exclus du site exporté avant leur date de publication. Les brouillons restent privés sur cet ordinateur.</p>`;
  renderArticleResults();
}
function renderArticleResults() {
  const articles = state.articles.filter(a => (state.filter === 'all' || (state.filter === 'scheduled' ? scheduledArticle(a) : state.filter === 'published' ? a.status === 'published' && !scheduledArticle(a) : a.status === state.filter)) && `${a.title} ${a.excerpt} ${a.author}`.toLowerCase().includes(state.search.toLowerCase()));
  const badge = a => a.status === 'draft' ? '<span class="badge badge-sm badge-soft badge-warning">Brouillon</span>' : scheduledArticle(a) ? `<span class="badge badge-sm badge-soft badge-info">Programmé · ${esc(formatDate(a.publishAt))}</span>` : '<span class="badge badge-sm badge-soft badge-success">Dans le blog</span>';
  $('#article-results').innerHTML = articles.length ? `<ul class="list bg-base-100 border border-base-300 rounded-box">${articles.map(a => `<li class="list-row items-center gap-4">
    ${a.image ? `<img class="size-20 sm:w-32 rounded-field object-cover bg-base-200" src="${esc(imageURL(a.image))}" alt="" loading="lazy">` : `<div class="size-20 sm:w-32 rounded-field bg-base-200 grid place-items-center text-base-content/40" aria-hidden="true">${icon('articles', 'size-7')}</div>`}
    <div class="list-col-grow min-w-0"><div class="flex flex-wrap gap-1.5 mb-1">${badge(a)}${a.featured && a.status === 'published' ? '<span class="badge badge-sm badge-neutral">À la une</span>' : ''}</div>
    <h2 class="font-semibold leading-snug">${button('edit-article', esc(a.title), `data-slug="${esc(a.slug)}"`, 'link link-hover text-left')}</h2><p class="text-sm text-base-content/65 line-clamp-2 max-sm:hidden">${esc(a.excerpt || 'Aucun résumé pour cet article.')}</p><p class="text-xs text-base-content/50 mt-1">${esc(formatDate(a.date))} · ${a.blocks} bloc${a.blocks > 1 ? 's' : ''}</p></div>
    <div class="flex gap-1 max-sm:col-span-full max-sm:justify-end">${button('edit-article', 'Modifier', `data-slug="${esc(a.slug)}"`, 'small')}${iconButton('duplicate-article', 'copy', `Dupliquer « ${esc(a.title)} »`, `data-slug="${esc(a.slug)}"`, 'btn btn-sm btn-ghost btn-square')}${iconButton('delete-article', 'trash', `Supprimer « ${esc(a.title)} »`, `data-slug="${esc(a.slug)}"`, 'btn btn-sm btn-ghost btn-square text-error')}</div>
  </li>`).join('')}</ul>` : emptyState(state.search || state.filter !== 'all' ? 'Aucun article ne correspond' : 'Votre prochain article commence ici', state.search || state.filter !== 'all' ? 'Essayez une autre recherche ou un autre filtre.' : 'Ajoutez un titre, puis construisez votre récit bloc par bloc.', button('new-article', 'Créer un article', '', 'primary'));
}
function newBlock(type) {
  if (type === 'heading') return { type, level: 2, text: '', format: 'markdown' };
  if (type === 'image') return { type, src: '', alt: '', caption: '' };
  if (type === 'gallery') return { type, images: [] };
  if (type === 'list') return { type, items: [''], ordered: false, format: 'markdown' };
  if (type === 'quote') return { type, text: '', author: '', format: 'markdown' };
  return { type: 'paragraph', text: '', format: 'markdown' };
}
function blockHTML(block, index) {
  const labels = { paragraph: 'Paragraphe', heading: 'Titre de section', image: 'Image', gallery: 'Galerie photo', list: 'Liste', quote: 'Citation' };
  const type = block.type;
  let body = '';
  if (type === 'image') {
    body = `<div class="grid sm:grid-cols-[minmax(0,14rem)_1fr] gap-4 items-start">${block.src ? `<div class="flex flex-col gap-2"><img class="w-full rounded-box object-cover bg-base-200" src="${esc(imageURL(block.src))}" alt="${esc(block.alt)}">${button('block-image', 'Changer l’image', `data-index="${index}"`, 'small')}</div>` : button('block-image', `${icon('image', 'size-8 opacity-50')}<span>Choisir ou importer une image</span>`, `data-index="${index}"`, 'image-placeholder btn btn-ghost h-36 w-full flex-col border-2 border-dashed border-base-300 font-normal')}
      <div>${field('Description de l’image', `<input class="input input-sm w-full" data-block="${index}" data-prop="alt" value="${esc(block.alt)}" placeholder="Ce que montre la photo" maxlength="1000">`)}${field('Légende <span class="font-normal opacity-60">(facultatif)</span>', `<input class="input input-sm w-full" data-block="${index}" data-prop="caption" value="${esc(block.caption)}" maxlength="2000">`)}</div></div>`;
  } else if (type === 'gallery') {
    const photos = block.images || [];
    body = `${hint('Ajoutez jusqu’à 50 photos, depuis un album ou toute la médiathèque. Sur le blog, un clic sur une photo l’ouvre en plein écran, avec les flèches pour passer à la suivante.')}<ul class="@container flex flex-col gap-2 my-3">${photos.map((image, photo) => `<li class="flex gap-3 items-start rounded-box border border-base-300 bg-base-100 p-2.5"><img src="${esc(imageURL(image.src))}" alt="" class="size-20 rounded-field object-cover shrink-0 bg-base-200"><div class="flex-1 min-w-0 grid @xl:grid-cols-2 gap-x-3">${field(`Description <span class="sr-only">de la photo ${photo + 1}</span>`, `<input class="input input-sm w-full" data-gallery="${index}" data-photo="${photo}" data-photo-field="alt" value="${esc(image.alt)}" maxlength="1000" placeholder="Ce que montre la photo">`)}${field(`Légende <span class="sr-only">de la photo ${photo + 1}</span>`, `<input class="input input-sm w-full" data-gallery="${index}" data-photo="${photo}" data-photo-field="caption" value="${esc(image.caption)}" maxlength="2000">`)}</div><div class="join join-vertical shrink-0">${button('gallery-up', '↑', `data-index="${index}" data-photo="${photo}" aria-label="Monter la photo ${photo + 1}" ${photo === 0 ? 'disabled' : ''}`, 'btn btn-xs join-item')}${button('gallery-down', '↓', `data-index="${index}" data-photo="${photo}" aria-label="Descendre la photo ${photo + 1}" ${photo === photos.length - 1 ? 'disabled' : ''}`, 'btn btn-xs join-item')}${iconButton('gallery-remove', 'x', `Retirer la photo ${photo + 1}`, `data-index="${index}" data-photo="${photo}"`, 'btn btn-xs join-item text-error')}</div></li>`).join('')}</ul>${button('gallery-add', `${icon('plus')} Ajouter des photos / un album`, `data-index="${index}"`, 'small')}<span class="text-xs text-base-content/55 ml-2">${photos.length} / 50</span>`;
  } else {
    const value = type === 'list' ? block.items.join('\n') : block.text;
    body = `<div class="flex flex-wrap items-center gap-1 mb-2">${button('format-bold', '<b>G</b>', `data-index="${index}" aria-label="Mettre la sélection en gras"`, 'btn btn-xs btn-soft')}${button('format-italic', '<i>I</i>', `data-index="${index}" aria-label="Mettre la sélection en italique"`, 'btn btn-xs btn-soft')}${button('format-link', 'Lien', `data-index="${index}"`, 'btn btn-xs btn-soft')}<span class="text-xs text-base-content/50 ml-2 max-sm:hidden">Gras, italique et liens visibles dans l’aperçu</span></div>
      <div class="flex flex-wrap gap-3">${type === 'heading' ? `<label class="sr-only" for="level-${index}">Niveau du titre</label><select id="level-${index}" data-block="${index}" data-prop="level" class="select select-sm w-auto mb-2"><option value="2" ${block.level === 2 ? 'selected' : ''}>Titre de section (H2)</option><option value="3" ${block.level === 3 ? 'selected' : ''}>Sous-titre (H3)</option><option value="4" ${block.level === 4 ? 'selected' : ''}>Petit titre (H4)</option></select>` : ''}
      ${type === 'list' ? `<label class="label text-sm mb-2"><input type="checkbox" class="toggle toggle-sm toggle-primary" data-block="${index}" data-prop="ordered" ${block.ordered ? 'checked' : ''}>Liste numérotée</label>` : ''}</div>
      <label class="sr-only" for="block-text-${index}">${labels[type]} ${index + 1}</label><textarea id="block-text-${index}" data-block="${index}" data-prop="${type === 'list' ? 'items' : 'text'}" class="textarea w-full leading-relaxed ${type === 'heading' ? 'text-lg font-semibold' : ''} ${type === 'quote' ? 'italic border-l-4 border-l-primary' : ''}" placeholder="${type === 'heading' ? 'Votre titre de section…' : type === 'list' ? 'Un élément par ligne…' : type === 'quote' ? 'Votre citation…' : 'Écrivez votre paragraphe…'}" maxlength="${type === 'heading' ? 500 : 20000}">${esc(value)}</textarea>
      ${type === 'quote' ? field('Auteur de la citation <span class="font-normal opacity-60">(facultatif)</span>', `<input class="input input-sm w-full" data-block="${index}" data-prop="author" value="${esc(block.author)}" maxlength="200">`) : ''}`;
  }
  return `<section class="card bg-base-100 border border-base-300" data-block-card="${index}" aria-label="${labels[type]} ${index + 1}"><div class="flex items-center justify-between gap-2 px-4 py-2 border-b border-base-300 bg-base-200/40 rounded-t-box"><div class="flex items-center gap-2"><span class="text-xs tabular-nums text-base-content/50">${String(index + 1).padStart(2,'0')}</span><label class="sr-only" for="block-type-${index}">Type du bloc ${index + 1}</label><select id="block-type-${index}" data-block="${index}" data-prop="type" class="select select-ghost select-sm w-auto font-medium">${Object.entries(labels).map(([value,label]) => `<option value="${value}" ${type === value ? 'selected' : ''}>${label}</option>`).join('')}</select></div><div class="flex gap-0.5">${button('block-up', '↑', `data-index="${index}" aria-label="Monter le bloc ${index + 1}" title="Monter" ${index === 0 ? 'disabled' : ''}`, 'btn btn-ghost btn-xs btn-square')}${button('block-down', '↓', `data-index="${index}" aria-label="Descendre le bloc ${index + 1}" title="Descendre" ${index === state.editor.content.length - 1 ? 'disabled' : ''}`, 'btn btn-ghost btn-xs btn-square')}${iconButton('block-copy', 'copy', `Dupliquer le bloc ${index + 1}`, `data-index="${index}"`)}${iconButton('block-delete', 'trash', `Supprimer le bloc ${index + 1}`, `data-index="${index}"`, 'btn btn-ghost btn-xs btn-square text-error')}</div></div><div class="card-body p-4 gap-1">${body}</div></section>`;
}
function renderEditor() {
  const a = state.editor;
  const blockTypes = [['paragraph','Paragraphe','text'],['heading','Titre de section','heading'],['image','Image','image'],['gallery','Galerie photo','gallery'],['list','Liste','list'],['quote','Citation','quote']];
  workspace.innerHTML = `<a class="btn btn-ghost btn-sm -ml-3 mb-2" href="#/articles">${icon('arrowLeft')} Tous les articles</a>
    <div class="sticky top-16 z-20 -mx-4 sm:-mx-6 lg:-mx-8 px-4 sm:px-6 lg:px-8 py-3 mb-6 bg-base-200/90 backdrop-blur border-b border-base-300 flex flex-wrap items-center justify-between gap-3"><div><h1 class="text-2xl font-semibold tracking-tight">${state.original ? 'Modifier l’article' : 'Nouvel article'}</h1><p class="text-sm text-base-content/60" id="save-state" role="status">${state.dirty ? 'Saisie récupérée · Modifications non enregistrées' : state.original ? 'Toutes les modifications sont enregistrées' : 'Un espace pour votre prochain récit'}</p></div><div class="flex gap-2">${button('preview', `${icon('eye')} Aperçu`, '', 'btn btn-ghost')}${button('save-article', `${icon('save')} Enregistrer`, '', 'primary')}</div></div>
    <div class="grid lg:grid-cols-[minmax(0,1fr)_20rem] gap-6 items-start"><div class="flex flex-col gap-4 min-w-0">
    ${panel('', `${field('Titre de l’article', `<input class="input input-lg w-full font-semibold" id="article-title" data-field="title" value="${esc(a.title)}" placeholder="Donnez un titre à votre récit" maxlength="250" required>`)}${field('Résumé', `<textarea class="textarea w-full" rows="3" data-field="excerpt" placeholder="Quelques lignes pour donner envie de lire l’article…" maxlength="1000">${esc(a.excerpt)}</textarea>`)}${hint('Le résumé apparaît sur l’accueil et dans la liste des articles.')}`)}
    <div class="flex items-end justify-between mt-2"><h2 class="text-lg font-semibold">Le contenu</h2><span id="word-count" class="text-xs text-base-content/55"></span></div>
    <div id="blocks" class="flex flex-col gap-4"></div>
    <div class="card bg-base-100 border border-dashed border-base-300"><div class="card-body p-4 gap-2"><p class="text-xs font-semibold tracking-wider text-base-content/55">AJOUTER À VOTRE RÉCIT</p><div class="flex flex-wrap gap-2">${blockTypes.map(([value, label, name]) => button('add-block', `${icon(name)} ${label}`, `data-type="${value}"`, 'btn btn-sm btn-soft')).join('')}</div></div></div></div>
    <aside class="flex flex-col gap-4 lg:sticky lg:top-36">
    ${panel('Enregistrement', `${field('Présence sur le site', `<select class="select w-full" data-field="status"><option value="draft" ${a.status === 'draft' ? 'selected' : ''}>Brouillon privé</option><option value="published" ${a.status === 'published' ? 'selected' : ''}>Dans le blog</option></select>`)}${field('Date de l’article', `<input class="input w-full" type="datetime-local" data-field="date" value="${esc(a.date.slice(0,16).length === 10 ? a.date + 'T12:00' : a.date.slice(0,16))}" required>`)}${publicationFields(a)}${field('Auteur', `<input class="input w-full" data-field="author" value="${esc(a.author)}" maxlength="150" required>`)}<label class="label text-sm text-base-content mt-2"><input type="checkbox" class="toggle toggle-sm toggle-primary" data-field="featured" ${a.featured ? 'checked' : ''}>Mettre à la une</label>${hint('Un seul article à la une. Le précédent restera dans la liste des articles.')}`)}
    ${panel('Image de couverture', `<div id="cover-preview">${coverHTML(a.image)}</div><div class="flex gap-2 mt-2">${button('choose-cover', 'Choisir une image', '', 'small')}${button('remove-cover', 'Retirer', `id="remove-cover" ${!a.image ? 'disabled' : ''}`, 'btn btn-sm btn-ghost')}</div>${hint('Choisissez une photo de la médiathèque ou importez-la depuis votre ordinateur.')}`)}
    ${panel('Classement et partage', `${field('Catégorie', `<input class="input w-full" data-field="category" value="${esc(a.category || '')}" maxlength="80" placeholder="Photographie animalière">`)}${field('Mots-clés', `<input class="input w-full" data-field="tags" value="${esc((a.tags || []).join(', '))}" placeholder="nature, forêt, photographie">`)}${hint('Séparez les mots-clés par une virgule.')}<div class="flex flex-wrap gap-2 mt-2">${button('share-preview', `${icon('share')} Partage`, '', 'small')}${button('story-open', 'Story', '', 'small')}${button('carousel-open', 'Carrousel', '', 'small')}</div>`)}
    ${panel('', `${field('Adresse de l’article', `<input class="input w-full font-mono text-sm" id="article-slug" data-field="slug" value="${esc(a.slug)}" pattern="[a-zA-Z0-9]+(-[a-zA-Z0-9]+)*" ${state.original ? 'readonly' : ''} maxlength="100" placeholder="mon-article">`)}${hint(state.original ? 'Cette adresse reste fixe pour conserver les liens vers votre article.' : 'Générée à partir du titre. Vous pouvez la modifier avant le premier enregistrement.')}<div class="mt-2">${button('discard-editor', 'Abandonner les modifications', '', 'btn btn-ghost btn-sm text-error')}</div>`)}
    <div role="note" class="alert alert-info alert-soft text-sm items-start"><span><strong>Un titre au milieu du texte ?</strong><br>Ajoutez un bloc « Titre de section ». Utilisez les flèches pour le placer avant le paragraphe concerné.</span></div></aside></div>`;
  renderBlocks(); updateWordCount(); updatePublicationHint();
}
function coverHTML(value) { return value ? `<img class="w-full aspect-video object-cover rounded-box bg-base-200" src="${esc(imageURL(value))}" alt="Image de couverture">` : `<div class="w-full aspect-video rounded-box border-2 border-dashed border-base-300 grid place-items-center text-base-content/40">${icon('image', 'size-8')}<span class="sr-only">Aucune image de couverture</span></div>`; }
function renderBlocks(focusIndex = null) {
  $('#blocks').innerHTML = state.editor.content.map(blockHTML).join('');
  $$('#blocks textarea').forEach(autosize);
  if (focusIndex !== null) {
    const block = $(`[data-block-card="${focusIndex}"]`);
    block?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    $('textarea, input, .image-placeholder', block)?.focus({ preventScroll: true });
  }
}
function autosize(element) { if (element.tagName === 'TEXTAREA' && element.dataset.block) { element.style.height = 'auto'; element.style.height = Math.min(700, Math.max(45, element.scrollHeight)) + 'px'; } }
function updateWordCount() {
  if (!state.editor || !$('#word-count')) return;
  const words = state.editor.content.map(b => b.text || (b.items || []).join(' ')).join(' ').trim().split(/\s+/).filter(Boolean).length;
  $('#word-count').textContent = `${words} mot${words > 1 ? 's' : ''} · Environ ${Math.max(1,Math.ceil(words/220))} min de lecture`;
}
async function saveArticle() {
  if (state.saving) return;
  if (!state.editor.title.trim()) { $('#article-title').focus(); throw new Error('Donnez un titre à votre article.'); }
  if (!state.editor.slug.trim()) { $('#article-slug').focus(); throw new Error('Renseignez l’adresse de votre article.'); }
  const invalid = $$('input, select, textarea', workspace).find(element => !element.checkValidity());
  if (invalid) { invalid.reportValidity(); invalid.focus(); return; }
  state.saving = true; workspace.inert = true;
  const key = scratchKey(), oldCarouselKey = carouselKey();
  try {
    const article = await api(state.original ? `articles/${encodeURIComponent(state.original)}` : 'articles', state.original ? 'PUT' : 'POST', state.editor);
    removeScratch(key); state.editor = article; state.original = article.slug; state.dirty = false;
    if (oldCarouselKey !== carouselKey()) {
      try { const preparation = localStorage.getItem(oldCarouselKey); if (preparation) { localStorage.setItem(carouselKey(), preparation); localStorage.removeItem(oldCarouselKey); } } catch {}
    }
    state.route = `/edit/${article.slug}`;
    history.replaceState(null, '', `#${state.route}`);
    state.articles = await api('articles');
    renderEditor(); updateNav(state.route);
    toast(article.status === 'draft' ? 'Brouillon enregistré sur cet ordinateur.' : 'Article enregistré dans les fichiers du blog.');
  } finally { state.saving = false; workspace.inert = false; }
}
function preview() {
  const a = state.editor;
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><base href="${location.origin}/"><link rel="stylesheet" href="assets/css/style.css"><style>body{padding:32px 0}.article-header p{text-align:left}.preview-label{font:11px system-ui;color:#68716b;letter-spacing:2px;margin-bottom:30px}</style></head><body><main class="container"><div class="preview-label">APERÇU · ${esc(state.settings.title)}</div>${a.image ? `<div class="article-hero"><img src="${esc(a.image)}" alt=""></div>` : ''}<header class="article-header"><h1>${esc(a.title || 'Votre titre')}</h1><p class="meta">${esc(a.author)} · ${renderDate(a.date)}</p></header><article class="article-content">${renderContentBlocks(a.content)}</article></main></body></html>`;
  $('#preview-frame').srcdoc = html;
  $('#preview-dialog').showModal();
}

function openStory() {
  const article = state.editor;
  const base = state.settings.siteUrl || 'https://sacez53.github.io/sachaphoto_blog/';
  storyState = { image: article.image || '', slug: article.slug || '', url: article.slug ? `${base.endsWith('/') ? base : base + '/'}partage/${encodeURIComponent(article.slug)}/` : '' };
  $('#story-headline').value = article.title || '';
  $('#story-eyebrow').value = article.category || 'Sur le blog';
  $('#story-cta').value = 'Découvrir l’article';
  $('#story-brand').value = state.settings.title || 'Sacha G. Photographe';
  $('#story-position-x').value = '50';
  $('#story-position').value = '50';
  $('#story-fit').value = 'contain';
  $('#story-theme').value = 'claire';
  $('#story-link-text').textContent = storyState.url || 'Enregistre l’article pour obtenir son lien de partage.';
  $('[data-action="story-copy-link"]').disabled = !storyState.url;
  $('#story-dialog').showModal();
  drawStory();
}

function storyLines(context, text, maxWidth) {
  if (!text.trim()) return ['Titre de votre article'];
  const result = [];
  for (const paragraph of text.split(/\r?\n/)) {
    let line = '';
    for (const word of paragraph.trim().split(/\s+/).filter(Boolean)) {
      let pieces = [];
      if (context.measureText(word).width > maxWidth) {
        let piece = '';
        for (const char of Array.from(word)) {
          if (piece && context.measureText(piece + char).width > maxWidth) { pieces.push(piece); piece = ''; }
          piece += char;
        }
        if (piece) pieces.push(piece);
      } else pieces = [word];
      for (const piece of pieces) {
        const next = line ? `${line} ${piece}` : piece;
        if (line && context.measureText(next).width > maxWidth) { result.push(line); line = piece; }
        else line = next;
      }
    }
    if (line) result.push(line);
    else if (!paragraph.trim()) result.push('');
  }
  return result.length ? result : ['Titre de votre article'];
}

async function drawStory() {
  if (!storyState || !$('#story-dialog').open) return false;
  const version = ++storyVersion, canvas = $('#story-canvas'), context = canvas.getContext('2d');
  const download = $('#story-download'), status = $('#story-status');
  download.disabled = true;
  status.textContent = 'Préparation de l’image…';
  const imagePath = storyState.image;
  $('#story-headline').removeAttribute('aria-invalid');
  $('#story-error').hidden = true;
  $('#story-description').textContent = [$('#story-brand').value, $('#story-eyebrow').value, $('#story-headline').value, $('#story-cta').value].filter(Boolean).join('. ');
  let photo = null;
  try {
    await BlogCarousel.prepareFonts();
    if (imagePath) {
      photo = await new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('La photo choisie ne peut pas être chargée.'));
        image.src = imageURL(imagePath);
      });
    }
  } catch (error) {
    if (version === storyVersion) { status.textContent = error.message; download.disabled = true; }
    return false;
  }
  if (version !== storyVersion || !$('#story-dialog').open) return false;
  const style = BlogCarousel.visualStyle($('#story-theme').value);
  const w = canvas.width, h = canvas.height;
  context.clearRect(0, 0, w, h);
  context.fillStyle = style.background; context.fillRect(0, 0, w, h);
  context.imageSmoothingEnabled = true; context.imageSmoothingQuality = 'high';
  if (photo) {
    context.fillStyle = style.surface; context.fillRect(90, 330, 900, 620);
    BlogCarousel.drawPhoto(context, photo, { fit: $('#story-fit').value, x: Number($('#story-position-x').value), y: Number($('#story-position').value) }, 90, 330, 900, 620);
  }
  const box = (value, settings) => BlogCarousel.textBox(context, value, { x: 90, width: 900, font: style.font, color: style.text, ...settings });
  let fits = box($('#story-brand').value.trim(), { y: 190, height: 70, max: 36, min: 22, weight: 700 });
  context.fillStyle = style.line; context.fillRect(90, 280, 900, 1); context.fillRect(90, 1700, 900, 1);
  const titleY = photo ? 1100 : 730;
  fits = box($('#story-eyebrow').value.trim().toLocaleUpperCase('fr'), { y: titleY - 100, height: 80, max: 28, min: 20, weight: 600, color: style.muted }) && fits;
  const headline = $('#story-headline').value.trim();
  let size = 104, lines = [];
  while (true) {
    context.font = `700 ${size}px ${style.font}`;
    lines = storyLines(context, headline, 900);
    if (lines.length * size * 1.2 <= 400 || size === 32) break;
    size = Math.max(32, size - 4);
  }
  if (lines.length * size * 1.2 > 400) {
    $('#story-headline').setAttribute('aria-invalid', 'true');
    $('#story-error').textContent = 'Le titre est trop long. Raccourcissez-le ou retirez des retours à la ligne.';
    $('#story-error').hidden = false;
    status.textContent = 'Le titre est trop long pour le visuel. Raccourcis-le pour le télécharger.';
    return false;
  }
  context.fillStyle = style.text; context.textBaseline = 'top';
  lines.forEach((line, index) => context.fillText(line, 90, titleY + index * size * 1.2));
  const cta = $('#story-cta').value.trim();
  if (cta) {
    fits = box(cta, { y: 1560, height: 100, max: 32, min: 22, weight: 600, color: style.accent }) && fits;
  }
  if (!fits) { status.textContent = 'Un texte dépasse le visuel. Raccourcissez-le pour le télécharger.'; return false; }
  $('#story-image-label').textContent = imagePath ? `Photo : ${imagePath.split('/').pop()}` : 'Fond uni. Choisis une photo si tu le souhaites.';
  status.textContent = 'Aperçu prêt · Les textes restent modifiables ici.';
  download.disabled = false;
  return true;
}

for (const id of ['story-headline', 'story-eyebrow', 'story-cta', 'story-brand', 'story-position-x', 'story-position', 'story-fit', 'story-theme']) {
  document.getElementById(id).addEventListener('input', () => { drawStory(); });
}
$('#story-dialog').addEventListener('close', () => {
  if ($('#notifications')?.parentElement === $('#story-dialog')) document.body.appendChild($('#notifications'));
  storyVersion++; storyState = null;
});

function carouselKey() { return `sachaphoto:${state.root}:carousel:${state.original || 'new'}`; }
function rememberCarousel() {
  try { localStorage.setItem(carouselKey(), JSON.stringify(carouselState)); return true; }
  catch { return false; }
}
function openCarousel() {
  let saved;
  try { saved = JSON.parse(localStorage.getItem(carouselKey())); } catch {}
  const valid = saved?.version === 1 && Array.isArray(saved.slides) && saved.slides.length >= 1 && saved.slides.length <= BlogCarousel.MAX_SLIDES &&
    saved.slides.every(page => page && ['cover', 'photo', 'text'].includes(page.type) && typeof page.title === 'string' && page.title.length <= 250 &&
      typeof page.text === 'string' && page.text.length <= 800 && typeof page.image === 'string' && (!page.image || page.image.startsWith('assets/images/')) &&
      [page.x, page.y].every(value => Number.isFinite(value) && value >= 0 && value <= 100) && ['cover', 'contain'].includes(page.fit));
  carouselState = valid ? saved : { version: 1, slides: BlogCarousel.createSlides(state.editor), current: 0, format: 'portrait', theme: 'light', brand: state.settings.title || '' };
  carouselState.current = Math.max(0, Math.min(Number(carouselState.current) || 0, carouselState.slides.length - 1));
  carouselState.brand = String(carouselState.brand || '').slice(0, 80);
  const base = state.settings.siteUrl || '';
  const share = base && state.editor.slug ? `${base.replace(/\/?$/, '/')}partage/${encodeURIComponent(state.editor.slug)}/` : '';
  carouselState.caption = typeof carouselState.caption === 'string' ? carouselState.caption.slice(0, 2200) : BlogCarousel.createCaption(state.editor, share);
  for (const page of carouselState.slides) page.altText = typeof page.altText === 'string' ? page.altText.slice(0, 2000) : '';
  $('#carousel-caption').value = carouselState.caption;
  $('#carousel-caption-count').textContent = `${carouselState.caption.length} / 2200 caractères`;
  carouselState.format = carouselState.format === 'square' ? 'square' : 'portrait';
  // Appliquer le style du blog aux anciennes préparations en conservant leur contenu.
  carouselState.theme = carouselState.styleVersion === 2 && carouselState.theme === 'dark' ? 'dark' : 'light';
  carouselState.styleVersion = 2;
  carouselState.gradient = ['blue', 'sage', 'sunset', 'lilac', 'none'].includes(carouselState.gradient) ? carouselState.gradient : 'blue';
  $('#carousel-gradient').value = carouselState.gradient;
  carouselImages.clear();
  $('#carousel-format').value = carouselState.format; $('#carousel-theme').value = carouselState.theme; $('#carousel-brand').value = carouselState.brand;
  $('#carousel-dialog').showModal(); renderCarouselEditor();
}
function renderCarouselPages() {
  const pages = $('#carousel-pages');
  const hadFocus = pages.contains(document.activeElement);
  $('#carousel-count').textContent = `${carouselState.slides.length} / ${BlogCarousel.MAX_SLIDES}`;
  $('#carousel-pages').innerHTML = carouselState.slides.map((page, index) => {
    const label = page.title || page.text.slice(0, 45) || (page.type === 'text' ? 'Texte' : page.type === 'cover' ? 'Couverture' : 'Photo');
    return `<button type="button" data-carousel="select" data-page="${index}" title="${esc(label)}" aria-label="Page ${index + 1} : ${esc(label)}" aria-pressed="${index === carouselState.current}" class="shrink-0 w-28 rounded-box border-2 p-1.5 text-left transition-colors cursor-pointer ${index === carouselState.current ? 'border-primary bg-primary/10' : 'border-base-300 bg-base-100 hover:border-base-content/30'}"><span class="text-[11px] tabular-nums text-base-content/55">${String(index + 1).padStart(2, '0')}</span>${page.image && page.type !== 'text' ? `<img src="${esc(imageURL(page.image))}" alt="" class="w-full h-14 object-cover rounded-field my-1">` : '<span class="grid place-items-center h-14 my-1 rounded-field bg-base-200 font-semibold text-xl" aria-hidden="true">Aa</span>'}<small class="block text-xs leading-tight line-clamp-2">${esc(label)}</small></button>`;
  }).join('');
  if (hadFocus) $(`[data-page="${carouselState.current}"]`, pages)?.focus({ preventScroll: true });
}
$('#carousel-pages').addEventListener('keydown', event => {
  const control = event.target.closest('[data-page]');
  if (!control || carouselExporting || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const last = carouselState.slides.length - 1;
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? last :
    Math.max(0, Math.min(last, Number(control.dataset.page) + (event.key === 'ArrowRight' ? 1 : -1)));
  carouselState.current = next;
  renderCarouselEditor();
  $(`[data-page="${next}"]`, $('#carousel-pages')).scrollIntoView({ block: 'nearest', inline: 'nearest' });
});
function renderCarouselEditor() {
  const page = carouselState.slides[carouselState.current];
  renderCarouselPages();
  $('#carousel-current-title').textContent = `Page ${carouselState.current + 1}`;
  $('#carousel-type').value = page.type; $('#carousel-headline').value = page.title; $('#carousel-text').value = page.text;
  $('#carousel-alt').value = BlogCarousel.alternativeText(page);
  $('#carousel-x').value = page.x; $('#carousel-y').value = page.y; $('#carousel-fit').value = page.fit;
  $('#carousel-photo-controls').hidden = page.type === 'text';
  $('[data-carousel="earlier"]').disabled = carouselState.current === 0;
  $('[data-carousel="later"]').disabled = carouselState.current === carouselState.slides.length - 1;
  $('[data-carousel="remove"]').disabled = carouselState.slides.length <= 1;
  for (const action of ['add-photos', 'add-text']) $(`[data-carousel="${action}"]`).disabled = carouselState.slides.length >= BlogCarousel.MAX_SLIDES;
  drawCarousel();
}
function loadCarouselImage(path) {
  if (!carouselImages.has(path)) {
    if (carouselImages.size >= 4) carouselImages.delete(carouselImages.keys().next().value);
    carouselImages.set(path, new Promise((resolve, reject) => {
      const image = new Image(); const timer = setTimeout(() => reject(new Error('Le chargement de la photo a pris trop de temps. Choisissez-la à nouveau.')), 12000);
      image.onload = () => {
        clearTimeout(timer);
        if (!image.naturalWidth) { reject(new Error('Cette image ne peut pas être affichée.')); return; }
        const scale = Math.min(1, 2160 / Math.max(image.naturalWidth, image.naturalHeight));
        if (scale === 1) { resolve(image); return; }
        const source = document.createElement('canvas'); source.width = Math.max(1, Math.round(image.naturalWidth * scale)); source.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = source.getContext('2d'); context.imageSmoothingQuality = 'high'; context.drawImage(image, 0, 0, source.width, source.height);
        resolve({ source, naturalWidth: source.width, naturalHeight: source.height });
      };
      image.onerror = () => { clearTimeout(timer); reject(new Error('Photo introuvable ou illisible. Choisissez une autre image.')); };
      image.src = imageURL(path);
    }).catch(error => { carouselImages.delete(path); throw error; }));
  }
  return carouselImages.get(path);
}
async function drawCarousel() {
  if (!carouselState || carouselExporting) return;
  const version = ++carouselVersion, snapshot = structuredClone(carouselState), canvas = document.createElement('canvas');
  $('#carousel-download').disabled = true; $('#carousel-status').textContent = 'Préparation de l’aperçu…';
  try {
    const fits = await BlogCarousel.render(canvas, snapshot.slides[snapshot.current], { ...snapshot, index: snapshot.current, total: snapshot.slides.length }, loadCarouselImage);
    if (version !== carouselVersion || !$('#carousel-dialog').open) return;
    const visible = $('#carousel-canvas'); visible.width = canvas.width; visible.height = canvas.height;
    visible.getContext('2d').drawImage(canvas, 0, 0);
    const page = snapshot.slides[snapshot.current];
    $('#carousel-description').textContent = [`Page ${snapshot.current + 1} sur ${snapshot.slides.length}`, snapshot.brand, page.title, page.text].filter(Boolean).join('. ');
    for (const id of ['carousel-headline', 'carousel-text']) {
      if (fits) $('#' + id).removeAttribute('aria-invalid');
      else $('#' + id).setAttribute('aria-invalid', 'true');
    }
    $('#carousel-error').textContent = fits ? '' : 'Le texte dépasse cette page. Raccourcissez le titre ou le texte, ou répartissez le contenu sur une autre page.';
    $('#carousel-error').hidden = fits;
    const saved = rememberCarousel();
    $('#carousel-status').textContent = !fits ? 'Le texte dépasse cette page. Raccourcissez-le ou répartissez-le sur une autre page.' :
      snapshot.slides.length < 2 ? 'Ajoutez une seconde page pour créer un carrousel.' : !saved ? 'Aperçu prêt. La préparation ne peut pas être conservée dans ce navigateur.' : `Page ${snapshot.current + 1} sur ${snapshot.slides.length} · ${canvas.width} × ${canvas.height} pixels`;
    $('#carousel-download').disabled = !fits || snapshot.slides.length < 2;
  } catch (error) { if (version === carouselVersion) $('#carousel-status').textContent = error.message; }
}
async function downloadCarousel() {
  if (carouselExporting || carouselState.slides.length < 2) return;
  const snapshot = structuredClone(carouselState), entries = [], canvas = document.createElement('canvas');
  const controls = $('.carousel-controls'), close = $('[data-carousel="close"]');
  carouselExporting = true; carouselVersion++; controls.inert = true; close.disabled = true; $('#carousel-download').disabled = true;
  let failedPage = -1, failure = '';
  try {
    for (const [index, page] of snapshot.slides.entries()) {
      failedPage = index;
      $('#carousel-status').textContent = `Création de l’image ${index + 1} sur ${snapshot.slides.length}…`;
      if (!await BlogCarousel.render(canvas, page, { ...snapshot, index, total: snapshot.slides.length }, loadCarouselImage)) {
        throw new Error(`Le texte dépasse la page ${index + 1}. Raccourcissez-le avant le téléchargement.`);
      }
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error(`La création de la page ${index + 1} a échoué.`);
      entries.push({ name: `${String(index + 1).padStart(2, '0')}-${page.type === 'cover' ? 'couverture' : page.type === 'photo' ? 'photo' : 'texte'}.png`, data: new Uint8Array(await blob.arrayBuffer()) });
    }
    entries.push({ name: 'publication-instagram.txt', data: new TextEncoder().encode(BlogCarousel.instagramText(snapshot.slides, snapshot.caption)) });
    const blob = BlogCarousel.buildZip(entries), url = URL.createObjectURL(blob), link = document.createElement('a');
    link.href = url; link.download = `carrousel-${slugify(state.editor.title) || 'article'}.zip`; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    $('#carousel-status').textContent = `${snapshot.slides.length} images et les textes téléchargés dans le ZIP. Extrayez-les puis sélectionnez les images dans l’ordre dans Instagram.`;
  } catch (error) { failure = error.message; }
  finally {
    carouselExporting = false; controls.inert = false; close.disabled = false; $('#carousel-download').disabled = false;
    if (failure) { carouselState.current = Math.max(0, failedPage); renderCarouselEditor(); await drawCarousel(); $('#carousel-status').textContent = failure; }
  }
}
$('#carousel-dialog').addEventListener('input', event => {
  if (!carouselState || carouselExporting) return;
  const target = event.target, page = carouselState.slides[carouselState.current];
  if (target.id === 'carousel-caption' || target.id === 'carousel-alt') {
    if (target.id === 'carousel-caption') { carouselState.caption = target.value; $('#carousel-caption-count').textContent = `${target.value.length} / 2200 caractères`; }
    else page.altText = target.value;
    rememberCarousel(); return;
  }
  const fields = { 'carousel-headline': 'title', 'carousel-text': 'text', 'carousel-type': 'type', 'carousel-fit': 'fit', 'carousel-x': 'x', 'carousel-y': 'y' };
  const settings = { 'carousel-format': 'format', 'carousel-theme': 'theme', 'carousel-brand': 'brand', 'carousel-gradient': 'gradient' };
  if (fields[target.id]) page[fields[target.id]] = ['carousel-x', 'carousel-y'].includes(target.id) ? Number(target.value) : target.value;
  else if (settings[target.id]) carouselState[settings[target.id]] = target.value; else return;
  $('#carousel-photo-controls').hidden = page.type === 'text';
  clearTimeout(carouselTimer); carouselVersion++;
  $('#carousel-download').disabled = true;
  carouselTimer = setTimeout(() => {
    if (!carouselState || !$('#carousel-dialog').open) return;
    renderCarouselPages(); drawCarousel();
  }, 120);
});
$('#carousel-dialog').addEventListener('click', event => {
  const control = event.target.closest('[data-carousel]');
  if (!control || control.disabled || control.dataset.pending || carouselExporting) return;
  event.preventDefault();
  run(async () => {
    control.dataset.pending = 'true';
    try {
      const action = control.dataset.carousel, current = carouselState.current, pages = carouselState.slides;
      if (action === 'copy-caption' || action === 'copy-alt') {
        await navigator.clipboard.writeText(action === 'copy-caption' ? carouselState.caption : BlogCarousel.alternativeText(pages[current]));
        toast(action === 'copy-caption' ? 'Légende copiée.' : 'Texte alternatif copié.'); return;
      }
      if (action === 'download-text') {
        const blob = new Blob([BlogCarousel.instagramText(pages, carouselState.caption)], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob), link = document.createElement('a');
        link.href = url; link.download = 'publication-instagram.txt'; link.click();
        setTimeout(() => URL.revokeObjectURL(url), 60000); return;
      }
      if (action === 'close') { $('#carousel-dialog').close(); return; }
      if (action === 'download') { await downloadCarousel(); return; }
      if (action === 'select') carouselState.current = Number(control.dataset.page);
      if (action === 'earlier' && current > 0) { [pages[current - 1], pages[current]] = [pages[current], pages[current - 1]]; carouselState.current--; }
      if (action === 'later' && current < pages.length - 1) { [pages[current + 1], pages[current]] = [pages[current], pages[current + 1]]; carouselState.current++; }
      if (action === 'remove' && pages.length > 1) { pages.splice(current, 1); carouselState.current = Math.min(current, pages.length - 1); }
      if (action === 'add-text' && pages.length < BlogCarousel.MAX_SLIDES) { pages.push(BlogCarousel.slide('text')); carouselState.current = pages.length - 1; }
      if (action === 'clear-image') pages[current].image = '';
      if (action === 'image') { await chooseImage(path => { if (carouselState) { pages[current].image = path; renderCarouselEditor(); } }); return; }
      if (action === 'add-photos') {
        await chooseImages(paths => { if (carouselState) { pages.push(...paths.map(image => BlogCarousel.slide('photo', { image }))); carouselState.current = pages.length - paths.length; renderCarouselEditor(); } }, { max: BlogCarousel.MAX_SLIDES - pages.length }); return;
      }
      if (action === 'reset') {
        if (!await ask('Repartir de l’article ?', 'La préparation de ce carrousel sera remplacée par une nouvelle proposition à partir de l’article actuel.', 'Recommencer')) return;
        carouselState.slides = BlogCarousel.createSlides(state.editor); carouselState.current = 0;
      }
      rememberCarousel(); renderCarouselEditor();
    } finally { delete control.dataset.pending; }
  });
});
$('#carousel-dialog').addEventListener('cancel', event => { if (carouselExporting) event.preventDefault(); });
$('#carousel-dialog').addEventListener('close', () => { clearTimeout(carouselTimer); if ($('#notifications')?.parentElement === $('#carousel-dialog')) document.body.appendChild($('#notifications')); if (carouselState) rememberCarousel(); carouselVersion++; carouselState = null; carouselImages.clear(); });

async function loadMedia() {
  const [media, albums] = await Promise.all([api('media'), api('albums')]);
  state.media = media; state.albums = albums;
  state.mediaSelection = new Set([...state.mediaSelection].filter(path => media.some(item => item.path === path)));
  if (!['all', 'unfiled'].includes(state.mediaAlbum) && !albums.albums.some(album => album.id === state.mediaAlbum)) state.mediaAlbum = 'all';
}
function albumOptions(selected = 'all', filters = true) {
  return (filters ? `<option value="all" ${selected === 'all' ? 'selected' : ''}>Tous les albums</option><option value="unfiled" ${selected === 'unfiled' ? 'selected' : ''}>Sans album</option>` : '') +
    state.albums.albums.map(album => `<option value="${esc(album.id)}" ${selected === album.id ? 'selected' : ''}>${esc(album.name)} (${album.images.length})</option>`).join('');
}
function inAlbum(item, id) {
  if (id === 'all') return true;
  if (id === 'unfiled') return !state.albums.albums.some(album => album.images.includes(item.path));
  return state.albums.albums.find(album => album.id === id)?.images.includes(item.path);
}
function visibleMedia() {
  return state.media.filter(m => inAlbum(m, state.mediaAlbum) && m.name.toLowerCase().includes(state.mediaSearch.toLowerCase()) &&
    (state.mediaFilter === 'all' || (state.mediaFilter === 'used' ? m.usedBy.length : !m.usedBy.length)));
}
function renderMedia() {
  const album = state.albums.albums.find(item => item.id === state.mediaAlbum);
  workspace.innerHTML = pageHeading('VOTRE COLLECTION', 'La médiathèque', 'Classez vos photos par reportage ou par projet.',
    button('refresh-media', `${icon('refresh')} Actualiser`, '', 'btn btn-ghost') + button('album-new', `${icon('folder')} Nouvel album`, '', 'btn btn-ghost') + button('upload', `${icon('upload')} Importer des images`, '', 'primary')) +
    `${panel('', `<div class="flex flex-wrap items-end gap-4"><label class="fieldset py-0"><span class="fieldset-legend">Album</span><select id="media-album" class="select">${albumOptions(state.mediaAlbum)}</select></label><p class="text-sm text-base-content/65 flex-1 min-w-48 pb-2">${album ? `${album.images.length} image(s) dans cet album. Les imports y seront ajoutés.` : 'Une photo peut appartenir à plusieurs albums.'}</p>${album ? `<div class="flex gap-2 pb-1">${button('album-rename', 'Renommer', '', 'small')}${button('album-delete', 'Supprimer l’album', '', 'btn btn-sm btn-ghost text-error')}</div>` : ''}</div>`)}
    <div class="dropzone rounded-box border-2 border-dashed border-base-300 bg-base-100/50 p-6 my-6 flex flex-wrap items-center justify-between gap-4 transition-colors" id="media-drop"><div class="flex items-center gap-4">${icon('upload', 'size-7 text-base-content/40')}<div><strong>Glissez vos images ici</strong><p class="text-sm text-base-content/60">JPG, PNG, WebP, GIF, AVIF, SVG ou ICO · 20 Mo par fichier</p></div></div>${button('upload', 'Choisir des fichiers', '', 'btn btn-ghost')}</div>
    <div class="flex flex-wrap items-center justify-between gap-3 mb-3">${tabs('filter-media', state.mediaFilter, [['all','Toutes les images'],['used','Utilisées'],['unused','Non utilisées']], 'Filtrer les images')}${searchField('media-search', 'Rechercher une image', state.mediaSearch)}</div>
    <div id="media-selection-bar" class="flex flex-wrap items-center justify-between gap-2 rounded-box bg-base-100 border border-base-300 px-4 py-2 mb-4"></div><div id="media-results"></div><p class="text-xs text-base-content/55 mt-6">Les albums sont un classement dans le gestionnaire. Supprimer un album conserve ses photos et les galeries des articles.</p>`;
  renderMediaResults();
}
function mediaCards(items, picker = false) {
  const multiple = picker && state.picker?.multiple, selected = picker ? state.picker?.selected : state.mediaSelection;
  return items.map(item => `<article class="media-card card card-sm bg-base-100 border overflow-hidden ${selected?.has(item.path) ? 'border-primary ring-2 ring-primary/40' : 'border-base-300'}"><figure class="relative bg-base-200 aspect-[4/3]"><button type="button" class="size-full cursor-pointer" data-action="${picker ? 'pick-image' : 'media-detail'}" data-path="${esc(item.path)}" ${multiple ? `aria-pressed="${selected.has(item.path)}"` : ''} aria-label="${picker ? 'Choisir' : 'Gérer'} ${esc(item.name)}"><img loading="lazy" class="size-full object-cover" src="${esc(imageURL(item.path))}?v=${item.revision.slice(0,10)}" alt=""></button>${multiple && selected.has(item.path) ? `<span class="badge badge-primary absolute top-2 right-2 pointer-events-none">${[...selected].indexOf(item.path) + 1}</span>` : ''}</figure><div class="card-body gap-1"><h3 class="text-sm font-medium truncate" title="${esc(item.name)}">${esc(item.name)}</h3><p class="flex justify-between text-xs text-base-content/60"><span>${formatSize(item.size)}</span><span class="${item.usedBy.length ? 'text-success' : ''}">${item.usedBy.length ? 'Utilisée' : 'Non utilisée'}</span></p>${!picker ? `<label class="label text-xs mt-1"><input type="checkbox" class="checkbox checkbox-xs checkbox-primary" data-media-select="${esc(item.path)}" ${selected.has(item.path) ? 'checked' : ''}>Sélectionner<span class="sr-only"> ${esc(item.name)}</span></label>` : ''}</div></article>`).join('');
}
function renderMediaSelection() {
  const count = state.mediaSelection.size, album = state.albums.albums.find(item => item.id === state.mediaAlbum);
  $('#media-selection-bar').innerHTML = `<span role="status" class="text-sm ${count ? 'font-medium' : 'text-base-content/60'}">${count ? `${count} image(s) sélectionnée(s)` : 'Aucune image sélectionnée'}</span><div class="flex flex-wrap gap-1">${button('media-select-all', 'Sélectionner les résultats', '', 'btn btn-ghost btn-xs')}${button('media-clear', 'Tout désélectionner', count ? '' : 'disabled', 'btn btn-ghost btn-xs')}${button('album-assign', 'Ajouter à un album', count ? '' : 'disabled', 'btn btn-xs btn-primary')}${album ? button('album-remove-images', 'Retirer de cet album', count ? '' : 'disabled', 'btn btn-xs') : ''}</div>`;
}
function renderMediaResults(reset = true) {
  if (reset) mediaLimit = MEDIA_BATCH;
  const items = visibleMedia();
  $('#media-results').innerHTML = items.length ? `<div class="media-grid grid grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-4">${mediaCards(items.slice(0, mediaLimit))}</div><div class="flex flex-col items-center gap-2 mt-6"><p role="status" class="text-sm text-base-content/60">${Math.min(mediaLimit, items.length)} image(s) affichée(s) sur ${items.length}</p>${items.length > mediaLimit ? button('media-more', 'Afficher plus d’images') : ''}</div>` : emptyState('Aucune image dans cette sélection', 'Importez une image ou changez les filtres.');
  renderMediaSelection();
}
function albumForm(rename = false) {
  const album = rename ? state.albums.albums.find(item => item.id === state.mediaAlbum) : null;
  openModal(`${modalHeader(album ? 'Renommer l’album' : 'Nouvel album')}${field('Nom de l’album', `<input id="album-name" class="input w-full" maxlength="100" required value="${esc(album?.name || '')}" placeholder="Nom du reportage ou du projet">`)}${!album && state.mediaSelection.size ? hint(`Les ${state.mediaSelection.size} images sélectionnées seront ajoutées à cet album.`) : ''}${modalActions(button('cancel-dialog','Annuler','','btn btn-ghost') + button('album-save', album ? 'Enregistrer' : 'Créer l’album', `data-id="${album?.id || ''}"`, 'primary'))}`, 'max-w-md');
  $('#album-name').focus();
}
async function saveAlbumList(albums) {
  state.albums = await api('albums', 'PUT', { albums, revision: state.albums.revision });
}
async function chooseImage(callback) { return chooseImages(paths => callback(paths[0]), { multiple: false }); }
async function chooseImages(callback, { multiple = true, max = 50 } = {}) {
  await loadMedia();
  openModal(`${modalHeader(multiple ? 'Choisir des photos' : 'Choisir une image', true, multiple ? 'L’ordre suit votre sélection.' : 'Cliquez sur une image pour l’insérer.')}<div class="flex flex-wrap items-end gap-3 mb-4"><label class="fieldset py-0"><span class="fieldset-legend pt-0">Album</span><select id="picker-album" class="select select-sm">${albumOptions()}</select></label><div class="flex-1">${searchField('picker-search', 'Rechercher une image')}</div>${button('upload', `${icon('upload')} Importer`, '', 'btn btn-sm btn-primary')}</div><div id="picker-results" class="grid grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3 max-h-[50vh] overflow-auto p-1"></div>${multiple ? `<div class="flex flex-wrap items-center justify-between gap-3 border-t border-base-300 mt-4 pt-4"><p id="picker-count" role="status" class="text-sm text-base-content/65"></p><div class="flex flex-wrap gap-2">${button('picker-select-all', 'Tout sélectionner', '', 'btn btn-sm btn-ghost')}${button('picker-clear', 'Désélectionner', '', 'btn btn-sm btn-ghost')}${button('picker-confirm', 'Insérer la sélection', 'disabled', 'btn btn-sm btn-primary')}</div></div>` : ''}`, 'max-w-5xl');
  state.picker = { callback, multiple, max, selected: new Set() };
  renderPicker();
}
function pickerItems() {
  const query = $('#picker-search')?.value.toLowerCase() || '', album = $('#picker-album')?.value || 'all';
  return state.media.filter(m => inAlbum(m, album) && m.name.toLowerCase().includes(query));
}
function renderPicker(reset = true) {
  const focusedPath = $('#picker-results').contains(document.activeElement) ? document.activeElement.dataset.path : null;
  if (reset) pickerLimit = MEDIA_BATCH;
  const items = pickerItems();
  $('#picker-results').innerHTML = items.length ? mediaCards(items.slice(0, pickerLimit),true) + (items.length > pickerLimit ? `<div class="col-span-full flex justify-center py-2">${button('picker-more', 'Afficher plus d’images', '', 'small')}</div>` : '') : '<p class="col-span-full text-base-content/60 py-10 text-center">Aucune image. Vous pouvez en importer une.</p>';
  if (focusedPath) $$('#picker-results [data-path]').find(item => item.dataset.path === focusedPath)?.focus({ preventScroll: true });
  if (state.picker.multiple) {
    $('#picker-count').textContent = `${state.picker.selected.size} / ${state.picker.max} photo(s) sélectionnée(s)`;
    $('[data-action="picker-confirm"]').disabled = !state.picker.selected.size;
  }
}
function mediaDetail(relative) {
  const item = state.media.find(m => m.path === relative);
  if (!item) return;
  state.selectedMedia = item;
  openModal(`${modalHeader(esc(item.name), true, `${formatSize(item.size)} · ${esc(item.path)}`)}<img class="w-full max-h-[55vh] object-contain rounded-box bg-base-200" src="${esc(imageURL(item.path))}?v=${item.revision}" alt="${esc(item.name)}"><div class="mt-5"><h3 class="font-medium mb-2">Utilisation</h3>${item.usedBy.length ? `<ul class="list bg-base-200/50 rounded-box text-sm">${item.usedBy.map(name => `<li class="list-row py-2">${esc(name)}</li>`).join('')}</ul>` : '<p class="text-sm text-base-content/65">Cette image n’est utilisée dans aucun article ni réglage.</p>'}</div><p class="text-xs text-base-content/55 mt-4">Le remplacement conserve le nom et le format du fichier. L’ancienne image reste dans les sauvegardes.</p>${modalActions(button('delete-image', `${icon('trash')} Supprimer`, item.usedBy.length ? 'disabled title="Cette image est utilisée"' : '', 'btn btn-ghost text-error sm:mr-auto') + button('copy-path', 'Copier le chemin') + button('replace-image', 'Remplacer l’image', '', 'primary'))}`, 'max-w-3xl');
}
async function uploadFiles(files, replace = null) {
  if (!files.length) return;
  const results = [], errors = [];
  const albumId = state.picker ? $('#picker-album')?.value : state.route === '/media' ? state.mediaAlbum : 'all';
  const uploadButtons = $$('[data-action="upload"], [data-action="replace-image"]');
  uploadButtons.forEach(b => { b.disabled = true; });
  try {
    for (const [index, file] of [...files].entries()) {
      try {
        if (file.size > 20 * 1024 * 1024) throw new Error('20 Mo maximum par fichier.');
        toast(`Import de ${file.name} (${index + 1}/${files.length})…`);
        const data = await new Promise((resolve,reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result.split(',')[1]); reader.onerror = () => reject(new Error('Lecture impossible.')); reader.readAsDataURL(file); });
        results.push(await api('media', 'POST', { name: file.name, data, ...(!['all', 'unfiled'].includes(albumId) ? { albumId } : {}), ...(replace ? { replace: replace.path, revision: replace.revision } : {}) }));
      } catch (error) { errors.push(`${file.name} : ${error.message}`); }
    }
    await loadMedia();
    if (state.picker) renderPicker();
    else if (state.route === '/media') { renderMedia(); if (replace && results.length) mediaDetail(replace.path); }
    if (errors.length) toast(`${results.length ? `${results.length} image(s) importée(s). ` : ''}${errors.join(' ')}`, true);
    else toast(replace ? 'Image remplacée. Les articles utilisent maintenant la nouvelle version.' : `${results.length} image${results.length > 1 ? 's' : ''} ajoutée${results.length > 1 ? 's' : ''} à la médiathèque.`);
  } finally { uploadButtons.forEach(b => { b.disabled = false; }); }
}

function welcomePreview(value) {
  return value ? `<img class="w-full aspect-video object-cover rounded-box" src="${esc(imageURL(value))}" alt="Photo actuelle de la page d’entrée">` : '<div class="w-full aspect-video rounded-box bg-neutral text-neutral-content/70 grid place-items-center text-sm">Aucune photo : fond sombre</div>';
}

function renderSettings() {
  const s = state.settings;
  const input = (key, label, limit = 500, type = 'text') => field(label, `<input class="input w-full" type="${type}" data-setting="${key}" value="${esc(s[key])}" maxlength="${limit}" ${['title','author'].includes(key) ? 'required' : ''}>`);
  const textarea = (key, label, limit, rows = 4) => field(label, `<textarea class="textarea w-full" rows="${rows}" data-setting="${key}" maxlength="${limit}">${esc(s[key])}</textarea>`);
  workspace.innerHTML = pageHeading('L’IDENTITÉ DU SITE', 'Le blog', 'Vos textes de présentation et les visuels qui signent votre blog.', button('save-settings', `${icon('save')} Enregistrer les réglages`, '', 'primary')) +
    `<div class="grid xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] gap-6 items-start"><div class="flex flex-col gap-6">
    ${panel('Identité et présentation', `${input('title','Nom du blog')}${textarea('description','Description du blog',500,2)}<div class="grid sm:grid-cols-2 gap-x-4">${input('author','Nom de l’auteur')}${input('role','Rôle ou activité')}</div>${textarea('bio','Présentation dans la fiche auteur',3000)}${input('footer','Texte du pied de page')}${input('siteUrl','Adresse publique du blog',500,'url')}${hint('Cette adresse est utilisée pour les liens de partage. Elle doit commencer par https://.')}`)}
    ${panel('Page À propos', `${input('aboutTitle','Titre de la page')}${input('aboutSubtitle','Sous-titre')}${textarea('aboutIntro','Présentation',10000,5)}${input('aboutJourneyTitle','Titre du parcours')}${textarea('aboutJourney','Parcours',10000,5)}${input('aboutContactTitle','Titre du contact')}${textarea('aboutContact','Texte de contact',10000,3)}${hint('Séparez les paragraphes par une ligne vide. Le portrait et les liens se règlent sur cette page.')}<div class="mt-2"><a class="btn btn-sm btn-ghost" href="/a-propos.html" target="_blank" rel="noopener">Voir la page enregistrée ${icon('external')}</a></div>`)}
    ${panel('Liens de contact', `${input('email','Adresse email',500,'email')}${input('instagram','Lien Instagram',500,'url')}${input('github','Lien des projets',500,'url')}${hint('Ces liens sont affichés sur la page À propos. Laissez un champ vide pour masquer le lien correspondant.')}`)}
    </div><div class="flex flex-col gap-6">
    ${panel('Page d’entrée', `<div id="welcome-preview">${welcomePreview(s.welcomeImage)}</div><div class="flex gap-2 mt-2">${button('setting-image','Choisir la photo','data-key="welcomeImage"','small')}${s.welcomeImage ? button('clear-welcome-image','Retirer','','btn btn-sm btn-ghost') : ''}</div>${textarea('welcomeText','Phrase d’accueil',300,2)}${hint('Cet écran s’affiche avant l’accueil, à la première visite. La photo choisie sera publiée avec le site.')}`)}
    ${panel('Les visuels du blog', `<div class="grid grid-cols-2 gap-4">${[['avatar','Portrait de l’auteur','Changer le portrait'],['favicon','Icône du navigateur','Changer l’icône']].map(([key,label,action]) => `<div class="flex flex-col gap-2"><span class="text-sm font-medium">${label}</span><img id="setting-${key}-preview" class="w-full h-32 object-contain rounded-box border border-base-300 bg-base-200" src="${esc(imageURL(s[key]))}" alt="${label} actuel">${button('setting-image', action, `data-key="${key}"`, 'small')}</div>`).join('')}</div>${hint('Le portrait est utilisé dans la fiche auteur et sur la page À propos. Pour l’icône, choisissez une image carrée.')}`)}
    ${panel('Préparer la mise en ligne', `${hint('Téléchargez les fichiers publics du blog dans une archive ZIP. Les brouillons, le gestionnaire et les sauvegardes restent sur cet ordinateur.')}<div class="mt-2">${button('export', `${icon('download')} Exporter le site`, '', 'small')}</div>`)}
    ${schedulePanel()}</div></div>`;
}
function schedulePanel() {
  const s = state.schedule || {};
  return panel('Publication programmée', `${hint('Les articles programmés et leurs photos sont chiffrés dans le dépôt GitHub jusqu’à leur date de publication. GitHub a besoin de la même clé pour les mettre en ligne.')}
    ${s.locked ? alertBox(`${s.locked} article(s) programmé(s) ne peuvent pas être lus : la clé de cet ordinateur est absente ou différente.`, 'error') : ''}
    <ol class="list-decimal pl-5 text-sm space-y-1 my-2"><li>${s.hasKey ? 'Affichez' : 'Créez'} puis copiez la clé.</li><li>Sur GitHub, ouvrez le dépôt puis Settings › Secrets and variables › Actions › New repository secret.</li><li>Nom : <code class="kbd kbd-sm">BLOG_SCHEDULE_KEY</code>. Valeur : la clé copiée.</li></ol>
    ${hint('Gardez une copie de cette clé dans un gestionnaire de mots de passe. Sans elle, les articles programmés ne peuvent plus être ouverts.')}
    <div id="schedule-key-slot"></div><div class="mt-2">${button('schedule-key', s.hasKey ? 'Afficher la clé' : 'Créer la clé', '', 'small')}</div>`, 'aria-labelledby="schedule-heading"');
}
async function openPublish() {
  if (state.dirty && !await ask('Mettre en ligne la version enregistrée ?', 'Vos dernières modifications ne sont pas enregistrées. Seule la version enregistrée sera envoyée sur GitHub.', 'Continuer')) return;
  const status = await api('publish');
  const nothing = !status.changes.length && !status.ahead;
  const changes = status.changes.length ? `<ul class="list bg-base-200/50 rounded-box max-h-64 overflow-auto text-sm my-3">${status.changes.slice(0, 60).map(change => `<li class="list-row py-1.5"><span class="list-col-grow break-all">${esc(change.label)}</span><span class="badge badge-sm badge-ghost">${esc(change.kind)}</span></li>`).join('')}${status.changes.length > 60 ? `<li class="list-row py-1.5 text-base-content/60">… et ${status.changes.length - 60} autre(s) fichier(s)</li>` : ''}</ul>` : '';
  const branchWarning = status.branch !== status.deployBranch ? alertBox(`Vous êtes sur la branche « ${esc(status.branch)} ». Le site en ligne ne se met à jour que depuis « ${esc(status.deployBranch)} ».`) : '';
  const behind = status.behind ? alertBox(`GitHub contient ${status.behind} enregistrement(s) absent(s) de cet ordinateur. Récupérez-les (git pull) avant de mettre en ligne.`) : '';
  openModal(`${modalHeader('Mettre en ligne')}
    ${nothing ? '<p class="text-base-content/75">Tout est déjà en ligne : aucune modification à envoyer.</p>' : `<p class="text-base-content/75">${status.changes.length ? `${status.changes.length} fichier(s) seront enregistrés puis envoyés sur GitHub.` : `${status.ahead} enregistrement(s) attendent d’être envoyés sur GitHub.`} Le site est mis à jour quelques minutes plus tard.</p>`}
    ${branchWarning}${behind}${changes}
    ${nothing ? '' : `${field('Description <span class="font-normal opacity-60">(facultatif)</span>', '<input id="publish-message" class="input w-full" maxlength="120" placeholder="Nouvel article sur…">')}${hint('Les brouillons, les sauvegardes et les photos non publiées restent sur cet ordinateur. Le site est vérifié avant l’envoi.')}
    ${modalActions(button('cancel-dialog', 'Annuler', '', 'btn btn-ghost') + button('publish-confirmed', 'Mettre en ligne', status.behind ? 'disabled' : '', 'primary'))}`}`);
}
function renderHistory(items) {
  workspace.innerHTML = pageHeading('VOS VERSIONS PRÉCÉDENTES', 'Les sauvegardes', 'Chaque enregistrement conserve les fichiers avant leur modification.', button('reload-page', `${icon('refresh')} Actualiser`, '', 'btn btn-ghost')) +
    (items.length ? `<ul class="list bg-base-100 border border-base-300 rounded-box">${items.map(item => `<li class="list-row items-start"><div class="list-col-grow min-w-0"><h3 class="font-medium">${esc(item.label)}</h3><p class="text-xs text-base-content/60">${esc(formatDate(item.date))} · ${item.files.length} fichier${item.files.length > 1 ? 's' : ''}</p><details class="collapse collapse-arrow bg-base-200/50 mt-2 text-sm"><summary class="collapse-title py-2 min-h-0">Voir les fichiers concernés</summary><ul class="collapse-content text-xs text-base-content/70 break-all list-disc pl-8">${item.files.map(file => `<li>${esc(file)}</li>`).join('')}</ul></details></div>${item.canRestore ? button('restore', `${icon('restore')} Annuler cette opération`, `data-id="${esc(item.id)}"`, 'small') : '<span class="text-xs text-base-content/55 max-w-40 text-right">Des fichiers ont été modifiés depuis cette opération.</span>'}</li>`).join('')}</ul>` : emptyState('Votre historique commencera au premier enregistrement', 'Les versions précédentes des articles et des images seront conservées ici.')) +
    '<p class="text-xs text-base-content/55 mt-6">Une restauration crée elle aussi une sauvegarde. Pour revenir plus loin, annulez d’abord les opérations récentes sur les mêmes fichiers.</p>';
}

async function showSiteCheck(forExport = false) {
  const report = await api('check');
  const errors = report.issues.filter(issue => issue.severity === 'error').length;
  const warnings = report.issues.length - errors;
  const list = report.issues.length ? `<ul class="flex flex-col gap-2 max-h-[50vh] overflow-auto">${report.issues.map(issue => `<li role="${issue.severity === 'error' ? 'alert' : 'note'}" class="alert ${issue.severity === 'error' ? 'alert-error' : 'alert-warning'} alert-soft items-start text-sm"><div class="min-w-0"><strong class="block">${issue.severity === 'error' ? 'À corriger' : 'À vérifier'} · ${esc(issue.title)}</strong><span>${esc(issue.detail)}</span></div>${issue.slug && state.articles.some(a => a.slug === issue.slug) ? button('check-edit', 'Ouvrir l’article', `data-slug="${esc(issue.slug)}"`, 'btn btn-xs') : ''}</li>`).join('')}</ul>` : `<div role="status" class="alert alert-success alert-soft">${icon('check')} Aucun problème détecté dans les points vérifiés.</div>`;
  const stat = (value, label, tone = '') => `<div class="stat py-2 px-4"><div class="stat-value text-xl ${tone}">${value}</div><div class="stat-desc">${label}</div></div>`;
  openModal(`${modalHeader('Vérification du site')}<div class="stats stats-horizontal w-full border border-base-300 mb-4 overflow-x-auto">${stat(report.published, 'dans le blog')}${stat(report.drafts, 'brouillon(s)')}${stat(errors, 'erreur(s)', errors ? 'text-error' : '')}${stat(warnings, 'à vérifier', warnings ? 'text-warning' : '')}</div>${list}<p class="text-xs text-base-content/55 mt-4">Contrôle des articles enregistrés, des images locales et des descriptions. Les liens externes ne sont pas vérifiés (${report.externalLinks} repéré(s)). Les brouillons ne sont pas exportés.</p>${forExport ? modalActions(button('cancel-dialog','Revenir','','btn btn-ghost') + button('export-confirmed', report.issues.length ? 'Exporter quand même' : 'Exporter le site', '', 'primary')) : ''}`);
}

document.addEventListener('input', event => {
  const target = event.target;
  if (target.id === 'article-search') { state.search = target.value; renderArticleResults(); }
  if (target.id === 'media-search') { state.mediaSearch = target.value; renderMediaResults(); }
  if (target.id === 'picker-search') renderPicker();
  if (target.dataset.field && state.editor) {
    const key = target.dataset.field;
    const oldSlug = slugify(state.editor.title);
    state.editor[key] = key === 'publishAt' ? (target.value && Number.isFinite(new Date(target.value).getTime()) ? new Date(target.value).toISOString() : '') : key === 'tags' ? target.value.split(',').map(value => value.trim()).filter(Boolean) : target.type === 'checkbox' ? target.checked : target.value;
    if (key === 'publishAt' || key === 'status') updatePublicationHint();
    if (key === 'title' && !state.original && (!state.editor.slug || state.editor.slug === oldSlug)) {
      state.editor.slug = slugify(target.value); $('#article-slug').value = state.editor.slug;
    }
    markDirty();
  }
  if (target.dataset.block !== undefined && state.editor && target.dataset.prop !== 'type') {
    const block = state.editor.content[Number(target.dataset.block)], key = target.dataset.prop;
    block[key] = key === 'items' ? target.value.split('\n') : key === 'level' ? Number(target.value) : target.type === 'checkbox' ? target.checked : target.value;
    autosize(target); markDirty();
  }
  if (target.dataset.gallery !== undefined && state.editor) {
    state.editor.content[Number(target.dataset.gallery)].images[Number(target.dataset.photo)][target.dataset.photoField] = target.value;
    markDirty();
  }
  if (target.dataset.setting) { state.settings[target.dataset.setting] = target.value; markDirty(); }
});
document.addEventListener('change', event => {
  const target = event.target;
  if (target.id === 'media-album') { state.mediaAlbum = target.value; state.mediaSelection.clear(); renderMedia(); }
  if (target.id === 'picker-album') renderPicker();
  if (target.dataset.mediaSelect) {
    if (target.checked) state.mediaSelection.add(target.dataset.mediaSelect); else state.mediaSelection.delete(target.dataset.mediaSelect);
    const card = target.closest('.media-card'); card.classList.toggle('border-primary', target.checked); card.classList.toggle('ring-2', target.checked); card.classList.toggle('ring-primary/40', target.checked); card.classList.toggle('border-base-300', !target.checked); renderMediaSelection();
  }
  if (target.dataset.prop === 'type' && state.editor) {
    const index = Number(target.dataset.block), previous = state.editor.content[index];
    if (previous.type === 'gallery' && previous.images.length) { target.value = 'gallery'; toast('Retirez les photos avant de changer le type de ce bloc.', true); return; }
    const next = newBlock(target.value);
    const text = previous.text || previous.items?.join('\n') || previous.caption || '';
    if ('text' in next) next.text = text;
    if (next.type === 'list') next.items = text.split('\n');
    if (next.type === 'image') next.caption = text;
    if (next.type === 'gallery' && previous.type === 'image' && previous.src) next.images.push({src:previous.src,alt:previous.alt,caption:previous.caption});
    state.editor.content[index] = next;
    markDirty(); renderBlocks(index);
  }
  if (target.id === 'upload-input') { run(() => uploadFiles([...target.files])); target.value = ''; }
  if (target.id === 'replace-input') { const files = [...target.files]; target.value = ''; run(() => uploadFiles(files, state.selectedMedia)); }
});
const DROP_CLASSES = ['border-primary', 'bg-primary/10'];
document.addEventListener('dragover', event => {
  if (event.target.closest('#media-drop')) { event.preventDefault(); $('#media-drop').classList.add(...DROP_CLASSES); }
});
document.addEventListener('dragleave', event => { const zone = event.target.closest?.('#media-drop'); if (zone && !zone.contains(event.relatedTarget)) zone.classList.remove(...DROP_CLASSES); });
document.addEventListener('drop', event => {
  if (state.route === '/media') { event.preventDefault(); $('#media-drop')?.classList.remove(...DROP_CLASSES); run(() => uploadFiles([...event.dataTransfer.files])); }
});
document.addEventListener('mousedown', event => { if (event.target.closest('[data-action^="format-"]')) event.preventDefault(); });

document.addEventListener('click', event => {
  const control = event.target.closest('[data-action]');
  if (!control || control.disabled || control.dataset.pending) return;
  event.preventDefault();
  const { action, index, slug, value } = control.dataset;
  run(async () => {
    control.dataset.pending = 'true';
    try {
      if (action === 'dismiss-toast') { $('#notifications').innerHTML = ''; return; }
      if (action === 'media-more' || action === 'picker-more') {
        const picker = action === 'picker-more', container = $(picker ? '#picker-results' : '#media-results');
        const previousCount = $$('.media-card', container).length;
        if (picker) { pickerLimit += MEDIA_BATCH; renderPicker(false); }
        else { mediaLimit += MEDIA_BATCH; renderMediaResults(false); }
        $$('.media-card button', container)[previousCount]?.focus({ preventScroll: true });
        return;
      }
      if (action === 'cancel-dialog') { closeModal(); return; }
      if (action === 'confirm-dialog') { closeModal(true); return; }
      if (action === 'new-article') { location.hash = '/new'; return; }
      if (action === 'edit-article') { location.hash = `/edit/${slug}`; return; }
      if (action === 'reload-page') { state.route = ''; await route(); return; }
      if (action === 'filter-articles') { state.filter = value; renderArticles(); return; }
      if (action === 'filter-media') { state.mediaFilter = value; renderMedia(); return; }
      if (action === 'refresh-media') { await loadMedia(); renderMedia(); return; }
      if (action === 'album-new' || action === 'album-rename') { albumForm(action === 'album-rename'); return; }
      if (action === 'album-save') {
        const input = $('#album-name');
        if (!input.reportValidity() || !input.value.trim()) return;
        const id = control.dataset.id || crypto.randomUUID(), name = input.value.trim();
        const albums = control.dataset.id ? state.albums.albums.map(album => album.id === id ? { ...album, name } : album) :
          [...state.albums.albums, { id, name, images: [...state.mediaSelection] }];
        await saveAlbumList(albums); state.mediaAlbum = id; state.mediaSelection.clear(); closeModal(); renderMedia(); toast('Album enregistré.'); return;
      }
      if (action === 'album-delete') {
        const id = state.mediaAlbum, album = state.albums.albums.find(item => item.id === id);
        if (!await ask('Supprimer cet album ?', `Le classement « ${album.name} » sera supprimé. Toutes ses photos resteront dans la médiathèque.`, 'Supprimer l’album', true)) return;
        await saveAlbumList(state.albums.albums.filter(item => item.id !== id)); state.mediaAlbum = 'all'; state.mediaSelection.clear(); renderMedia(); toast('Album supprimé. Les photos sont conservées.'); return;
      }
      if (action === 'media-select-all') { visibleMedia().forEach(item => state.mediaSelection.add(item.path)); renderMediaResults(); return; }
      if (action === 'media-clear') { state.mediaSelection.clear(); renderMediaResults(); return; }
      if (action === 'album-assign') {
        if (!state.albums.albums.length) { albumForm(); return; }
        openModal(`${modalHeader('Ajouter la sélection à un album')}${field('Album', `<select id="album-destination" class="select w-full">${albumOptions(state.mediaAlbum, false)}</select>`)}${hint(`${state.mediaSelection.size} image(s) sélectionnée(s). Leur classement actuel sera conservé.`)}${modalActions(button('album-new', 'Nouvel album', '', 'btn btn-ghost sm:mr-auto') + button('cancel-dialog', 'Annuler', '', 'btn btn-ghost') + button('album-assign-save', 'Ajouter', '', 'primary'))}`, 'max-w-md'); return;
      }
      if (action === 'album-assign-save' || action === 'album-remove-images') {
        const add = action === 'album-assign-save', id = add ? $('#album-destination').value : state.mediaAlbum;
        await saveAlbumList(state.albums.albums.map(album => album.id !== id ? album : { ...album,
          images: add ? [...new Set([...album.images, ...state.mediaSelection])] : album.images.filter(path => !state.mediaSelection.has(path)) }));
        state.mediaSelection.clear(); closeModal(); renderMedia(); toast(add ? 'Photos ajoutées à l’album.' : 'Photos retirées de cet album.'); return;
      }
      if (action === 'save-article') { await saveArticle(); return; }
      if (action === 'preview') { preview(); return; }
      if (action === 'carousel-open') { openCarousel(); return; }
      if (action === 'story-open') { openStory(); return; }
      if (action === 'close-story') { $('#story-dialog').close(); return; }
      if (action === 'story-image') {
        await chooseImage(path => { if (storyState) { storyState.image = path; drawStory(); } }); return;
      }
      if (action === 'story-remove-image') { storyState.image = ''; await drawStory(); return; }
      if (action === 'story-copy-link') { await navigator.clipboard.writeText(storyState.url); toast('Lien de l’article copié.'); return; }
      if (action === 'story-download') {
        if (!await drawStory()) return;
        const canvas = $('#story-canvas');
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        if (!blob) throw new Error('La création de l’image a échoué. Essaie une autre photo.');
        const url = URL.createObjectURL(blob), link = document.createElement('a');
        link.href = url; link.download = `story-${slugify($('#story-headline').value) || 'article'}.png`; link.click();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        toast('Image de story téléchargée.'); return;
      }
      if (action === 'share-preview') {
        const a = state.editor;
        const base = state.settings.siteUrl || 'https://sacez53.github.io/sachaphoto_blog/';
        const shareURL = `${base.endsWith('/') ? base : base + '/'}partage/${encodeURIComponent(a.slug || 'adresse-de-l-article')}/`;
        openModal(`${modalHeader('Aperçu du partage', true, 'Aperçu indicatif : la présentation varie selon le réseau social.')}<div class="card card-side bg-base-200/60 border border-base-300 overflow-hidden max-sm:card-normal">${a.image ? `<figure class="sm:w-48 shrink-0"><img class="h-full w-full object-cover" src="${esc(imageURL(a.image))}" alt=""></figure>` : '<div class="sm:w-48 grid place-items-center bg-base-300 text-sm text-base-content/60 p-6">Ajoutez une image de couverture</div>'}<div class="card-body p-4 gap-1"><span class="text-xs text-base-content/55 truncate">${esc(base)}</span><h3 class="font-semibold">${esc(a.title || 'Titre de votre article')}</h3><p class="text-sm text-base-content/70 line-clamp-3">${esc(a.excerpt || 'Ajoutez un résumé pour présenter votre article.')}</p></div></div><p class="text-sm mt-4">Lien à partager après la mise en ligne :</p><code class="block text-xs bg-base-200 rounded-field px-3 py-2 mt-1 break-all">${esc(shareURL)}</code>${hint('L’export du site crée une page de partage pour chaque article publié. Les brouillons restent privés.', 'style="margin-top:.5rem"')}${modalActions(button('copy-share','Copier le lien','','primary'))}`);
        state.shareURL = shareURL; return;
      }
      if (action === 'schedule-key') {
        const { key } = await api('schedule-key', 'POST', {});
        state.schedule = { ...(state.schedule || {}), hasKey: true };
        $('#schedule-key-slot').innerHTML = field('Clé de publication', `<div class="join w-full"><input id="schedule-key-value" class="input join-item flex-1 font-mono text-xs" readonly value="${esc(key)}" spellcheck="false" autocomplete="off">${button('copy-schedule-key', 'Copier', '', 'btn join-item')}</div>`);
        control.remove(); $('#schedule-key-value').focus(); $('#schedule-key-value').select(); return;
      }
      if (action === 'copy-schedule-key') { await navigator.clipboard.writeText($('#schedule-key-value').value); toast('Clé copiée. Collez-la dans le secret GitHub BLOG_SCHEDULE_KEY.'); return; }
      if (action === 'copy-share') { await navigator.clipboard.writeText(state.shareURL); toast('Lien de partage copié.'); return; }
      if (action === 'close-preview') { $('#preview-dialog').close(); return; }
      if (action === 'preview-mobile') { const mobile = $('#preview-frame').classList.toggle('mobile'); control.textContent = mobile ? 'Vue ordinateur' : 'Vue mobile'; return; }
      if (action === 'add-block') {
        if (state.editor.content.length >= 500) throw new Error('La limite de 500 blocs est atteinte.');
        state.editor.content.push(newBlock(control.dataset.type)); markDirty(); renderBlocks(state.editor.content.length - 1); return;
      }
      if (action.startsWith('gallery-')) {
        const i = Number(index), photos = state.editor.content[i].images, photo = Number(control.dataset.photo);
        if (action === 'gallery-add') {
          if (photos.length >= 50) throw new Error('Une galerie peut contenir 50 photos au maximum.');
          await chooseImages(paths => { photos.push(...paths.map(src => ({src, alt:'', caption:''}))); markDirty(); renderBlocks(); }, { max: 50 - photos.length }); return;
        }
        if (action === 'gallery-remove') photos.splice(photo,1);
        if (action === 'gallery-up' && photo > 0) [photos[photo-1],photos[photo]] = [photos[photo],photos[photo-1]];
        if (action === 'gallery-down' && photo < photos.length-1) [photos[photo+1],photos[photo]] = [photos[photo],photos[photo+1]];
        markDirty(); renderBlocks(); return;
      }
      if (action.startsWith('block-')) {
        const i = Number(index), blocks = state.editor.content;
        if (action === 'block-image') { await chooseImage(path => { blocks[i].src = path; markDirty(); renderBlocks(); }); return; }
        if (action === 'block-delete') {
          const block = blocks[i];
          if ((block.text || block.src || block.items?.join('') || block.images?.length) && !await ask('Supprimer ce bloc ?', 'Le bloc sera retiré de votre saisie. La dernière version enregistrée reste dans les sauvegardes.', 'Supprimer', true)) return;
          blocks.splice(i, 1);
        }
        if (action === 'block-copy') blocks.splice(i+1,0,structuredClone(blocks[i]));
        if (action === 'block-up' && i > 0) [blocks[i-1],blocks[i]] = [blocks[i],blocks[i-1]];
        if (action === 'block-down' && i < blocks.length-1) [blocks[i+1],blocks[i]] = [blocks[i],blocks[i+1]];
        markDirty(); renderBlocks(); return;
      }
      if (action.startsWith('format-')) {
        const textarea = $(`#block-text-${index}`), start = textarea.selectionStart, end = textarea.selectionEnd;
        const selected = textarea.value.slice(start,end) || (action === 'format-link' ? 'texte du lien' : 'texte');
        let replacement = action === 'format-bold' ? `**${selected}**` : `*${selected}*`;
        if (action === 'format-link') {
          openModal(`${modalHeader('Ajouter un lien', false)}${field('Adresse du lien', '<input id="link-url" class="input w-full" type="url" placeholder="https://…">')}${modalActions(button('cancel-dialog','Annuler','','btn btn-ghost') + button('confirm-dialog','Insérer le lien','','primary'))}`, 'max-w-md');
          const input = $('#link-url'); input.focus();
          const accepted = await new Promise(resolve => { dialogResolve = resolve; });
          if (!accepted) return;
          const url = input.value.trim();
          if (!/^https?:\/\/[^\s<>]+$/.test(url)) throw new Error('Le lien doit commencer par https:// ou http://.');
          replacement = `[${selected}](${url})`;
        }
        textarea.setRangeText(replacement,start,end,'select');
        state.editor.content[Number(index)].format = 'markdown';
        textarea.dispatchEvent(new Event('input', { bubbles:true })); textarea.focus(); return;
      }
      if (action === 'choose-cover') { await chooseImage(path => { state.editor.image = path; markDirty(); $('#cover-preview').innerHTML = coverHTML(path); $('#remove-cover').disabled = false; }); return; }
      if (action === 'remove-cover') { state.editor.image = ''; markDirty(); $('#cover-preview').innerHTML = coverHTML(''); control.disabled = true; return; }
      if (action === 'discard-editor') {
        if (!await ask('Abandonner les modifications ?', 'La saisie non enregistrée de cet article sera effacée. La version enregistrée sera conservée.', 'Abandonner', true)) return;
        removeScratch(scratchKey()); state.dirty = false; state.route = ''; await route(); return;
      }
      if (action === 'delete-article') {
        const article = state.articles.find(a => a.slug === slug);
        if (!await ask('Supprimer cet article ?', `« ${article.title} » sera retiré du blog. Une sauvegarde permettra de le récupérer. Ses images resteront dans la médiathèque.`, 'Supprimer', true)) return;
        await api(`articles/${encodeURIComponent(slug)}`, 'DELETE', { revision: article.revision });
        removeScratch(scratchKey(slug)); state.articles = await api('articles'); renderArticles(); updateNav(state.route); toast('Article supprimé. Vous pouvez le récupérer dans les sauvegardes.'); return;
      }
      if (action === 'duplicate-article') {
        const article = await api(`articles/${encodeURIComponent(slug)}`);
        const stem = slug.slice(0,85); let next = `${stem}-copie`, n = 2;
        while (state.articles.some(a => a.slug === next)) next = `${stem}-copie-${n++}`;
        const copy = await api('articles','POST',{ ...article, slug:next, title:`${article.title.slice(0,240)} (copie)`, status:'draft', featured:false, publishAt:'', date:localDate() });
        state.articles.push({ ...copy, blocks: copy.content.length });
        location.hash = `/edit/${copy.slug}`; toast('Une copie a été créée dans les brouillons.'); return;
      }
      if (action === 'upload') { $('#upload-input').click(); return; }
      if (action === 'media-detail') { mediaDetail(control.dataset.path); return; }
      if (action === 'pick-image') {
        const picker = state.picker, path = control.dataset.path;
        if (!picker) return;
        if (picker.multiple) {
          if (picker.selected.has(path)) picker.selected.delete(path);
          else { if (picker.selected.size >= picker.max) throw new Error(`Vous pouvez sélectionner ${picker.max} photos au maximum.`); picker.selected.add(path); }
          renderPicker(false);
        } else { const callback = picker.callback; closeModal(); callback([path]); }
        return;
      }
      if (action === 'picker-clear') { state.picker.selected.clear(); renderPicker(false); return; }
      if (action === 'picker-select-all') {
        const picker = state.picker, paths = [...new Set([...picker.selected, ...pickerItems().map(item => item.path)])];
        if (paths.length > picker.max) throw new Error(`La sélection dépasserait ${picker.max} photos. Choisissez les photos individuellement ou affinez la recherche.`);
        picker.selected = new Set(paths); renderPicker(false); return;
      }
      if (action === 'picker-confirm') {
        const { callback, selected } = state.picker; closeModal(); callback([...selected]); return;
      }
      if (action === 'replace-image') { $('#replace-input').click(); return; }
      if (action === 'copy-path') { await navigator.clipboard.writeText(state.selectedMedia.path); toast('Chemin copié.'); return; }
      if (action === 'delete-image') {
        const item = state.selectedMedia;
        if (!await ask('Supprimer cette image ?', `« ${item.name} » sera retirée de la médiathèque. Une sauvegarde sera conservée.`, 'Supprimer', true)) return;
        await api('media','DELETE',{ path:item.path, revision:item.revision }); await loadMedia(); renderMedia(); toast('Image supprimée.'); return;
      }
      if (action === 'setting-image') {
        const key = control.dataset.key;
        await chooseImage(path => {
          state.settings[key] = path; markDirty();
          if (key === 'welcomeImage') renderSettings(); else $(`#setting-${key}-preview`).src = imageURL(path);
        }); return;
      }
      if (action === 'clear-welcome-image') {
        state.settings.welcomeImage = ''; markDirty(); renderSettings(); return;
      }
      if (action === 'save-settings') {
        const invalid = $$('input, textarea', workspace).find(element => !element.checkValidity());
        if (invalid) { invalid.reportValidity(); return; }
        workspace.inert = true;
        try { state.settings = await api('settings','PUT',state.settings); state.dirty = false; toast('Réglages enregistrés. Ouvrez le blog pour voir le résultat.'); }
        finally { workspace.inert = false; }
        return;
      }
      if (action === 'restore') {
        if (!await ask('Annuler cette opération ?', 'Les fichiers concernés retrouveront leur version précédente. Une sauvegarde de leur état actuel sera aussi conservée.', 'Restaurer')) return;
        await api('restore','POST',{ id:control.dataset.id }); renderHistory(await api('history')); state.articles = await api('articles'); updateNav(state.route); toast('La version précédente a été restaurée.'); return;
      }
      if (action === 'check-edit') { const target = control.dataset.slug; closeModal(); location.hash = `/edit/${target}`; return; }
      if (action === 'check-site' || action === 'export') {
        if (state.dirty && !await ask('Vérifier la version enregistrée ?', 'Vos dernières modifications ne sont pas enregistrées. La vérification et l’export porteront sur la version enregistrée.', 'Continuer')) return;
        await showSiteCheck(action === 'export'); return;
      }
      if (action === 'export-confirmed') {
        control.disabled = true;
        try {
          const blob = await api('export','POST',{}), url = URL.createObjectURL(blob), link = document.createElement('a');
          link.href = url; link.download = 'sachaphoto-blog.zip'; link.click(); setTimeout(() => URL.revokeObjectURL(url),60000);
          closeModal();
          toast('Archive téléchargée. Une copie des fichiers publics est aussi disponible dans le dossier dist.');
        } finally { control.disabled = false; }
        return;
      }
      if (action === 'publish-open') { await openPublish(); return; }
      if (action === 'publish-confirmed') {
        control.disabled = true; control.textContent = 'Envoi en cours…';
        try {
          const result = await api('publish', 'POST', { message: $('#publish-message')?.value || '' });
          closeModal();
          toast(!result.published ? result.reason : result.deploys ? 'Envoyé sur GitHub. Le site en ligne sera à jour dans quelques minutes.' : `Envoyé sur la branche ${result.branch}. Fusionnez-la dans main pour mettre le site à jour.`);
        } finally { if (control.isConnected) { control.disabled = false; control.textContent = 'Mettre en ligne'; } }
        return;
      }
      if (action === 'stop') {
        storeScratch();
        if (!await ask('Arrêter le gestionnaire ?', state.dirty && !state.editor ? 'Les réglages modifiés n’ont pas été enregistrés. Ils seront perdus si vous arrêtez le gestionnaire.' : 'Relancez gerer-blog.bat pour revenir dans votre atelier. Une saisie d’article en cours reste conservée dans ce navigateur.', 'Arrêter')) return;
        await api('stop','POST',{}); state.dirty = false;
        workspace.innerHTML = emptyState('À bientôt dans l’atelier', 'Le gestionnaire est arrêté. Vous pouvez fermer cet onglet.<br>Pour le rouvrir, double-cliquez sur gerer-blog.bat.', '', 'h1'); return;
      }
    } finally { delete control.dataset.pending; }
  });
});
document.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' && !document.querySelector('dialog[open]')) {
    event.preventDefault();
    if (state.editor) run(saveArticle); else if (state.route === '/settings') $('[data-action="save-settings"]')?.click();
  }
});

async function start() {
  try {
    const session = await api('session'); state.token = session.token; state.root = session.root;
    state.articles = await api('articles');
    await route();
  } catch (error) {
    workspace.innerHTML = emptyState('Le gestionnaire est indisponible', `${esc(error.message)}<br>Double-cliquez sur gerer-blog.bat puis actualisez cette page.`, '', 'h1');
  }
}
setInterval(async () => {
  try {
    await api('health'); document.body.classList.remove('offline'); $('#connection').textContent = 'Sur cet ordinateur';
  } catch { document.body.classList.add('offline'); $('#connection').textContent = 'Relancez gerer-blog.bat'; }
}, 15000);
start();
