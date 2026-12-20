# Plan : M2 opérateur

Source : `docs/specs/08-roadmap.md` (M2), `02-operator.md`. Les plans précédents sont dans `tasks/archive/`.

Fini quand : `tenants/test/tenant.yaml` et `tenants/test/apps/hello.yaml`, committés à la main dans `khoster-gitops`, donnent `https://hello-test.mdlmr.fr` en ligne, et un pod hors du tenant ne peut pas joindre le site en direct.

## Décisions

- `CiliumNetworkPolicy` en `unstructured` : pas de dépendance au module Go de Cilium. Un CRD minimal (`test/crds/`) la rend disponible dans envtest.
- Le ServiceAccount `default` des tenants n'est pas modifié (créé par Kubernetes, sans label `managed-by`) : `automountServiceAccountToken: false` est posé sur les pods des Apps.
- Pas d'Events, d'ExternalSecret ni de pull secret GHCR en M2 : ils arrivent avec la fonctionnalité qui en a besoin (M5, M6, M4). Le site de test utilise une image publique.
- `ensure()` fait un create-or-update qui refuse tout objet existant sans le label `managed-by` (condition `Conflict`).
- Le Service ne reçoit que `type`, `selector` et `ports` : réécrire toute la spec effacerait le `clusterIP` alloué.
- Le build et le push de l'image de l'opérateur passent de M3 à M2.
- L'isolation réseau se teste sur le homelab : k3d n'a pas Cilium.
- Côté homelab : AppProjects avec whitelists explicites, l'ApplicationSet ne crée pas de namespace (c'est l'opérateur), checks de santé Lua sur `Ready`.

## Tâches

- [x] 1. `feat(operator): add Tenant and App CRDs and controllers` : types, builders purs + tests table-driven, contrôleurs + tests envtest, lint propre.
- [x] 2. `feat(chart): deploy the operator and publish its image` : chart minimal, `make chart-sync`, jobs CI (chart synchronisé, helm lint, image).
  Vérif : `helm template` validé en dry-run serveur sur le homelab ; Deployment de l'opérateur et Deployments des sites acceptés par la PSS `restricted`.
- [x] 3. `khoster-gitops` : tenant `test` + app `hello` (nginx-unprivileged épinglée par digest, testée avec le contexte de sécurité imposé). Commit local.
- [x] 4. Homelab, branche `feat/khoster` (worktree `~/Code/k3s-project-khoster`) : AppProjects, app de groupe, Application de la plateforme, ApplicationSet, secrets de pull, checks de santé Lua (testés avec luajit). Dry-run serveur OK.
- [x] 5. Utilisateur : push et merge de la PR du monorepo, image publiée sur GHCR et rendue publique.
- [x] 6. Utilisateur : push de `khoster-gitops`.
- [x] 7. Utilisateur : tag de l'image dans `valueFiles/khoster.yaml`, push et merge de la PR homelab.
- [x] 8. Vérification : `hello-test.mdlmr.fr` répond, test d'isolation réseau.

## Risques

| Risque | Mitigation |
|---|---|
| Paquet GHCR créé en privé par défaut : `ImagePullBackOff` sur l'opérateur | Le rendre public dans les réglages du paquet (le repo est public) |
| `ServiceMonitor` ou `CiliumNetworkPolicy` absents du cluster | Les deux CRDs existent sur le homelab (vérifié par le dry-run) |
| Les Apps se synchronisent avant que le namespace existe | Wave -1 sur le Tenant + check de santé Lua ; à défaut, le `retry` d'ArgoCD rattrape |
| Supprimer l'ApplicationSet supprime tous les sites (finalizers) | Ne jamais renommer ni déplacer `khoster-tenants-applicationset.yaml` sans retirer d'abord les finalizers |
