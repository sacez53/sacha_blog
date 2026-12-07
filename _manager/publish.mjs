// « Mettre en ligne » : enregistre les fichiers du blog dans Git puis les envoie sur GitHub.
// Le déploiement GitHub Pages démarre ensuite tout seul depuis la branche main.
import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { UserError } from './store.mjs';

const DEPLOY_BRANCH = 'main';

function git(root, args, timeout = 60_000) {
  return new Promise((resolve, reject) => {
    // Sans terminal : Git ne doit jamais attendre une saisie invisible.
    execFile('git', args, { cwd: root, timeout, windowsHide: true, maxBuffer: 16 * 1024 * 1024,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' } }, (error, stdout, stderr) => {
      if (error) { error.stderr = String(stderr || ''); error.stdout = String(stdout || ''); reject(error); }
      else resolve(String(stdout));
    });
  });
}

/** Libellé lisible d'un fichier modifié. */
export function describeChange(relative) {
  let match;
  if ((match = relative.match(/^data\/articles\/([-a-z0-9]+)\.json$/i))) return `Article « ${match[1]} »`;
  if (/^data\/scheduled\/media\//.test(relative)) return 'Photo d’un article programmé (chiffrée)';
  if (/^data\/scheduled\//.test(relative)) return 'Article programmé (chiffré)';
  if (relative === 'data/articles.json') return 'Liste des articles';
  if (relative === 'data/site.json') return 'Réglages du blog';
  if (relative === 'assets/images/.gitignore') return 'Liste des photos non publiées';
  if (relative.startsWith('assets/images/')) return `Photo ${relative.slice('assets/images/'.length)}`;
  return relative;
}

const kinds = { A: 'ajouté', M: 'modifié', D: 'supprimé', R: 'renommé', '?': 'ajouté' };

export async function publishStatus(root) {
  let top;
  try { top = (await git(root, ['rev-parse', '--show-toplevel'])).trim(); }
  catch (error) {
    if (error.code === 'ENOENT') throw new UserError('Git n’est pas installé sur cet ordinateur. Installez Git depuis https://git-scm.com puis relancez le gestionnaire.', 503);
    throw new UserError('Ce dossier n’est pas relié à un dépôt Git.', 409);
  }
  if (fs.realpathSync(top).toLowerCase() !== fs.realpathSync(root).toLowerCase()) throw new UserError('Le dossier du blog n’est pas la racine de son dépôt Git.', 409);
  const branch = (await git(root, ['rev-parse', '--abbrev-ref', 'HEAD'])).trim();
  const entries = (await git(root, ['status', '--porcelain=v1', '-z', '--untracked-files=all'])).split('\0').filter(Boolean);
  const changes = [];
  for (let i = 0; i < entries.length; i++) {
    const code = entries[i].slice(0, 2), relative = entries[i].slice(3);
    if (code.startsWith('R') || code.startsWith('C')) i++; // l'ancien nom suit le nouveau
    const kind = kinds[code.trim()[0]] || 'modifié';
    changes.push({ path: relative, label: describeChange(relative), kind });
  }
  let upstream = null, ahead = 0, behind = 0;
  try {
    upstream = (await git(root, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'])).trim();
    const counts = (await git(root, ['rev-list', '--left-right', '--count', 'HEAD...@{u}'])).trim().split(/\s+/).map(Number);
    [ahead, behind] = counts;
  } catch {}
  return { branch, deployBranch: DEPLOY_BRANCH, changes, upstream, ahead, behind };
}

let running = false;
export async function publish(root, { message = '', checkSite } = {}) {
  if (running) throw new UserError('Une mise en ligne est déjà en cours.', 409);
  running = true;
  try {
    const status = await publishStatus(root);
    if (status.branch === 'HEAD') throw new UserError('Git n’est sur aucune branche. Revenez sur la branche main avant de mettre en ligne.', 409);
    if (!status.upstream) throw new UserError(`La branche ${status.branch} n’est pas reliée à GitHub.`, 409);
    if (!status.changes.length && !status.ahead) return { published: false, branch: status.branch, reason: 'Rien de nouveau à mettre en ligne.' };
    const report = checkSite?.();
    const errors = report?.issues?.filter(issue => issue.severity === 'error') || [];
    if (errors.length) throw new UserError(`Le site contient ${errors.length} erreur(s) qui bloqueraient le déploiement. Ouvrez « Vérifier le site » pour les corriger.`, 422);
    let commit = null;
    if (status.changes.length) {
      const subject = String(message).replace(/\s+/g, ' ').trim().slice(0, 120) || 'Mise à jour du blog depuis le gestionnaire';
      const body = status.changes.slice(0, 40).map(change => `- ${change.label} (${change.kind})`).join('\n') + (status.changes.length > 40 ? `\n- … et ${status.changes.length - 40} autre(s) fichier(s)` : '');
      await git(root, ['add', '--all', '--', '.']);
      try { await git(root, ['commit', '--quiet', '-m', subject, '-m', body]); }
      catch (error) {
        if (/user\.(?:name|email)|identity/i.test(error.stderr)) throw new UserError('Git ne connaît pas votre nom. Dans un terminal : git config --global user.name "Votre nom" puis git config --global user.email "votre@email".', 409);
        throw new UserError(`L’enregistrement Git a échoué : ${error.stderr.trim().split('\n').pop() || error.message}`, 500);
      }
      commit = (await git(root, ['rev-parse', '--short', 'HEAD'])).trim();
    }
    try { await git(root, ['push', '--quiet'], 180_000); }
    catch (error) {
      const detail = error.stderr || '';
      if (/rejected|non-fast-forward|fetch first/i.test(detail)) throw new UserError('GitHub contient des modifications absentes de cet ordinateur. Récupérez-les (git pull) puis recommencez. Vos fichiers sont enregistrés localement.', 409);
      if (/authentication|permission|denied|403|could not read/i.test(detail)) throw new UserError('GitHub a refusé l’envoi : connectez-vous à GitHub sur cet ordinateur (par exemple avec GitHub Desktop) puis recommencez. Vos fichiers sont enregistrés localement.', 401);
      if (error.killed) throw new UserError('L’envoi vers GitHub a pris trop de temps. Vérifiez la connexion puis recommencez. Vos fichiers sont enregistrés localement.', 504);
      throw new UserError(`L’envoi vers GitHub a échoué : ${detail.trim().split('\n').pop() || error.message}. Vos fichiers sont enregistrés localement.`, 502);
    }
    return { published: true, commit, branch: status.branch, deploys: status.branch === DEPLOY_BRANCH, files: status.changes.length };
  } finally { running = false; }
}

