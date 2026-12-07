/* ============================================================
   welcome.js — Page d'entrée du blog
   À la première visite de la session, l'accueil s'ouvre sur un
   écran plein format (photo, nom du blog, phrase, bouton Entrer).
   Chargé dans <head> pour masquer l'accueil avant son affichage.
   ============================================================ */

(function () {
  const KEY = 'blog-welcome-seen';
  const remember = () => { try { sessionStorage.setItem(KEY, '1'); } catch {} };
  let seen = true;
  try { seen = sessionStorage.getItem(KEY) === '1'; } catch {}
  if (seen || typeof HTMLDialogElement !== 'function') return;
  document.documentElement.classList.add('welcome-pending');
  // Sécurité : l'accueil ne reste jamais masqué si la page d'entrée ne peut pas s'ouvrir.
  setTimeout(() => document.documentElement.classList.remove('welcome-pending'), 4000);

  document.addEventListener('DOMContentLoaded', async () => {
    const dialog = document.getElementById('welcome');
    const reveal = () => document.documentElement.classList.remove('welcome-pending');
    if (!dialog || typeof dialog.showModal !== 'function') { reveal(); return; }

    // Textes et photo choisis dans le gestionnaire ; le contenu de la page sert de secours.
    try {
      const [settings] = await Promise.all([fetchJSON('data/site.json'), loadImageManifest()]);
      const text = document.getElementById('welcome-text');
      if (text && typeof settings.welcomeText === 'string' && settings.welcomeText.trim()) text.textContent = settings.welcomeText;
      const title = document.getElementById('welcome-title');
      if (title && typeof settings.title === 'string') title.textContent = settings.title;
      const image = settings.welcomeImage;
      if (typeof image === 'string' && /^assets\/images\/[^\s"'<>]+$/.test(image)) {
        dialog.insertAdjacentHTML('afterbegin', `<img class="welcome-image" ${imageAttributes(image, 'full')} alt="" fetchpriority="high" decoding="async">`);
        const photo = dialog.querySelector('.welcome-image');
        const loaded = () => photo.classList.add('is-loaded');
        if (photo?.complete) loaded(); else photo?.addEventListener('load', loaded, { once: true });
      }
    } catch (error) {
      console.error('Réglages de la page d’entrée indisponibles :', error);
    }

    const enter = dialog.querySelector('.welcome-enter');
    let leaving = false;
    function leave() {
      if (leaving) return;
      leaving = true;
      const instant = matchMedia('(prefers-reduced-motion: reduce)').matches;
      dialog.classList.add('is-leaving');
      setTimeout(() => dialog.close(), instant ? 0 : 450);
    }
    enter?.addEventListener('click', leave);
    // Échap entre aussi sur le blog, avec la même transition.
    dialog.addEventListener('cancel', (event) => { event.preventDefault(); leave(); });
    dialog.addEventListener('close', () => {
      remember();
      document.documentElement.classList.remove('welcome-open');
      dialog.remove();
    });

    document.documentElement.classList.add('welcome-open');
    dialog.showModal();
    reveal();
    enter?.focus();
  });
})();
