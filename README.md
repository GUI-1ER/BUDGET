# Budget – web app personnelle (PWA) · v1.1.0

Application de suivi de budget, installable sur téléphone, sans serveur. Les données restent **sur l'appareil** (stockage du navigateur).

## Fichiers
| Fichier | Rôle |
|---|---|
| `index.html` | Structure de l'app (barre du haut, onglets, bouton +) |
| `css/style.css` | Design (clair / sombre automatique) |
| `js/app.js` | Toute la logique : calculs, alertes, écrans, saisie, export |
| `manifest.webmanifest` | Nom, icône, mode plein écran pour l'installation |
| `sw.js` | Fonctionnement hors ligne (cache) |
| `icons/` | Icônes de l'app |

## Mise en ligne sur GitHub Pages (≈ 5 min, gratuit)
1. Crée un compte perso sur github.com, puis **New repository** → nom `budget` → *Public* → *Create*.
2. **Add file → Upload files** : glisse **le contenu** du dossier (pas le dossier lui-même) → *Commit changes*.
3. **Settings → Pages** → *Deploy from a branch* → branche `main`, dossier `/ (root)` → *Save*.
4. Après 1–2 min, l'adresse s'affiche : `https://<ton-pseudo>.github.io/budget/`.

> Le dépôt public ne contient que le **code** : tes données restent sur ton téléphone.

## Installation sur le téléphone
- **iPhone (Safari)** : ouvrir l'adresse → **Partager** → **Sur l'écran d'accueil**.
- **Android (Chrome)** : menu **⋮** → **Installer l'application**.

Utilise toujours l'app depuis l'icône installée.

## Sauvegarde
Réglages → **Exporter une sauvegarde** (.json) une fois par mois, à garder dans ton cloud perso. **Importer** restaure sur un nouveau téléphone. **Exporter les mouvements** produit un CSV pour Excel.

## Mettre à jour l'app
Remplacer les fichiers sur GitHub, puis changer la version dans `sw.js` (`const CACHE = 'budget-v1.1.1'`). Fermer/rouvrir l'app deux fois pour récupérer la nouvelle version.

> Les budgets par défaut ne s'appliquent qu'à une **première installation**. Si une ancienne version est déjà installée avec des données : exporter, puis ajuster les catégories dans Réglages (ou « Tout effacer » si les données ne sont pas importantes).

## Règles de calcul
- **Mois budgétaire** : chaque mouvement est rattaché au mois choisi à la saisie. Un revenu saisi à partir du 25 (réglable) est proposé sur le mois suivant.
- **Statuts** : normal < 75 % du budget · vigilance 75–100 % · dépassement > 100 % (seuil réglable). Une charge fixe n'alerte qu'en cas de dépassement.
- **Rythme trop rapide** (mois en cours, postes courants uniquement) : part consommée > part écoulée du mois + 10 pts (réglable). Les provisions sont exclues.
- **Provisions** (Voyage, Cadeaux, Voiture) : le budget non dépensé est reporté sur les mois suivants (un dépassement réduit le report). Option activable sur toute catégorie.
- **Épargne menacée** : projection de fin de mois = charges fixes + dépenses courantes extrapolées au rythme actuel (à partir de 25 % du mois) + autres postes au max(dépensé, budget). Alerte si revenu − projection < objectif d'épargne.
- **Objectif d'épargne** = somme des budgets des catégories Épargne (500 € par défaut).
- **Compteurs d'épargne** : solde = dernier solde constaté (ou solde de départ) + versements saisis depuis.

## Budgets par défaut (issus de la synthèse, modifiables)
- Fixes (1 001 €) : Loyer 765, Navigo 90, Salle de sport 26, Assurance auto 120.
- Variables (960 €) : Alimentation (commun) 350, Restaurant 150, Extra 50, Habits 80, Voyage 150*, Loisirs 50, Santé 20, Cadeaux 30*, Voiture 50*, Imprévus 30. (* provision)
- Épargne : précaution 500 € (objectif du compteur 6 000 €, hypothèse), PEA 0 € pour l'instant.
- Marge non affectée : 69 €.
