// Configuration Firebase de l'onglet Présentiel (voir GUIDE-PRESENTIEL.md).
// Si firebaseConfig vaut null, l'onglet propose seulement un mode démo (données sur l'appareil).
// Ces valeurs ne sont pas secrètes : la sécurité vient des règles Firestore (firestore.rules).
export const firebaseConfig = {
  apiKey: "AIzaSyAHaeIi2sv34SpiHyYIy0KgE0oobSSDF0c",
  authDomain: "hbc-lezay.firebaseapp.com",
  projectId: "hbc-lezay",
  storageBucket: "hbc-lezay.firebasestorage.app",
  messagingSenderId: "532655910202",
  appId: "1:532655910202:web:4088d961387f2ba72cf403"
};
// Rappels push : clé publique « Web Push » (console Firebase > Paramètres du projet > Cloud Messaging > Certificats Web Push).
// Tant qu'elle vaut null, l'option « Rappels » n'est pas proposée dans l'appli. Clé publique, pas secrète.
export const vapidKey = "BBeB8qu5OwaCsfTaNhfMdtJa8FYN585OHCujcvCfvZUfw95WLg295hvou1eJCnu_S7OylaO-qxkeGf36CvGdjIY";
