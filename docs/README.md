# Khoster : cahier des charges

Khoster est une plateforme d'hébergement web simplifiée, auto-hébergée sur le homelab k3s. Les utilisateurs, invités par l'administrateur, déposent le code de leur site sous forme de zip. Une CI GitHub en fait une image Docker, l'administrateur relit le code et valide, puis la plateforme déploie le site sur `<app>-<user>.mdlmr.fr`.

Ces fichiers sont destinés à être copiés dans `docs/` du monorepo `khoster` quand il sera créé.

## Specs

| Fichier | Contenu |
|---|---|
| [specs/00-prd.md](specs/00-prd.md) | Produit : problème, utilisateurs, fonctionnalités v1/v2, critères de succès |
| [specs/01-architecture.md](specs/01-architecture.md) | Composants, stack, structure des repos, flux de bout en bout |
| [specs/02-operator.md](specs/02-operator.md) | Opérateur Go : CRDs `Tenant` et `App`, ressources générées, statuts |
| [specs/03-build-pipeline.md](specs/03-build-pipeline.md) | Upload du zip, repo `khoster-builds`, CI, validation, cycle de vie d'une release |
| [specs/04-data-model.md](specs/04-data-model.md) | Schéma PostgreSQL |
| [specs/05-security.md](specs/05-security.md) | Modèle de menace, auth, isolation des tenants, secrets |
| [specs/06-engineering.md](specs/06-engineering.md) | Conventions de code, tests, CI, dev local, observabilité de la plateforme |
| [specs/07-design-system.md](specs/07-design-system.md) | Charte « Kiosque Quotidien » : tokens, typo, icônes, composants |
| [specs/08-roadmap.md](specs/08-roadmap.md) | Milestones et ordre de réalisation |

## Runbooks

| Fichier | Contenu |
|---|---|
| [runbooks/postgres-restore.md](runbooks/postgres-restore.md) | Vérifier les sauvegardes de Postgres, tester une restauration, restaurer après une perte |

## Capacité

Les NUC ont environ 20 Go de mémoire libre. La plateforme en réserve environ 3 Go (Postgres 1 Go, api et worker 512 Mo chacun, web 256 Mo, Redis 256 Mo, opérateur 128 Mo, marge). Il reste de quoi faire tourner une soixantaine d'apps à 256 Mo, bien au-delà du besoin de quelques proches.
