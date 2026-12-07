export function isPublicationDue(article, now = Date.now()) {
  if (!article.publishAt) return true;
  const value = article.publishAt;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value))) {
    throw new Error(`Date de publication invalide : ${article.slug || article.title || 'article'}`);
  }
  return Date.parse(value) <= Number(now);
}

/** Minutes de lecture (220 mots par minute) ; les marques de mise en forme ne comptent pas. */
export function readingMinutes(content) {
  const texts = (Array.isArray(content) ? content : []).flatMap(block => block && typeof block === 'object'
    ? [block.text, ...(Array.isArray(block.items) ? block.items : [])] : []).filter(value => typeof value === 'string');
  const words = texts.join(' ').replace(/\[([^\]\n]+)\]\([^)\s]+\)/g, '$1').replace(/[*_#>]/g, ' ').trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 220));
}
