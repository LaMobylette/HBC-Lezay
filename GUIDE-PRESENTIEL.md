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
  - **Joueurs** : ajouter un joueur absent des feuilles de match, ou masquer ceux qui ont quitté le groupe.
- **Trois présentiels** : celui affiché suit l'équipe choisie sur l'accueil. Les **seniors** (équipes 1 et 2) ont un présentiel commun ; les **-15** et les **-13** ont chacun le leur. Chez les seniors, chaque événement est pour l'**Équipe 1**, l'**Équipe 2** ou **les deux** (choix « Pour » à la création). Chaque joueur voit les événements de son ou ses équipe(s), d'après les feuilles de match. Les joueurs ajoutés à la main ont une équipe choisie par le coach. Un joueur peut aussi répondre en renfort à un événement de l'autre équipe. Les filtres « Pour moi / Tout le club / Équipe 1 / Équipe 2 » sont en haut de l'onglet.
- **Matchs de championnat** : ceux des deux équipes apparaissent automatiquement, avec la salle et l'heure de départ calculées, sans rien créer.
- **Statistiques** : « 📊 Statistiques de présence » en bas de l'onglet. Elles comptent les présences par joueur aux entraînements et aux matchs passés.

## Bon à savoir

- Les joueurs n'ont pas de compte : n'importe qui ayant le lien peut répondre, comme sur un tableau partagé. Seuls les coachs connectés peuvent créer, modifier ou supprimer des événements.
- Les réponses s'affichent en temps réel chez tout le monde.
- Rappels sur téléphone : voir ci-dessous (à activer une fois).

---

## Activer les rappels push (une seule fois, environ 10 minutes)

Chaque soir vers 18h, les joueurs abonnés reçoivent une notification :
- la veille d'un match de leur équipe : coup d'envoi et heure de départ ou de rendez-vous ;
- pour les entraînements, matchs et événements des 2 prochains jours auxquels ils n'ont pas encore répondu.

Ils reçoivent un seul message par jour au maximum. Le coach abonné reçoit le point des réponses pour le lendemain. Les envois sont faits par GitHub Actions (`.github/workflows/rappels.yml`, script `rappels/envoi.mjs`).

1. **Clé Web Push** : dans la console Firebase, ⚙️ > **Paramètres du projet** > onglet **Cloud Messaging**. Dans « Certificats Web Push », clique sur **Générer une paire de clés**. Copie la clé affichée et envoie-la à Claude. Tu peux aussi la coller toi-même dans `site/firebase-config.js`, à la place de `null` dans `export const vapidKey = null;`, entre guillemets. Cette clé n'est pas secrète.
2. **Clé du compte de service** (secrète, ne jamais l'envoyer à personne) :
   1. Toujours dans les paramètres du projet, onglet **Comptes de service**, clique sur **Générer une nouvelle clé privée**. Un fichier `.json` est téléchargé.
   2. Sur GitHub, dans le dépôt : **Settings** > **Secrets and variables** > **Actions** > **New repository secret**.
   3. Nom : `FIREBASE_SA`. Valeur : tout le contenu du fichier `.json`. Clique sur **Add secret**.
   4. Supprime ensuite le fichier `.json` de ton ordinateur.
3. **Règles** : colle les nouvelles règles Firestore (Firestore Database > Règles > Publier).
4. **Essai** : sur GitHub, onglet **Actions** > **Rappels push** > **Run workflow**. Coche « essai » pour envoyer une notification de test à chaque téléphone abonné, ou « Simulation » pour voir les messages dans le journal sans rien envoyer. Le bilan (téléphones abonnés, messages envoyés, échecs) s'affiche en haut de la page du passage, sans nom de joueur.

Côté joueurs : **Mon espace** > **🔔 Activer les rappels**. Côté coach : **Espace coach** > **🔔 Activer les rappels**. Sur iPhone, l'appli doit d'abord être ajoutée à l'écran d'accueil (Partager > Sur l'écran d'accueil), puis ouverte depuis l'écran d'accueil. Le bouton **🔔 Tester l'affichage** vérifie que le téléphone affiche bien les notifications.

### Message à l'équipe et textes des rappels

**Espace coach** > **🔔 Notifications** (pour le groupe choisi sur l'accueil : seniors, -15 ou -13) :
- **Message à l'équipe** : titre, texte (300 caractères), destinataires (seniors, équipe 1 ou équipe 2 chez les seniors), envoi dès que possible ou à 18h. GitHub Actions est programmé toutes les 10 minutes en journée (environ 6h-23h50), mais espace souvent ses passages de 40 à 100 minutes : le message part au passage suivant, en général en moins d'une heure. Un message en attente peut être annulé. La liste montre à combien de téléphones chaque message est parti.
- **Textes des rappels** : titre et texte de la veille de match et de la relance, titre du point coach. Mots remplacés : `{prenom}`, `{match}`, `{heure}`, `{rdv}`, `{liste}`. Un aperçu s'affiche sous chaque champ. « Textes d'origine » remet les textes de départ.
