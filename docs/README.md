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

## Décisions (ADR)

Chaque décision prise pendant le cadrage a son fichier dans [adr/](adr/). Une session Claude qui veut revenir sur l'une d'elles doit d'abord écrire un nouvel ADR qui remplace l'ancien.

| ADR | Décision |
|---|---|
| [0001](adr/0001-monorepo-et-repos-bots.md) | Monorepo `khoster` + deux repos alimentés par la plateforme |
| [0002](adr/0002-format-des-urls.md) | URLs des sites en `<app>-<user>.mdlmr.fr` |
| [0003](adr/0003-build-sur-github-actions.md) | Builds sur GitHub Actions, Dockerfiles fournis par la plateforme |
| [0004](adr/0004-validation-par-pr.md) | Validation humaine par PR GitHub + approbation dans Khoster |
| [0005](adr/0005-operateur-go.md) | Opérateur Kubernetes en Go plutôt qu'un worker qui génère des values Helm |
| [0006](adr/0006-communication-entre-composants.md) | BullMQ entre processus Node, CRs Kubernetes entre l'API et l'opérateur |
| [0007](adr/0007-auth-jwt.md) | Auth JWT maison avec refresh token rotatif |
| [0008](adr/0008-email.md) | Resend en SMTP, templates React Email, Mailpit en local |
| [0009](adr/0009-secrets-des-apps.md) | Secrets runtime des apps dans Infisical, lus par ESO (remplacée par 0016) |
| [0010](adr/0010-tenant-egal-utilisateur.md) | Un tenant = un utilisateur, pas d'organisations en v1 |
| [0011](adr/0011-observabilite-existante.md) | Réutilisation de la stack d'observabilité du homelab |
| [0012](adr/0012-deploiement-de-la-plateforme.md) | La plateforme est déployée par une Application du repo homelab |
| [0013](adr/0013-garage-en-dev-local.md) | Garage plutôt que MinIO en dev local |
| [0014](adr/0014-cookie-refresh-path.md) | Cookie de refresh `__Host-` en `Path=/` |
| [0015](adr/0015-interfaces-admin-pgadmin-redisinsight.md) | pgAdmin et RedisInsight derrière Cloudflare Access |
| [0016](adr/0016-projet-infisical-des-tenants.md) | Projet Infisical dédié aux secrets des tenants, `ClusterSecretStore` `infisical-tenants` |
| [0017](adr/0017-variables-d-execution-a-chaud.md) | Variables d'exécution appliquées au site en ligne sans nouvelle release (job `sync-app`) |
| [0018](adr/0018-quotas-par-utilisateur.md) | Quotas réglables par utilisateur, écrits dans le Tenant, consommation lue dans Prometheus |

## Capacité

Les NUC ont environ 20 Go de mémoire libre. La plateforme en réserve environ 3 Go (Postgres 1 Go, api et worker 512 Mo chacun, web 256 Mo, Redis 256 Mo, opérateur 128 Mo, marge). Il reste de quoi faire tourner une soixantaine d'apps à 256 Mo, bien au-delà du besoin de quelques proches.

## Questions ouvertes

- Images GHCR privées : GHCR n'accepte pas forcément les tokens de GitHub App pour le pull. Un PAT classique `read:packages` est probablement nécessaire pour le pull secret des tenants. À vérifier au milestone M4.
- `CreateNamespace=true` d'ArgoCD dans un AppProject qui n'autorise pas `Namespace` : à vérifier. La spec actuelle fait créer les namespaces par l'opérateur, ce qui évite la question.
