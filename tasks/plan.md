# Plan : M5 de l'approbation au site en ligne

Source : `docs/specs/08-roadmap.md` (M5), `03-build-pipeline.md` (« Approbation et refus », « Cycle de vie d'une release »), `01-architecture.md` (parcours d'une release, flux réseau), `02-operator.md` (statut des CRs), `00-prd.md` (notifications). Les plans précédents sont dans `tasks/archive/`.

Fini quand :
- une release passe de `AWAITING_APPROVAL` à `LIVE` depuis l'UI, sans `kubectl`, en moins de 2 minutes, et l'utilisateur reçoit l'email ;
- un refus finit en `REJECTED` et un déploiement cassé en `DEPLOY_FAILED`, chacun avec son email.

C'est la version de démonstration. Le rollback, les secrets et les logs sont en M6.

## Prérequis utilisateur

- Bloc 6 du TODO, étape 1 : générer le token du rôle ArgoCD, après le merge de la PR homelab de la tâche 5 et avant la tâche 7.

## Décisions

- Refresh ArgoCD par l'API ArgoCD, avec un rôle dédié (choix de l'utilisateur : pas de droit `patch` sur les Applications du namespace `argocd`).
  - Rôle `khoster-worker` dans l'AppProject `khoster-tenants`, policy `p, proj:khoster-tenants:khoster-worker, applications, get, khoster-tenants/*, allow`. Il ne voit que les Applications `tenant-*`.
  - Le refresh est un `GET /api/v1/applications/tenant-<slug>?refresh=normal` sur `argocd-server.argocd.svc` : `get` suffit. La spec prévoyait `get` et `sync`, on ne donne que `get`.
  - Token dans Infisical `/khoster/argocd/TOKEN`, lu par le worker via `khoster-secrets` (`ARGOCD_TOKEN`). Désactivable en dev et dans les tests (`ARGOCD_URL` vide : pas d'appel).
  - Application absente (404, tenant tout neuf) : warning journalisé, le job continue ; l'ApplicationSet la créera et la synchronisera à son passage suivant.
- Pas de watch dans l'API (écart à la spec 01). Le job répétable `reconcile-releases` du worker, toutes les 15 s, suit les déploiements et rattrape les webhooks perdus :
  - `DEPLOYING` : lit la CR `App`. Condition `Ready` vraie et `status.observedImage` égale à l'image de la release → `LIVE`. Raison `RolloutFailed`, ou plus de 10 min en `DEPLOYING` → `DEPLOY_FAILED` avec le motif.
  - `BUILDING` depuis plus de 15 min : interroge le run GitHub Actions de la PR et applique le même traitement que le webhook (fonction partagée, pas de copie).
  - Un seul mécanisme, sans connexion longue à maintenir ni à relancer ; 15 s reste très en dessous des 2 min du PRD.
- Lecture des CRs : le worker monte le ServiceAccount `khoster-api` (lecture seule), dont le ClusterRole gagne `get` et `list` sur `apps.khoster.mdlmr.fr`. `ClusterService` (déjà là) gagne la lecture d'une `App`.
- `LIVE` dans une seule transaction : la release `LIVE` précédente passe à `SUPERSEDED`, `apps.current_release_id` pointe sur la nouvelle.
- `approve-release` (file `gitops`, concurrence 1), idempotent à chaque étape (spec 03) :
  1. merge squash de la PR (déjà mergée : on continue) ;
  2. tag Git `<user>-<app>-r<n>` sur `khoster-builds` (déjà présent : on continue) ;
  3. écriture de `tenants/<user>/apps/<app>.yaml` dans `khoster-gitops`, au format de `khoster-gitops/tenants/test/apps/hello.yaml` : image épinglée par digest, `release`, hostname, variables `RUNTIME` (pas de commit si contenu identique) ;
  4. refresh ArgoCD ;
  5. `APPROVED` puis `DEPLOYING`.
- Approbation : la release passe à `APPROVED` dans la requête HTTP, pas dans le job (décidé pendant la tâche 1). Un upload ou une annulation simultanés reçoivent un 409 ; sinon une release annulée après le merge finirait dans gitops. Le job `approve-release` fait `APPROVED → DEPLOYING`.
- Une release bloquée en `APPROVED` (job `approve-release` en échec après ses 5 tentatives) bloque les uploads de l'app : `reconcile-releases` (tâche 2) relance le job en échec.
- `GET /api/releases/pending` (admin) : la file d'approbation, ajoutée à la tâche 1 pour l'écran de la tâche 6. La taille de l'image n'est enregistrée nulle part (spec 03, écran d'approbation) : non affichée, à décider.
- Refus : commentaire obligatoire, posté sur la PR qui est fermée, release `REJECTED`. Le webhook `pull_request` fermée qui suit est déjà ignoré pour une release au-delà d'`AWAITING_APPROVAL` (M4) : le vérifier pour `REJECTED`.
- Variables `RUNTIME` en clair dans la CR `App` (`spec.env`), Next.js seulement, prises au moment de l'approbation (une modification s'applique à la release suivante). `HOME`, `NODE_ENV` et `PATH` sont réservés : l'image Next.js en dépend (`HOME=/tmp`, seul dossier inscriptible). Les secrets restent en M6 (ADR 0009).
- Emails (PRD) : release à valider (aux admins actifs), release en ligne, refusée avec le motif, build en échec avec le lien du run, déploiement en échec. Un seul template `release` à cinq variantes (`kind`) dans `packages/emails`, envoyé par la file de notifications existante. La file d'approbation du web sera sur `/admin/releases` (lien des emails aux admins).
- Specs à corriger dans la même PR que le code concerné : `01-architecture.md` (parcours étape 6 et flux « api → Kubernetes » : plus de watch ; flux « worker → ArgoCD » : `get` seul), `03-build-pipeline.md` (`reconcile-releases` toutes les 15 s), `05-security.md` si la ligne du token change.

## Tâches

- [x] 1. `feat(api): approve and reject releases` : routes admin `POST /api/releases/:id/approve` et `/reject` (commentaire obligatoire, schémas Zod dans `contracts`), job `approve-release`, refus.
  Vérif : tests avec le faux Octokit (appels de merge, tag, fichier GitOps attendu) ; rejeu sur une PR déjà mergée et un tag existant ; matrice d'accès (seul l'admin approuve) ; course approbation / nouvel upload.
- [x] 2. `feat(worker): track deployments` : lecture de la CR `App`, client ArgoCD (refresh, appelé aussi par `approve-release`), job répétable `reconcile-releases`, transitions `LIVE` / `SUPERSEDED` / `DEPLOY_FAILED`, rattrapage des `BUILDING` et relance des `approve-release` en échec.
  Vérif : tests table-driven de la décision à partir d'un statut d'App (prête, image ancienne, `RolloutFailed`, délai dépassé, CR absente) ; test d'intégration du passage `LIVE` avec la release précédente `SUPERSEDED`.
- [x] 3. `feat(api): runtime variables` : scope `RUNTIME` dans le CRUD des variables et dans la CR écrite par `approve-release`.
  Vérif : le fichier GitOps contient les variables `RUNTIME` et jamais les `BUILD` ; validation du nom (`^[A-Z_][A-Z0-9_]*$`, comme la CRD).
- [x] 4. `feat(emails): release notifications` : les 5 templates et leurs déclencheurs dans les transitions.
  Vérif : tests de rendu dans `packages/emails` ; un test par transition qui vérifie le job de notification mis en file.
- [x] 5. `feat(chart)` + branche homelab : le worker monte le SA `khoster-api` (`automountServiceAccountToken: true`) ; `get`/`list` sur `apps.khoster.mdlmr.fr` dans le ClusterRole de l'API ; `ARGOCD_TOKEN` dans l'`ExternalSecret` ; sortie du namespace `khoster` vers `argocd-server` dans la CiliumNetworkPolicy. Homelab : rôle `khoster-worker` dans l'AppProject `khoster-tenants`.
  Vérif : `helm template` validé en dry-run serveur sur le homelab, sans avertissement PSS ; après le merge de l'utilisateur, `argocd proj role list khoster-tenants` montre le rôle.
  Fait : pas de règle réseau à ajouter (`argocd-server` accepte toute entrée, `khoster` ne filtre pas la sortie) ; `get` seul sur les CR `App` (pas de `list`) ; `ARGOCD_TOKEN` facultatif dans le pod du worker, pour qu'un token encore absent d'Infisical ne bloque pas son démarrage. Reste à vérifier après le merge : le rôle, puis le token qui survit à une sync de `argocd-projects`.
- [x] 6. `feat(web): approval queue` : file d'approbation admin (lien du diff de la PR, lien du run CI, digest et taille de l'image, fichiers retirés, variables de build, type), refus avec commentaire, variables `RUNTIME` dans le formulaire de l'app, statut `LIVE` et URL sur la carte.
  Vérif : tests Testing Library de l'écran d'approbation et du refus ; comparaison à l'œil avec `docs/design/reference.html`.
  Fait : page `/admin/releases` (lien « Relecture » de la nav admin), taille du zip à la place de celle de l'image (non enregistrée), motif du refus dans la timeline de l'app. Les variables d'exécution se saisissent à la création de l'app : pas encore d'écran d'édition d'une app (l'API le permet). La carte d'accueil montrait déjà le statut `LIVE` et l'URL. Comparaison à l'œil laissée à l'utilisateur.
- [ ] 7. Vérification sur le cluster (avec l'utilisateur) : approuver le React d'exemple → site en ligne en moins de 2 min et email reçu ; un refus → `REJECTED` et email ; une image qui ne démarre pas → `DEPLOY_FAILED` et email, l'ancienne version continue de servir.

## Risques

| Risque | Mitigation |
|---|---|
| Une politique réseau bloque le worker vers `argocd-server` (CNP de `khoster` ou du namespace `argocd`) | `curl` vers `argocd-server.argocd.svc` depuis le pod worker juste après le merge de la tâche 5, avant la tâche 7 |
| Fuite du token ArgoCD | Rôle limité à `get` sur `khoster-tenants/*` ; révocable avec `argocd proj role delete-token` |
| `DEPLOY_FAILED` : `khoster-gitops` pointe sur une image cassée | L'ancien pod continue de servir (`maxUnavailable: 0`). Accepté jusqu'au rollback (M6) |
| Tenant tout neuf : Application ArgoCD absente au moment du refresh | 404 toléré ; l'ApplicationSet crée l'Application à son passage suivant (environ 3 min), et le délai de 10 min avant `DEPLOY_FAILED` le couvre |
| `reconcile-releases` toutes les 15 s charge l'API Kubernetes | Une requête par release `DEPLOYING` seulement ; aucune requête quand rien n'est en cours |
| Deux `reconcile-releases` en parallèle (plusieurs workers) | Job répétable BullMQ (une seule planification) et transitions conditionnelles sur le statut lu |
