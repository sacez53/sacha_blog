/* ============================================================
   lightbox.js — Visionneuse plein écran des galeries
   Un clic sur une photo de galerie l'ouvre en grand. Flèches,
   touches ← → et glissement du doigt pour naviguer, Échap pour
   fermer ; le focus revient sur la photo d'origine.
   Sans JavaScript, le lien ouvre simplement l'image.
   ============================================================ */

(function () {
  let dialog, image, caption, counter, previous, next;
  let items = [], index = 0, opener = null, touchStart = null;

  function build() {
    dialog = document.createElement('dialog');
    dialog.className = 'lightbox';
    dialog.setAttribute('aria-label', 'Visionneuse de photos');
    dialog.innerHTML = `
      <figure class="lightbox-figure">
        <img class="lightbox-image" alt="">
        <figcaption class="lightbox-caption"></figcaption>
      </figure>
      <p class="lightbox-counter" aria-live="polite" aria-atomic="true"></p>
      <button type="button" class="lightbox-button lightbox-close" aria-label="Fermer la visionneuse"><span aria-hidden="true">×</span></button>
      <button type="button" class="lightbox-button lightbox-previous" aria-label="Photo précédente"><span aria-hidden="true">‹</span></button>
      <button type="button" class="lightbox-button lightbox-next" aria-label="Photo suivante"><span aria-hidden="true">›</span></button>`;
    document.body.appendChild(dialog);
    image = dialog.querySelector('.lightbox-image');
    caption = dialog.querySelector('.lightbox-caption');
    counter = dialog.querySelector('.lightbox-counter');
    previous = dialog.querySelector('.lightbox-previous');
    next = dialog.querySelector('.lightbox-next');

    dialog.querySelector('.lightbox-close').addEventListener('click', () => dialog.close());
    previous.addEventListener('click', () => show(index - 1));
    next.addEventListener('click', () => show(index + 1));
    // Un clic sur le fond sombre ferme la visionneuse.
    dialog.addEventListener('click', (event) => { if (event.target === dialog || event.target.classList.contains('lightbox-figure')) dialog.close(); });
    dialog.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowLeft') { event.preventDefault(); show(index - 1); }
      if (event.key === 'ArrowRight') { event.preventDefault(); show(index + 1); }
    });
    dialog.addEventListener('touchstart', (event) => { touchStart = event.touches.length === 1 ? event.touches[0].clientX : null; }, { passive: true });
    dialog.addEventListener('touchend', (event) => {
      if (touchStart === null) return;
      const distance = event.changedTouches[0].clientX - touchStart;
      touchStart = null;
      if (Math.abs(distance) > 50) show(index + (distance < 0 ? 1 : -1));
    });
    dialog.addEventListener('close', () => {
      document.documentElement.classList.remove('lightbox-open');
      image.removeAttribute('src');
      opener?.focus();
    });
  }

  function show(position) {
    index = (position + items.length) % items.length;
    const link = items[index];
    const thumbnail = link.querySelector('img');
    image.src = link.getAttribute('href');
    image.alt = thumbnail?.getAttribute('alt') || '';
    const text = link.closest('figure')?.querySelector('figcaption')?.textContent.trim() || '';
    caption.textContent = text;
    caption.hidden = !text;
    counter.textContent = items.length > 1 ? `Photo ${index + 1} sur ${items.length}` : '';
    previous.hidden = next.hidden = items.length < 2;
    opener = link;
  }

  document.addEventListener('click', (event) => {
    const link = event.target.closest('.photo-gallery a[href]');
    if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button) return;
    if (typeof HTMLDialogElement !== 'function') return;
    event.preventDefault();
    if (!dialog) build();
    items = [...link.closest('.photo-gallery').querySelectorAll('a[href]')];
    show(items.indexOf(link));
    document.documentElement.classList.add('lightbox-open');
    dialog.showModal();
    dialog.querySelector('.lightbox-close').focus();
  });
})();
