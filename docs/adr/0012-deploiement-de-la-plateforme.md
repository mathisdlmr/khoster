# 0012 : la plateforme est déployée par le repo homelab

Statut : accepté (2026-12-16)

## Décision

Le repo homelab reçoit un groupe `kubernetes/khoster/` : une Application `khoster` (chart du monorepo, values dans `valueFiles/khoster.yaml`), l'ApplicationSet des tenants et les AppProjects `khoster` et `khoster-tenants`. La CI du monorepo publie les images, et une PR sur le homelab bumpe le tag.

## Conséquences

- Les conventions du homelab s'appliquent : AppProjects, ESO, PSS, NetworkPolicies, Renovate.
- Le déploiement de la plateforme reste relu, comme toute PR du homelab.
- Le chart vit dans le monorepo ; le homelab ne contient que l'Application et les values.
- Chaque nouveau repo (`khoster`, `khoster-gitops`) demande, côté homelab, un `ExternalSecret` de pull SSH et une entrée dans `sourceRepos` de son AppProject.
- Contrairement à `apps` et `personnal`, l'AppProject `khoster` doit autoriser les ressources cluster-scoped créées par le chart : CRDs, ClusterRole et ClusterRoleBinding de l'opérateur, ClusterExternalSecret du pull secret GHCR.
- Les Applications générées par l'ApplicationSet portent le label `argocd.argoproj.io/instance` (fil d'Ariane de l'image ArgoCD patchée).
