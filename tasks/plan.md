# Plan : M4 de l'upload au build

Source : `docs/specs/08-roadmap.md` (M4), `03-build-pipeline.md` (la lire en entier), `04-data-model.md`, `05-security.md` (webhook, zips), `02-operator.md`. Les plans précédents sont dans `tasks/archive/`.

Fini quand :
- la création d'un compte fait apparaître le namespace `tenant-<slug>` sans action manuelle ;
- un zip React passe de l'upload à `AWAITING_APPROVAL`, avec une PR dans `khoster-builds` et une image dans GHCR ;
- un zip piégé (zip-slip) finit en `INVALID` avec un motif lisible.

Le déploiement (approbation, merge, commit de la CR `App`) est M5 : M4 s'arrête à `AWAITING_APPROVAL`.

## Prérequis utilisateur

- Bloc 5 du TODO : GitHub App `khoster` (installée sur `khoster-builds` et `khoster-gitops`, clés dans Infisical `/khoster/github/*`) et l'App de dev `khoster-dev` sur `khoster-builds-dev` / `khoster-gitops-dev` avec un webhook smee.io. Nécessaire avant la tâche 2.
- Le PAT `read:packages` existe déjà (`/khoster/ghcr/PULL_TOKEN`, utilisé par la plateforme depuis M3) : il sert aussi au pull des images des tenants.

## Décisions

- Un seul client GitHub (`src/github/`) : Octokit + `@octokit/auth-app`, token d'installation mis en cache jusqu'à son expiration. Les tests n'appellent jamais GitHub : faux Octokit en mémoire (règle du projet), qui enregistre les appels.
- Tous les commits dans `khoster-gitops` passent par la file BullMQ `gitops`, concurrence 1 (spec 01, « Écritures concurrentes »). Un commit dont le contenu est identique au fichier existant n'est pas recréé.
- Push du code d'un utilisateur dans `khoster-builds` : API Git Data, en une seule création de tree.
  - `base_tree` = tree de `main` ; les fichiers de l'ancienne version du dossier `tenants/<u>/<a>/` absents de la nouvelle sont supprimés par des entrées `sha: null`.
  - Les fichiers texte UTF-8 de moins de 100 Ko passent en `content` dans le tree, sans appel `createBlob` : sinon un projet de quelques milliers de fichiers épuise les 5000 requêtes/heure du token d'installation. Les binaires passent par `createBlob`.
  - Si cette approche bute (taille de la requête, limites), écrire un ADR avant de changer de méthode.
- Upload : flux multipart lu avec busboy et envoyé tel quel vers Garage (`@aws-sdk/lib-storage`), jamais gardé en mémoire ni sur le disque de l'API. Pas de `FileInterceptor` multer.
- Décompression : `yauzl` (lecture entrée par entrée, attributs externes pour détecter les liens symboliques), en comptant les octets réellement écrits. Répertoire de travail du worker sur un `emptyDir` dédié (`sizeLimit` 512 Mi).
- Machine à états des releases : une table de transitions dans le code (`releases/transitions.ts`), seule porte d'entrée pour changer un statut, qui écrit aussi la ligne `release_events`. Testée unitairement transition par transition.
- Vérification du hostname : liste de noms réservés dans `packages/contracts` + hosts des Ingress existants du cluster, lus par l'API (ClusterRole en lecture seule sur `ingresses`). Désactivable en dev (`CLUSTER_CHECKS=false`).
- Limite de 4 apps par utilisateur (PRD), vérifiée côté API.
- Tenants : job `create-tenant` à l'inscription, et commande CLI `backfill-tenants` pour les comptes créés avant M4 (dont l'admin). Le `tenant.yaml` reprend le format de `khoster-gitops/tenants/test/tenant.yaml` (annotation de sync wave `-1`).
- Pull des images des tenants : `ClusterExternalSecret` (chart) qui crée `ghcr-pull-secret` dans tout namespace portant le label `khoster.mdlmr.fr/tenant`, même modèle que `templates/image-pull-external-secret.yaml`. L'opérateur ajoute `imagePullSecrets` aux Deployments des Apps.
- Variables de build seulement en M4 (scope `BUILD`, en clair, écrites dans `khoster.json`). Les variables runtime arrivent avec le déploiement (M5), les secrets en M6.
- Pas encore d'emails ni de job `reconcile-releases` : M5.

## Tâches

- [ ] 1. `feat(api): apps` : migration Prisma (`apps`, `env_vars`, `releases`, `release_events`, `webhook_deliveries`, voir `04-data-model.md`), CRUD des apps avec contrôle de propriété, validation du slug et du hostname, limite de 4 apps, schémas Zod dans `contracts`.
  Vérif : tests d'intégration, dont la matrice anonyme / autre utilisateur / propriétaire / admin, un hostname réservé ou déjà pris, la 5e app refusée.
- [ ] 2. `feat(worker): tenant provisioning` : module GitHub (App, token d'installation, faux Octokit), file `gitops`, job `create-tenant` déclenché à l'inscription, CLI `backfill-tenants`.
  Vérif : tests avec le faux Octokit (contenu du `tenant.yaml`, pas de commit si inchangé) ; en dev avec l'App `khoster-dev`, une inscription crée le fichier dans `khoster-gitops-dev`.
- [ ] 3. Repo `khoster-builds` (clone local `~/Code/khoster/khoster-builds`, encore vide) : `templates/{static,react,nextjs}/Dockerfile`, `templates/nginx/default.conf`, `.github/workflows/build.yaml`, README. Bases épinglées par digest, label `org.opencontainers.image.source` sur les images. Trois petits projets d'exemple dans `apps/api/test/fixtures/sites/` (monorepo).
  Vérif : chaque exemple, construit en local avec son template, tourne avec le contexte de sécurité de l'opérateur (`docker run --read-only --cap-drop ALL --user <uid> --tmpfs` sur les répertoires de `02-operator.md`) et répond en 200 sur le port 8080. L'utilisateur pousse le repo.
- [ ] 4. `feat(api): upload and validation` : route d'upload en flux vers Garage, table de transitions, job `process-upload` (validation, nettoyage, `khoster.json`, branche + PR via Git Data, annulation de la release ouverte précédente et fermeture de sa PR, suppression du zip).
  Vérif : fixtures malveillantes (zip-slip, zip bomb, lien symbolique, `index.html` absent, lockfile absent) → `INVALID` avec motif ; un zip valide produit un seul `createTree` avec les suppressions attendues (faux Octokit) ; test de chaque transition autorisée et refusée.
- [ ] 5. `feat(api): github webhook` : corps brut, signature HMAC à temps constant, dédoublonnage par `X-GitHub-Delivery`, `workflow_run` réussi → artefact `digest` → `AWAITING_APPROVAL` ; échoué → `BUILD_FAILED` avec le lien du run ; `pull_request` fermée sans merge → `CANCELLED` (ignorée si `merged: true` ou si la release est déjà `APPROVED` ou au-delà).
  Vérif : tests d'intégration avec des payloads signés et mal signés, rejoués, et la course merge / fermeture.
- [ ] 6. `feat(chart,operator): tenant images and cluster reads` : `imagePullSecrets` dans le builder Deployment de l'opérateur (+ `chart-sync`), `ClusterExternalSecret` du pull secret des tenants, ServiceAccount de l'API + ClusterRole en lecture sur `ingresses`, `ExternalSecret` des clés GitHub, `emptyDir` de travail du worker. Branche homelab : `external-secrets.io/ClusterExternalSecret` dans la whitelist de l'AppProject `khoster`, tags des images.
  Vérif : dry-run serveur sur le homelab ; `kubectl -n tenant-test get secret ghcr-pull-secret` après déploiement.
- [ ] 7. `feat(web): apps` : cartes des apps (design system), formulaire de création (nom, type, `outputDir` pour React, variables de build), page d'une app avec zone de dépôt et timeline de la release (rafraîchie toutes les 5 s via TanStack Query).
  Vérif : tests Testing Library du formulaire (validation Zod partagée) ; comparaison à l'œil avec `docs/design/reference.html`.
- [ ] 8. Vérification sur le cluster (avec l'utilisateur) : nouveau compte → `tenant-<slug>` apparaît ; zip React d'exemple → PR, image GHCR, release `AWAITING_APPROVAL` ; zip-slip → `INVALID`.

## Risques

| Risque | Mitigation |
|---|---|
| Un tenant créé automatiquement : ArgoCD tente l'App avant que l'opérateur ait créé le namespace | Le tenant `test` est passé sans aide en M2. Si un nouveau tenant reste bloqué sur `namespaces "tenant-x" not found` : `CreateNamespace=true` dans l'ApplicationSet, avec `managedNamespaceMetadata` portant `app.kubernetes.io/managed-by: khoster-operator` et `khoster.mdlmr.fr/tenant: <slug>` (sinon `ensure()` refuse le namespace), et `Namespace` dans la whitelist de `khoster-tenants` |
| Quota de requêtes de la GitHub App (5000/h) | Contenu texte inline dans le tree, un seul `createTree` par release, journaliser `x-ratelimit-remaining` |
| Minutes Actions d'un repo privé (2000 min/mois en gratuit) | Cache de dépendances dans `build.yaml`, journaliser la durée des builds |
| Webhook perdu : release bloquée en `BUILDING` | Accepté jusqu'à M5 (`reconcile-releases`) ; en attendant, GitHub permet de rejouer une livraison depuis les réglages de l'App |
| Le code non relu tourne dans la CI | Workflow sans secret, `GITHUB_TOKEN` limité à `contents: read` + `packages: write`, Dockerfiles lus depuis `main` (spec 03) |
| Images privées des tenants | `ClusterExternalSecret` + `imagePullSecrets` (tâche 6) avant tout déploiement en M5 |
