# deploy/chart : chart Helm de la plateforme

Déployé par l'Application `khoster` du repo homelab (namespace `khoster`, PSS `restricted` posé par ArgoCD), avec les values de `valueFiles/khoster.yaml` côté homelab. En M2 il ne contient que l'opérateur ; web, api, worker, Postgres (CNPG) et Redis arrivent en M3.

## Commandes

```sh
make -C apps/operator chart-sync                             # après toute modif des types ou des marqueurs RBAC
helm lint deploy/chart --set operator.image.tag=dev
helm template khoster deploy/chart -n khoster --set operator.image.tag=dev
```

## Règles

- `templates/crds/` et `templates/operator-clusterrole.yaml` sont générés par `chart-sync` : ne jamais les éditer. La CI échoue s'ils ne correspondent plus au code.
- Les CRDs sont dans `templates/`, pas dans `crds/` : Helm ne met jamais `crds/` à jour.
- Noms fixes (`khoster-operator`), pas de `{{ .Release.Name }}` : le chart n'est installé qu'une fois.
- Tout workload suit les conventions de sécurité du homelab : non-root, `readOnlyRootFilesystem`, `drop: [ALL]`, seccomp `RuntimeDefault`, requests + limit mémoire, pas de limit CPU.
- Le tag d'image n'a pas de valeur par défaut (`required`) : il vient du repo homelab (`sha-<commit>` publié par la CI sur `main`).
- Chaque flux réseau nouveau vers le namespace `khoster` s'ajoute dans `templates/network-policy.yaml`.
