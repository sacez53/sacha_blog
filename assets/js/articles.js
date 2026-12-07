/* ============================================================
   articles.js — Page liste des articles
   Recherche, filtres et pagination. L'état est gardé dans l'adresse
   (?q=…&categorie=…&mot-cle=…&page=…) pour partager une recherche
   et revenir en arrière avec le navigateur.
   ============================================================ */

const ARTICLES_PER_PAGE = 9;

/** Texte sans accents ni majuscules, pour une recherche tolérante. */
function normalizeSearch(value) {
  return String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('fr').trim();
}

/** Tous les mots recherchés doivent apparaître dans le titre, le résumé, la catégorie, les mots-clés ou l'auteur. */
function matchesSearch(article, query) {
  const words = normalizeSearch(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const haystack = normalizeSearch([article.title, article.excerpt, article.category, article.author, ...(Array.isArray(article.tags) ? article.tags : [])]
    .filter((value) => typeof value === 'string').join(' '));
  return words.every((word) => haystack.includes(word));
}

/** Découpe une liste en pages ; une page hors limites est ramenée dans l'intervalle. */
function paginate(items, page, size = ARTICLES_PER_PAGE) {
  const pages = Math.max(1, Math.ceil(items.length / size));
  const current = Math.min(Math.max(1, Number.parseInt(page, 10) || 1), pages);
  return { items: items.slice((current - 1) * size, current * size), page: current, pages };
}

/** Numéros affichés : premières, dernières et voisines de la page courante, avec des ellipses. */
function pageNumbers(page, pages) {
  const wanted = new Set([1, pages, page - 1, page, page + 1].filter((value) => value >= 1 && value <= pages));
  const sorted = [...wanted].sort((a, b) => a - b), result = [];
  sorted.forEach((value, index) => {
    if (index && value - sorted[index - 1] > 1) result.push('…');
    result.push(value);
  });
  return result;
}

document.addEventListener('DOMContentLoaded', async () => {
  const list = document.getElementById('all-articles-list');
  const heading = document.getElementById('all-articles-heading');
  const status = document.getElementById('articles-status');
  const pagination = document.getElementById('articles-pagination');
  const form = document.getElementById('article-search-form');
  const search = document.getElementById('filter-search');
  const category = document.getElementById('filter-category');
  const tag = document.getElementById('filter-tag');

  try {
    const [articles] = await Promise.all([fetchArticles(), loadImageManifest()]);
    articles.sort((a, b) => articleTimestamp(b) - articleTimestamp(a));

    const choices = (values) => [...new Set(values.filter(value => typeof value === 'string' && value.trim()))].sort((a,b) => a.localeCompare(b, 'fr'));
    if (category) category.innerHTML += choices(articles.map(article => article.category)).map(value => `<option value="${escapeHTML(value)}">${escapeHTML(value)}</option>`).join('');
    if (tag) tag.innerHTML += choices(articles.flatMap(article => Array.isArray(article.tags) ? article.tags : [])).map(value => `<option value="${escapeHTML(value)}">${escapeHTML(value)}</option>`).join('');

    let page = 1;
    const readAddress = () => {
      const params = new URLSearchParams(window.location.search);
      if (search) search.value = params.get('q') || '';
      // Une valeur absente de la liste revient à « Toutes ».
      if (category) { category.value = params.get('categorie') || ''; if (category.selectedIndex < 0) category.value = ''; }
      if (tag) { tag.value = params.get('mot-cle') || ''; if (tag.selectedIndex < 0) tag.value = ''; }
      page = Number.parseInt(params.get('page'), 10) || 1;
    };
    const address = (targetPage = page) => {
      const params = new URLSearchParams();
      if (search?.value.trim()) params.set('q', search.value.trim());
      if (category?.value) params.set('categorie', category.value);
      if (tag?.value) params.set('mot-cle', tag.value);
      if (targetPage > 1) params.set('page', String(targetPage));
      const query = params.toString();
      return `${window.location.pathname}${query ? `?${query}` : ''}`;
    };

    function render() {
      const query = search?.value || '';
      const visible = articles.filter(article => (!category?.value || article.category === category.value) &&
        (!tag?.value || (Array.isArray(article.tags) && article.tags.includes(tag.value))) && matchesSearch(article, query));
      const result = paginate(visible, page);
      page = result.page;
      if (list) {
        list.innerHTML = result.items.length ? result.items.map(renderArticleCard).join('') :
          `<li class="articles-empty">${articles.length ? 'Aucun article ne correspond à cette recherche.' : 'Aucun article publié pour le moment.'}</li>`;
        list.removeAttribute('aria-busy');
      }
      if (status) {
        const count = `${visible.length} article${visible.length > 1 ? 's' : ''}`;
        const filtered = query.trim() || category?.value || tag?.value;
        status.textContent = `${count}${filtered ? (visible.length > 1 ? ' trouvés' : ' trouvé') : ''}${result.pages > 1 ? ` · page ${result.page} sur ${result.pages}` : ''}`;
      }
      if (pagination) {
        pagination.hidden = result.pages < 2;
        const link = (target, label, extra = '') => `<a href="${escapeHTML(address(target))}" data-page="${target}" ${extra}>${label}</a>`;
        pagination.innerHTML = result.pages < 2 ? '' : `<ul role="list">
          <li>${result.page > 1 ? link(result.page - 1, '← Précédente', 'rel="prev"') : '<span class="pagination-disabled" aria-hidden="true">← Précédente</span>'}</li>
          ${pageNumbers(result.page, result.pages).map((value) => `<li>${value === '…' ? '<span aria-hidden="true">…</span>' :
            link(value, String(value), `aria-label="Page ${value}"${value === result.page ? ' aria-current="page"' : ''}`)}</li>`).join('')}
          <li>${result.page < result.pages ? link(result.page + 1, 'Suivante →', 'rel="next"') : '<span class="pagination-disabled" aria-hidden="true">Suivante →</span>'}</li>
        </ul>`;
      }
    }

    // Les filtres remplacent l'adresse ; changer de page crée une étape dans l'historique.
    const update = () => { page = 1; window.history.replaceState(null, '', address()); render(); };
    let timer;
    search?.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(update, 250); });
    form?.addEventListener('submit', (event) => { event.preventDefault(); clearTimeout(timer); update(); });
    category?.addEventListener('change', update);
    tag?.addEventListener('change', update);
    pagination?.addEventListener('click', (event) => {
      const target = event.target.closest('a[data-page]');
      if (!target || event.ctrlKey || event.metaKey || event.shiftKey || event.button) return;
      event.preventDefault();
      page = Number(target.dataset.page);
      window.history.pushState(null, '', address());
      render();
      heading?.focus();
      heading?.scrollIntoView?.({ block: 'start' });
    });
    window.addEventListener('popstate', () => { readAddress(); render(); });

    readAddress();
    render();
  } catch (err) {
    console.error('Erreur lors du chargement des articles :', err);
    if (list) {
      list.innerHTML = '<li>Impossible de charger les articles.</li>';
      list.removeAttribute('aria-busy');
    }
  }
});
