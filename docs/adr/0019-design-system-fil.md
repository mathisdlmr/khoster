# 0019 : design system « Fil »

Statut : accepté (2026-12-23). Remplace la direction « Kiosque Quotidien » de la spec 07.

## Contexte

La première charte (violet, tuiles pastel, barre flottante en pilule) paraissait générique et peu travaillée. Huit propositions en HTML/CSS ont été comparées sur les mêmes écrans et les mêmes données (`docs/design/propositions/`), à partir d'un état des lieux de l'interface (`docs/design/etat-des-lieux-ui.md`).

## Décision

- La proposition 6, « style Meta », est retenue : fil de panneaux blancs sur fond gris, bleu unique, Figtree. La spec 07 est réécrite en conséquence.
- La barre blanche à onglets centrés de la maquette ressemblait trop à Facebook. Elle est remplacée par une barre de la couleur de la page, avec les liens en texte à gauche. Une version sombre a été essayée puis écartée, trop marquée.
- Ni logo ni police propriétaire de Meta : seulement une structure familière.
- Les noms des tokens shadcn restent les mêmes, seules leurs valeurs changent. Les composants gardent leur comportement.
- Les ombres sont admises, limitées à celle d'un panneau. Les logs suivent le thème.

## Conséquences

- Sous 900 px, les liens restent accessibles sur une ligne défilante, alors que l'ancienne barre masquait les liens.
- L'admin interroge la file de relecture toutes les 30 s depuis toutes les pages, pour le compteur de la barre.
- `docs/design/reference.html` ne sert plus de référence.
- Les emails (`packages/emails`) reprennent les couleurs du thème clair.
