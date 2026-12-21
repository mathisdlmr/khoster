# apps/operator : opérateur Go (kubebuilder)

Réconcilie les CRs `Tenant` (cluster-scoped) et `App` (namespacée) du groupe `khoster.mdlmr.fr/v1alpha1` en ressources Kubernetes, et met à jour leur `.status`. Il ne parle ni à l'API Khoster, ni à GitHub, ni à Postgres. Spec complète : `docs/specs/02-operator.md` (la lire avant toute modification).

Projet kubebuilder v4 standard : `AGENTS.md` (généré) décrit la structure, les marqueurs et les commandes CLI. Les règles ci-dessous priment.

## Commandes

```sh
make test       # tests unitaires + envtest (télécharge les binaires dans bin/)
GOTOOLCHAIN=go1.26.0 make lint   # voir pièges
make manifests generate          # après toute modif de api/ ou des marqueurs RBAC
make build
make chart-sync # après make manifests : copie CRDs et ClusterRole dans deploy/chart
```

Structure : `api/v1alpha1/` (types `Tenant` et `App`), `internal/resources/` (fonctions pures qui construisent les objets, tests table-driven), `internal/controller/` (réconciliation, `ensure.go` pour le create-or-update qui refuse les objets non gérés, tests envtest).

## Règles

- Les objets Kubernetes se construisent dans des fonctions pures (`buildDeployment(app) *appsv1.Deployment`), testées en table-driven sans cluster.
- Réconciliation idempotente via `controllerutil.CreateOrUpdate`, `ownerReference` sur tout objet créé, label `app.kubernetes.io/managed-by: khoster-operator`, conditions via `meta.SetStatusCondition`.
- Ne modifier que les objets portant ce label. Ne jamais lire ni créer de `Secret` (le RBAC ne l'autorise pas).
- Contexte de sécurité imposé, pas de limite CPU, ressources fixes : voir la spec.
- Les CRDs vont dans `templates/` du chart (pas `crds/`) : Helm ne met jamais `crds/` à jour.

## Pièges

- La CI lance lint et tests depuis le workflow racine (`.github/workflows/ci.yaml`) ; le `.github/` généré par kubebuilder a été supprimé (GitHub ignore les workflows hors racine).
- Go local 1.27 (Fedora, suffixe `-X:nodwarf5`) : `kubebuilder` demande `--skip-go-version-check`, et golangci-lint ne lit pas la stdlib 1.27, d'où `GOTOOLCHAIN=go1.26.0` (version de `go.mod`). Supprimer `bin/golangci-lint*` si le binaire a été construit avec une autre toolchain.
- Ne jamais éditer les fichiers générés (`zz_generated.*`, `config/crd/bases`, `config/rbac/role.yaml`) : passer par les marqueurs et `make manifests generate`.
- Les tests e2e kubebuilder (`test/e2e`) supposent Kind et ne sont pas lancés. L'isolation réseau se vérifie sur le homelab (`deploy/netcheck`, chaque nuit, ou `deploy/netcheck/run.sh`) : k3d embarque flannel, pas Cilium, donc les `CiliumNetworkPolicy` y seraient ignorées.
- `CiliumNetworkPolicy` et `ExternalSecret` (ESO) sont manipulées en `unstructured` (pas de dépendance aux modules Go de Cilium et d'ESO). envtest a besoin de leurs CRDs : des versions minimales vivent dans `test/crds/`. Le manager les surveille (`Owns`) : il ne démarre pas sur un cluster sans ces CRDs.
- Pas de kube-controller-manager dans envtest : un Deployment n'y devient jamais disponible. Le calcul du statut se teste à part (`app_status_test.go`).
