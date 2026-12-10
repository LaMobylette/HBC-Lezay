# Activer l'onglet Présentiel (Firebase)

L'onglet Présentiel a besoin d'une petite base de données partagée pour enregistrer les réponses des joueurs. On utilise **Firebase**, de Google. C'est gratuit pour un club : la limite gratuite est d'environ 50 000 lectures par jour. Compte une quinzaine de minutes, une seule fois.

Avant d'activer, tu peux essayer l'onglet en **mode démo** : les données restent alors sur le téléphone.

---

## 1. Créer le projet

1. Va sur https://console.firebase.google.com et connecte-toi avec ton compte Google.
2. Clique sur **Créer un projet** (ou « Ajouter un projet »).
   - Nom : `hbc-lezay`
   - Google Analytics : **désactive-le**, il ne sert à rien ici.
   - Clique sur **Créer le projet**.

## 2. Créer la base de données

1. Dans le menu de gauche : **Créer (Build) > Firestore Database > Créer une base de données**.
2. Emplacement : **europe-west9 (Paris)**, ou un autre emplacement en Europe.
3. Choisis **Démarrer en mode production**, puis **Créer**.
4. Ouvre l'onglet **Règles**. Efface tout, puis colle le contenu du fichier `firestore.rules` qui est dans le dossier de l'appli.
   - Dans la ligne `['TON-EMAIL@exemple.fr']`, mets **l'adresse e-mail du compte coach**, celle que tu vas créer à l'étape 3.
   - Clique sur **Publier**.

## 3. Créer le compte coach

1. Menu de gauche : **Créer (Build) > Authentication > Commencer**.
2. Dans l'onglet **Sign-in method**, choisis **Adresse e-mail/Mot de passe**, active le premier interrupteur, puis **Enregistrer**.
3. Dans l'onglet **Users**, clique sur **Ajouter un utilisateur**. Saisis l'e-mail mis dans les règles et un mot de passe, puis **Ajouter**.
   - Pour plusieurs coachs : crée un utilisateur par coach, et ajoute chaque e-mail dans les règles, par exemple `['a@x.fr', 'b@y.fr']`.
4. Dans l'onglet **Settings > Authorized domains** (Domaines autorisés), clique sur **Ajouter un domaine** et saisis `lamobylette.github.io`.

## 4. Relier l'appli à Firebase

1. En haut à gauche, clique sur ⚙️ > **Paramètres du projet**.
2. Dans « Vos applications », clique sur l'icône **Web** `</>`.
   - Surnom : `appli`. Ne coche pas « Firebase Hosting ».
   - Clique sur **Enregistrer l'application**.
3. Firebase affiche un bloc de code qui contient `const firebaseConfig = { apiKey: ..., authDomain: ..., ... };`. **Copie seulement ce bloc** et envoie-le à Claude. Tu peux aussi le coller toi-même dans `site/firebase-config.js`, à la place de `export const firebaseConfig = null;`. Garde bien le mot `export` devant.
   - Ces valeurs ne sont pas secrètes : elles se retrouvent dans toutes les applis web Firebase. La protection vient des règles de l'étape 2.
4. Dans GitHub Desktop : **Commit**, puis **Push**. L'appli en ligne est à jour 5 minutes plus tard environ.

---

## Utilisation

- **Joueurs** : ouvrir l'onglet Présentiel, toucher « Qui es-tu ? » et choisir son nom, une seule fois par téléphone. Ensuite, ✅ Présent / ❔ Incertain / ❌ Absent directement sur chaque événement. On peut ajouter un commentaire dans le détail de l'événement.
- **Coach** : en bas de l'onglet, « Espace coach », puis connexion avec l'e-mail et le mot de passe de l'étape 3. On peut alors :
  - **＋ Nouvel événement** : entraînement (récurrent par défaut, avec les jours de la semaine et des dates de début et de fin), match amical ou de coupe, ou événement (soirée, AG…), récurrent ou non ;
  - dans le détail d'une séance : **annuler cette séance**, **modifier cette séance** (heure, lieu, note) ou **toute la série** ;
  - répondre à la place d'un joueur (✅ ❔ ❌ à côté de son nom) ;
  - **Joueurs** : ajouter un joueur absent des feuilles de match, ou masquer ceux qui ont quitté le groupe ;
  - dans le détail d'un entraînement : **🎲 Préparer la séance**. Choisir la durée, 1 à 3 thèmes et l'intensité : le générateur propose une séance complète (échauffement, exercices du thème, jeu, retour au calme) adaptée à la catégorie d'âge et au nombre de joueurs attendus. Chaque exercice peut être remplacé (🔁), allongé, déplacé ou retiré. La séance enregistrée est visible par les joueurs, sauf si la case est décochée ;
  - **📋 Exercices** : la bibliothèque, consultable par tous. Le coach peut y créer ses propres exercices, que le générateur utilise aussi.
- **Trois présentiels** : celui affiché suit l'équipe choisie sur l'accueil. Les **seniors** (équipes 1 et 2) ont un présentiel commun ; les **-15** et les **-13** ont chacun le leur. Chez les seniors, chaque événement est pour l'**Équipe 1**, l'**Équipe 2** ou **les deux** (choix « Pour » à la création). Chaque joueur voit les événements de son ou ses équipe(s), d'après les feuilles de match. Les joueurs ajoutés à la main ont une équipe choisie par le coach. Un joueur peut aussi répondre en renfort à un événement de l'autre équipe. Les filtres « Pour moi / Tout le club / Équipe 1 / Équipe 2 » sont en haut de l'onglet.
- **Matchs de championnat** : ceux des deux équipes apparaissent automatiquement, avec la salle et l'heure de départ calculées, sans rien créer.
- **Statistiques** : « 📊 Statistiques de présence » en bas de l'onglet. Elles comptent les présences par joueur aux entraînements et aux matchs passés.

## Bon à savoir

- Les joueurs n'ont pas de compte : n'importe qui ayant le lien peut répondre, comme sur un tableau partagé. Seuls les coachs connectés peuvent créer, modifier ou supprimer des événements.
- Les réponses s'affichent en temps réel chez tout le monde.
- Pas encore de notifications ni de rappels sur téléphone.
