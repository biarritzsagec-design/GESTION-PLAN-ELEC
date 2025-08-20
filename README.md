# Sagec Plan Élec — V2 Ultra (Corrections)

## Ce qui a été corrigé / ajouté
- Lampe : la hauteur n’est plus affichée (considérée au plafond).
- PDF : import fiabilisé (MIME + extension), rendu haute résolution (scale 3) via PDF.js + worker CDN.
- Export HD : bouton “Télécharger PNG HD” exporte à la taille native du plan (pas flou).
- Suppression avancée :
  - Mode Sélectionner / Supprimer → clique un élément ou un circuit, puis Suppr pour l’enlever.
  - Mode Masque → peindre en blanc pour effacer des symboles déjà présents sur le plan d’origine.

## Déploiement
1. Mets ces fichiers à la racine de ton repo GitHub.
2. Vercel : Framework Other, Build vide, Output /.

## Raccourcis
- Zoom molette, Pan (mode “Déplacer plan” ou clic droit), Double‑clic pour terminer un circuit, Ctrl+Z / Ctrl+Y, Suppr.
