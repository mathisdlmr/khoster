# 0005 : opérateur Kubernetes en Go

Statut : accepté (2026-12-16)

## Contexte

Il fallait transformer « une app d'un tenant » en ressources Kubernetes. Deux options : un worker Go qui génère un `values.yaml` Helm par app et le committe, ou un opérateur avec ses CRDs.

## Décision

Un opérateur kubebuilder gère deux CRDs, `Tenant` (cluster-scoped) et `App` (namespacée). L'API committe les CRs dans `khoster-gitops`, ArgoCD les applique et l'opérateur les réconcilie.

## Conséquences

- La logique (sécurité imposée, ressources, NetworkPolicies) est en Go et testée avec envtest, au lieu d'être dans des templates Helm.
- Le `.status` des CRs donne à l'API et à l'UI ArgoCD l'état réel des sites.
- Plus de travail qu'un worker Helm, mais c'est l'objectif d'apprentissage : patterns de contrôleurs, client-go, RBAC.
- L'opérateur a besoin d'un ClusterRole (création de namespaces).
