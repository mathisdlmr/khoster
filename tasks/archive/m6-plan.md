# Plan : M6 exploitation

Source : `docs/specs/08-roadmap.md` (M6), `00-prd.md`, `01-architecture.md` (rollback, suppression d'une app, flux réseau), `02-operator.md` (`secretsRef`), `04-data-model.md`, `05-security.md`, ADR 0009. Les plans précédents sont dans `tasks/archive/`.

Fini quand :
- un rollback remet une version déjà en ligne en moins de 2 minutes, sans build ni relecture ;
- une app Next.js lit un secret saisi dans le dashboard, sans que la valeur passe par Git ni Postgres ;
- les logs d'un site se lisent dans le dashboard ;
- une app puis un compte se suppriment depuis l'UI, sans `kubectl` ;
- l'admin lit le journal d'audit, chacun voit et révoque ses sessions.

## Prérequis utilisateur

- Projet Infisical `khoster-tenants` (environnement `prod`) et deux identités machine sur ce projet seulement : celle de l'API en écriture (secrets et dossiers), celle d'ESO en lecture.
- Dans le projet du homelab : `/khoster/infisical/CLIENT_ID`, `CLIENT_SECRET`, `PROJECT_ID` (API) et `/khoster/infisical-eso/CLIENT_ID`, `CLIENT_SECRET` (ESO). Avant le déploiement : une clé absente fait échouer toute la synchro de `khoster-secrets`.
- Branche homelab `feat/khoster-m6` : remplacer le `projectSlug` provisoire du store par le slug donné par Infisical avant le merge.

## Décisions

- Rollback ouvert à tout propriétaire (et à l'admin), sans nouvelle relecture : l'image a déjà été relue.
- Suppression d'un compte : admin seulement.
- Secrets : projet Infisical dédié `khoster-tenants`, chemins `/<user>/<app>/<KEY>`, `ClusterSecretStore` `infisical-tenants`. Le plan gratuit d'Infisical ne restreint pas une identité machine à un chemin : un projet à part isole les secrets des tenants de ceux de la plateforme. Nouvel ADR qui remplace 0009.

## Tâches

- [x] 1. `feat(api,web): rollback` : `POST /api/releases/:id/rollback` (propriétaire ou admin) sur une release `SUPERSEDED`. Nouvelle release `APPROVED` d'emblée, qui reprend l'image (`rollbackOf`) ; `approve-release` réécrit la CR sans merge ni tag ; suivi par `reconcile-releases`. Même règle que l'upload pour une release ouverte (annulée si annulable, 409 sinon). Audit `release.rolled_back`. Web : « Revenir à cette version » dans l'historique.
- [x] 2. `feat(api,web): delete an app end to end` : job gitops qui retire la CR de `khoster-gitops` et rafraîchit ArgoCD, release ouverte annulée. Web : suppression confirmée par la saisie du nom.
- [x] 3. `feat: secret variables` : ADR, client Infisical dans l'API (timeout), noms seuls en base, `secretsRef` sur la CR, `ExternalSecret` créé par l'opérateur et monté en `envFrom`, chart et branche homelab (`ClusterSecretStore` limité aux namespaces des tenants). Web : section « Secrets » en écriture seule.
  Fait : branche homelab `feat/khoster-m6` (store `infisical-tenants` et identifiants d'ESO lus depuis `/khoster/infisical-eso/*`). L'opérateur ne réécrit le spec de l'`ExternalSecret` que s'il diffère vraiment (ESO y ajoute des valeurs par défaut). À vérifier sur le vrai projet : le slug du projet (placeholder dans le store), la réponse d'Infisical à la création d'un dossier déjà présent, la suppression d'un dossier non vide (`forceDelete`).
- [x] 4. `feat(api,web): site logs` : `GET /api/apps/:id/logs`, requête LogQL construite par l'API seule, timeout 10 s ; `LOKI_URL` dans le chart. Web : onglet « Logs ».
  Fait : filtre sur le nom des pods (Alloy ne pose pas de label `app`), règle `khoster-api-to-loki` dans la branche homelab. Onglet affiché dès qu'une release a été en ligne.
- [x] 5. `feat(api,web): accounts` : sessions actives (liste, révocation, tout déconnecter) ; suppression d'un compte par l'admin (apps, secrets, tenant, audit anonymisé).
  Fait : page « Mon compte » (lien sur l'avatar). Pas d'IP dans les sessions : `refresh_tokens` ne la garde pas, le user agent suffit. Un compte admin ne se supprime pas (ses invitations et ses relectures appartiennent à l'historique des autres comptes).
- [x] 6. `feat(api,web): audit log` : `GET /api/audit` paginé et filtré, page `/admin/audit`.
- [x] 7. Vérification sur le cluster (avec l'utilisateur) : rollback, logs, sessions, suppression de compte et secrets validés.
