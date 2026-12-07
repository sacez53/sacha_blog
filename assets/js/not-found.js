/* ============================================================
   not-found.js — Page 404
   Propose les trois derniers articles publiés.
   ============================================================ */

document.addEventListener('DOMContentLoaded', async () => {
  const section = document.getElementById('not-found-latest');
  const list = document.getElementById('not-found-list');
  if (!section || !list) return;
  try {
    const [articles] = await Promise.all([fetchArticles(), loadImageManifest()]);
    const latest = articles.sort((a, b) => articleTimestamp(b) - articleTimestamp(a)).slice(0, 3);
    if (!latest.length) return;
    list.innerHTML = latest.map(renderArticleCard).join('');
    section.hidden = false;
  } catch (error) {
    console.error('Derniers articles indisponibles :', error);
  }
});
