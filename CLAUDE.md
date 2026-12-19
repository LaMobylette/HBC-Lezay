# Appli HBC Lezay — consignes du projet

Appli web (PWA) du club de handball de Lezay : matchs, classements, stats des joueurs, présentiel.
En ligne sur https://lamobylette.github.io/HBC-Lezay/ (dépôt GitHub public LaMobylette/HBC-Lezay).
Répondre en français.

## Règles de l'utilisateur (à respecter sans redemander)

- **Publier après chaque modification vérifiée**, sans demander :
  `powershell -NoProfile -ExecutionPolicy Bypass -File .\Publier.ps1 "<message clair en français>"`.
  - Un envoi par modification aboutie, pas à chaque étape intermédiaire.
  - Vérifier avant (navigateur, aucune erreur console).
  - Dire dans la réponse que c'est publié.
  - Si le push redemande une connexion GitHub, relancer le script dans le terminal intégré pour que l'utilisateur se reconnecte.
- **Dépôt public** : aucune donnée personnelle dans un fichier suivi par Git (e-mail, nom…). Les infos privées vont dans `CLAUDE.local.md` et `firestore-coach.rules`, tous deux gitignorés. Publier.ps1 refuse d'envoyer si `firestore-coach.rules` est suivi : ne jamais contourner ce garde-fou.
- **Design actuel gardé** : bleu terrain `#2a5bd7`, jaune `#ffc531`, polices Bricolage Grotesque + Nunito, cartes arrondies. Les 4 refontes proposées le 2026-12-10 ont toutes été refusées. Faire évoluer dans ce style ; ne pas reproposer de refonte sans demande.
- **Zoom bloqué volontairement** (`user-scalable=no` + script gesturestart/touchmove en tête de `site/index.html`). Ne pas le retirer ni le reproposer lors d'audits ; compenser par des textes lisibles et de bons contrastes.
- **Encarts affichés tout de suite** : aucun encart ne doit attendre le réseau ou Firebase.
  - Afficher d'abord la copie locale : cache du service worker pour `data*.json`, localStorage `hbc-pres-cache` pour le présentiel, `hbc-treve-cache` pour le défi trêve.
  - Puis mettre à jour sur place à l'arrivée des données en ligne (même position de défilement, sans rejouer l'animation : classe `no-rise`).
  - Si l'utilisateur enregistre avant que Firebase soit prêt, afficher « Connexion en cours ».
- **Toute nouvelle fonction doit marcher pour les 4 équipes.**
- **Ne pas lancer Update.ps1 en local**, sauf pour un test, puis remettre les données (`git checkout -- site cache`). Le bot GitHub commite `site/data*.json` et `cache/` ; des données locales créent des conflits.
- Tester une nouvelle équipe dans une copie du dossier (scratchpad), pas dans le projet.

## Équipes (table `$EQUIPES` en tête d'Update.ps1)

| N° | Équipe | Fichier |
|---|---|---|
| 1 | Excellence Régionale Masculine poule C (seule avec playlist vidéo) | `site/data.json` |
| 2 | HBC Lezay 2, Pré-Région Masculine 79 | `site/data-2.json` |
| 3 | RT Lezay-Avenir Brioux U15M | `site/data-3.json` |
| 4 | RT Lezay-Avenir Brioux U13M | `site/data-4.json` |

- Les jeunes ont `poule='auto'` : la poule la plus récente contenant LEZAY. Pas d'arbitres désignés chez eux.
- Nouvelle saison : mettre à jour les identifiants dans `$EQUIPES`.
- Accueil : 4 boutons (localStorage `hbc-equipe`). Onglet Vidéos seulement pour l'équipe 1.
- Pronostics des -15 et -13 : réservés au coach connecté. Toute vue avec des pronostics passe par `canPred()`.

## Présentiel (Firebase)

- Code dans `site/presentiel.js` + `presentiel.css`, config dans `site/firebase-config.js`, règles dans `firestore.rules`, guide `GUIDE-PRESENTIEL.md`.
- Un présentiel par groupe :
  - seniors commun (équipes 1 + 2 ; événements `seniors`, `1` ou `2` ; anciens événements sans équipe = seniors) ;
  - -15 seul (`3`) ;
  - -13 seul (`4`).
- « Qui es-tu ? » mémorisé par groupe (`hbc-moi`, `hbc-moi-3`, `hbc-moi-4`).
- Le coach se connecte par Firebase Auth. Son e-mail est en liste blanche dans les règles, mais jamais dans le dépôt : `firestore.rules` garde `TON-EMAIL@exemple.fr`.
- À chaque changement de `firestore.rules`, régénérer `firestore-coach.rules` (local) avec l'e-mail (voir `CLAUDE.local.md`) et donner le contenu prêt à coller.
- Les blessures (données de santé) sont lisibles par le coach seulement et ne sont jamais gardées en cache local.
- Rappels push : abonnements dans `abonnements/ab_…` (identifiant secret gardé sur le téléphone), envoi chaque soir vers 18h par `.github/workflows/rappels.yml` → `rappels/envoi.mjs` (firebase-admin, secret GitHub `FIREBASE_SA`). L'option n'apparaît que si `vapidKey` est rempli dans `site/firebase-config.js`. Notifications affichées par `site/sw.js` (événement `push`).
- Notifications du coach (Espace coach > 🔔 Notifications, `viewNotifs`) : messages à l'équipe dans `annonces/` (envoyés par `rappels.yml`, programmé toutes les 10 min de 5h à 21h50 UTC avec `--auto`, en réalité espacé de 40 à 100 min par GitHub ; rappels du soir au premier passage entre 18h et 21h Paris) et textes des rappels dans `config/rappels_<groupe>`. `TXT_DEF` et le remplacement des mots `{…}` existent en double (presentiel.js et envoi.mjs) : les garder identiques. Journaux et annotations du workflow : jamais de nom de joueur (dépôt public), abonnés numérotés.
- Pas de générateur de séances ni de bibliothèque d'exercices : retirés le 2026-12-11 à la demande de l'utilisateur, ne pas les reproposer.

## Mise à jour des données et publication

- **`.github/workflows/maj.yml`** (runner Windows) lance `Update.ps1 -Equipe N` pour les 4 équipes :
  - complet à **10h et 20h heure de Paris** : le job `quand` filtre l'heure de Paris, les crons UTC sont doublés été/hiver ;
  - rapide **toutes les 10 min le samedi et le dimanche** : une équipe sans match en attente de score ou de feuille est sautée ;
  - publie seulement si `Compare-Data` (Python sur le runner, sinon PowerShell) voit du nouveau, sans tenir compte de `maj` ni de l'ordre.
  - Un passage complet prend environ 2 min, grâce aux téléchargements en parallèle (`Invoke-HttpMany`, `Get-FfhbBlocks` dans Ffhb.ps1) et à `Save-FdmPdf` : une feuille absente (404) n'est pas réessayée, le passage suivant revérifie.
  - Ne pas toucher au calcul des stats pour gagner du temps : la qualité prime.
- **`.github/workflows/publier-site.yml`** (ubuntu) : un push sur `site/**` publie le site tel quel en moins d'une minute. La préparation et la mise en ligne sont dans deux jobs séparés : dans un seul job, l'artefact `github-pages` était introuvable.
- Les deux déploiements partagent la file de concurrence `pages-deploy`.
- Git n'est pas dans le PATH : Publier.ps1 utilise le git de GitHub Desktop. Il fait add -A, commit, pull --rebase, push.
- Si un passage GitHub échoue, chercher d'abord des marques de conflit (`^<<<<<<<`) dans `cache/` et `site/data*.json`.
- Suivre un passage avec `Invoke-RestMethod https://api.github.com/repos/LaMobylette/HBC-Lezay/actions/runs` (en-tête `User-Agent`).

## Fichiers

- `site/index.html` : toute l'appli (vues, stats, prédictions).
- `site/sw.js` : service worker. Pages et données : réseau d'abord ; logos et polices : cache d'abord.
- `Update.ps1` : calendrier, feuilles de match (PDF → `PdfText.ps1`), stats, infos pratiques, coupe.
- `Ffhb.ps1` : API FFHandball chiffrée (base64 + XOR avec la clé `data-cfk`), via curl.exe.
- `Referees.ps1` : évaluation des arbitres. `Videos.ps1` : playlist YouTube.
- Scripts PowerShell en UTF-8 avec BOM (Windows PowerShell 5.1). Lire/écrire avec `-Encoding utf8`.
