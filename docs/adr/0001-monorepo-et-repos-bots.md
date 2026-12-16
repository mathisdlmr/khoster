# 0001 : monorepo et repos alimentés par la plateforme

Statut : accepté (2026-12-16)

## Contexte

La plateforme comporte un front, une API, un worker, un opérateur Go et un chart Helm. Elle doit aussi stocker le code des utilisateurs et l'état désiré de leurs sites.

## Décision

- `khoster` : monorepo de la plateforme (pnpm workspaces + module Go).
- `khoster-builds` : code des sites, une PR par release, écrit par la GitHub App.
- `khoster-gitops` : CRs `Tenant` et `App`, écrit par la GitHub App, lu par ArgoCD.

## Conséquences

- Une session Claude Code voit toute la plateforme dans un seul repo, et une modification de contrat front/API tient dans une seule PR.
- Les commits automatiques n'encombrent pas l'historique de la plateforme.
- Un repo par service a été écarté : il disperse le contexte et multiplie les CI à maintenir.
