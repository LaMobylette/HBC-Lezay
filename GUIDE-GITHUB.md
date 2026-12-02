# Mettre l'appli HBC Lezay en ligne sur GitHub Pages

Une fois en place, GitHub fait tout seul tourner `Update.ps1` pour les quatre équipes (équipe 1 → `site/data.json`, équipe 2 → `site/data-2.json`, -15 → `site/data-3.json`, -13 → `site/data-4.json`) :

- toutes les 20 minutes du samedi 18h au dimanche 23h40,
- tous les jours vers 16h,
- à la demande.

S'il y a du nouveau (feuille de match, résultat, arbitres, vidéo), l'appli est republiée dans la minute. Ton PC n'a pas besoin d'être allumé et Claude n'intervient pas.

Adresse finale : `https://<ton-pseudo>.github.io/hbc-lezay/`

---

## 1. Créer un compte GitHub (gratuit)

Va sur https://github.com/signup et crée un compte. Le pseudo choisi apparaîtra dans l'adresse de l'appli.

## 2. Installer GitHub Desktop

1. Télécharge GitHub Desktop sur https://desktop.github.com et installe-le.
2. Connecte-toi avec ton compte GitHub (File > Options > Accounts > Sign in).

## 3. Envoyer le dossier sur GitHub

1. Dans GitHub Desktop : **File > Add local repository…**
2. Choisis le dossier `Documents\Appli HBC Lezay`.
3. Il indique que ce n'est pas encore un dépôt. Clique sur **create a repository**.
   - Name : `hbc-lezay`
   - Laisse le reste par défaut, puis clique sur **Create repository**.
4. En bas à gauche, écris un résumé (par exemple « Première version »), puis clique sur **Commit to main**.
5. En haut, clique sur **Publish repository**.
   - **Décoche « Keep this code private »**. Le dépôt doit être public : GitHub Pages et les passages automatiques ne sont gratuits et illimités qu'à cette condition.
   - Clique sur **Publish repository**.

## 4. Activer GitHub Pages

1. Sur github.com, ouvre ton dépôt `hbc-lezay`.
2. Va dans **Settings > Pages**.
3. Dans « Build and deployment > Source », choisis **GitHub Actions**.

## 5. Lancer la première mise à jour

1. Ouvre l'onglet **Actions** du dépôt. Si GitHub demande d'activer les workflows, accepte.
2. Clique sur **Mise à jour appli**, puis sur **Run workflow** (bouton à droite), puis encore **Run workflow**.
3. Le passage dure 5 à 10 minutes. Une fois terminé (coche verte), l'appli est en ligne à l'adresse `https://<ton-pseudo>.github.io/hbc-lezay/`.

Sur téléphone, ouvre cette adresse, puis :

- iPhone (Safari) : Partager > « Sur l'écran d'accueil »,
- Android (Chrome) : menu ⋮ > « Ajouter à l'écran d'accueil ».

L'appli s'ouvre alors comme une vraie appli.

---

## Bon à savoir

- **Délai** : GitHub retarde parfois les passages programmés de 5 à 15 minutes. En pratique, une feuille de match apparaît dans l'appli 20 à 40 minutes après sa mise en ligne sur le site FFHandball.
- **Forcer une mise à jour** : Actions > Mise à jour appli > Run workflow.
- **Changer les horaires** : fichier `.github/workflows/maj.yml`, lignes `cron`. Les heures y sont en UTC : Paris = UTC+1 en hiver, UTC+2 en été.
- **Modifier l'appli** (`site/index.html` ou les scripts) : fais d'abord **Fetch origin / Pull** dans GitHub Desktop pour récupérer les dernières données, puis modifie, **Commit**, et **Push**. La mise en ligne se fait toute seule.
- **Ne lance plus `Update.ps1` sur ton PC** sans avoir fait un Pull juste avant : sinon tes données locales et celles de GitHub divergent.
- **Intersaison** : si le dépôt ne reçoit aucune modification pendant 60 jours, GitHub met en pause les passages programmés. Pour les relancer à la rentrée : Actions > Mise à jour appli > **Enable workflow**.
- **Nouvelle saison** : les identifiants de compétition et de poule des deux équipes sont dans la table `$EQUIPES`, en tête de `Update.ps1`. Il faudra les mettre à jour, ainsi que le numéro de saison (`saison-2026-2027-22`).
- **Une seule équipe** : `powershell -ExecutionPolicy Bypass -File Update.ps1 -Equipe 2` (1, 2, 3 = -15, 4 = -13). Pour les jeunes, la poule de la phase en cours est trouvée automatiquement.
- **Public** : le code et `data.json` sont visibles par tous. Ce sont des données déjà publiques sur le site FFHandball, plus les évaluations d'arbitres.
- **Les PDF** des feuilles de match ne sont pas envoyés sur GitHub (fichier `.gitignore`). Les fichiers `.json` du dossier `cache` suffisent pour ne pas tout retélécharger.
