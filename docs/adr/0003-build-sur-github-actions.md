# 0003 : builds sur GitHub Actions avec des Dockerfiles fournis par la plateforme

Statut : accepté (2026-12-16)

## Contexte

Le cluster compte deux NUC et un seul etcd. Un build Node peut consommer plusieurs Go de RAM, et le code à builder n'a pas encore été relu au moment du build.

## Décision

- Les builds tournent sur GitHub Actions, dans le repo `khoster-builds`, et les images sont poussées sur GHCR.
- L'utilisateur choisit un type (statique, React, Next.js). Le Dockerfile vient de `templates/<type>/` sur `main`, jamais de la PR.
- Le workflow n'a aucun secret ; il dispose seulement de `packages: write`.

## Conséquences

- Aucune charge de build sur le homelab.
- Toutes les images sont non-root et compatibles PSS `restricted`.
- `khoster-builds` est privé, puisqu'il contient le code des utilisateurs. Les builds consomment donc le quota de minutes Actions des repos privés (2000 min/mois sur l'offre gratuite), à surveiller.
- Pas de Dockerfile personnalisé : les projets qui sortent des trois types ne sont pas supportés.
- Le build de Next.js en `next start` donne des images plus lourdes que `standalone` (optimisation en v2).
