# Opérateur Khoster

Opérateur Go (kubebuilder, controller-runtime) dans `apps/operator/`. Groupe d'API : `khoster.mdlmr.fr`, version `v1alpha1`.

Il ne parle ni à l'API Khoster, ni à GitHub, ni à Postgres. Il ne connaît que ses CRs et les ressources qu'il en dérive. L'API lit son travail dans le `.status`.

## CRD `Tenant` (cluster-scoped)

```yaml
apiVersion: khoster.mdlmr.fr/v1alpha1
kind: Tenant
metadata:
  name: alice
spec:
  displayName: Alice
  quota:                  # écrit par l'API depuis le quota de l'utilisateur (ADR 0018) ; défauts : 4 apps + 1 pod de marge
    requestsCpu: 250m
    requestsMemory: 640Mi
    limitsMemory: 1280Mi
    pods: 5
status:
  namespace: tenant-alice
  conditions:
    - type: Ready
      status: "True"
```

Ressources réconciliées, toutes avec une `ownerReference` vers le `Tenant` :

| Ressource | Contenu |
|---|---|
| `Namespace` `tenant-<name>` | Labels `khoster.mdlmr.fr/tenant=<name>`, `pod-security.kubernetes.io/enforce=restricted`, `warn` et `audit` à `restricted` |
| `ResourceQuota` | `requests.cpu`, `requests.memory`, `limits.memory`, `pods`. Pas de `limits.cpu` : convention du homelab, pas de limite CPU |
| `LimitRange` | Valeurs par défaut pour un conteneur sans ressources |
| `CiliumNetworkPolicy` `tenant-isolation` | Voir plus bas |

Le ServiceAccount `default` du namespace n'est pas touché (il est créé par Kubernetes, sans le label `managed-by`) : c'est le pod de chaque App qui porte `automountServiceAccountToken: false`.

Le pull secret GHCR (M4) n'est pas créé par l'opérateur : un `ClusterExternalSecret` du chart le place dans tout namespace portant le label `khoster.mdlmr.fr/tenant`. Le Deployment de chaque App le référence (`imagePullSecrets: ghcr-pull-secret`) sans jamais le lire.

### Politique réseau d'un tenant

Entrées autorisées :
- depuis `traefik`, sur le port du conteneur (8080, nommé `http`) seulement ;
- depuis `host` et `remote-node` (probes kubelet).

Sorties autorisées :
- DNS vers `kube-dns` ;
- Internet (`world`), pour que les sites puissent appeler des API publiques.

Tout le reste est refusé : les autres tenants, le namespace `khoster`, `monitoring`, l'API Kubernetes. Le LAN, le tailnet et le NAS sont déjà bloqués par `private-egress-deny` du homelab.

Vérification automatique (`deploy/netcheck`) : chaque nuit, un CronJob tourne dans le namespace du tenant réservé `netchecka` (Tenants `netchecka` et `netcheckb` créés par le chart, `networkCheck.enabled`) et tente de joindre un écouteur de `netcheckb`, les Services du namespace `khoster` (API, métriques, Postgres, Redis, outils d'admin), Prometheus, Loki et Alloy, l'API Kubernetes, le kubelet du nœud et les adresses privées listées par le homelab. Une cible qui répond fait échouer le Job ; le test échoue aussi si un nom ne se résout pas ou si Internet est injoignable (sans ces contrôles, un délai dépassé ne prouverait rien). Alertes `KhosterNetworkIsolationBroken` (dernier run en échec) et `KhosterNetworkIsolationUnchecked` (aucun succès depuis 26 h). À la main : `deploy/netcheck/run.sh`.

## CRD `App` (namespacée, dans `tenant-<name>`)

```yaml
apiVersion: khoster.mdlmr.fr/v1alpha1
kind: App
metadata:
  name: portfolio
  namespace: tenant-alice
spec:
  type: static            # static | react | nextjs
  image: ghcr.io/mathisdlmr/khoster-apps/alice-portfolio@sha256:...
  release: 3              # numéro de release côté Khoster, pour l'affichage et la corrélation
  hostname: portfolio-alice.mdlmr.fr
  env:                    # variables runtime non secrètes (nextjs)
    - name: NEXT_PUBLIC_SITE_NAME
      value: Portfolio
  secretsRef: true        # ExternalSecret sur le projet Infisical khoster-tenants, dossier /alice/portfolio (ADR 0016)
status:
  observedGeneration: 4
  observedImage: ghcr.io/...@sha256:...
  readyReplicas: 1
  url: https://portfolio-alice.mdlmr.fr
  conditions:
    - type: Ready
      status: "True"
      reason: DeploymentAvailable
    - type: Progressing
      status: "False"
```

Validations :
- `spec.image` est obligatoirement épinglée par digest (`...@sha256:<64 hex>`), rejetée par le schéma de la CRD sinon : un tag pourrait être déplacé sous un site en ligne.
- `spec.hostname` doit valoir `<nom de l'App>-<tenant>.mdlmr.fr`. L'opérateur le vérifie (le schéma ne voit pas le namespace) et, sinon, ne crée rien et pose `Ready=False` avec la raison `InvalidHostname`. Défense en profondeur derrière l'API : un tenant ne peut capter ni l'adresse d'un autre tenant, ni celle d'un service du homelab.

L'utilisateur ne choisit jamais de valeurs Kubernetes brutes : il choisit un type et une taille, l'opérateur en déduit tout le reste.

### Ressources réconciliées

| Ressource | Contenu |
|---|---|
| `Deployment` | 1 réplique, image par digest, port 8080 nommé `http`, probes HTTP sur `/`, contexte de sécurité imposé (voir plus bas) |
| `Service` | Port 80 → port nommé `http` |
| `Ingress` | `ingressClassName: traefik`, annotation `traefik.ingress.kubernetes.io/router.tls: "true"`, host `spec.hostname`, pas de bloc `tls`, aucune priorité explicite (le catch-all du homelab est en priorité 1) |
| `ExternalSecret` | Seulement si `secretsRef: true` : store `infisical-tenants`, `dataFrom.find.path` `/<tenant>/<app>` (déduit du namespace et du nom de la CR), rafraîchi toutes les 5 min. Secret `<app>-secrets` monté en `envFrom` (`deletionPolicy: Retain` : vider le dossier ne vide pas le Secret sous un pod en marche) ; supprimé avec l’`ExternalSecret` quand `secretsRef` repasse à faux |

### Ressources

Taille unique pour tous les types en v1 : requests `50m` CPU et `128Mi` mémoire, limit mémoire `256Mi`, pas de limit CPU. Stratégie de rollout `maxSurge: 1`, `maxUnavailable: 0` : le quota du tenant prévoit un pod de marge pour ça. Des tailles au choix sont prévues en v2.

### Contexte de sécurité imposé

```yaml
securityContext:            # pod
  runAsNonRoot: true
  runAsUser: 101            # nginx-unprivileged ; 1000 pour nextjs
  runAsGroup: 101
  seccompProfile: { type: RuntimeDefault }
containers:
  - securityContext:
      allowPrivilegeEscalation: false
      readOnlyRootFilesystem: true
      capabilities: { drop: ["ALL"] }
volumes:                    # emptyDir pour les écritures
  - /tmp                    # tous les types
  - /var/cache/nginx        # static et react, si l'image en a besoin
  - /app/.next/cache        # nextjs
```

### Conditions et statut

- `Progressing` est vraie tant que le Deployment déploie une nouvelle révision.
- `Ready` est vraie quand `observedImage == spec.image` et que le Deployment est `Available`.
- Si le rollout dépasse `progressDeadlineSeconds` (5 min), `Ready=False` avec la raison `RolloutFailed`. L'API passe alors la release à `DEPLOY_FAILED`.
- (M5) L'opérateur publiera aussi des `Events` Kubernetes sur la CR (pull d'image impossible, crash au démarrage), que l'API affiche dans la timeline de la release.

## ArgoCD

Dans le repo homelab :

- AppProject `khoster-tenants` : source `khoster-gitops` uniquement, destinations `tenant-*`, ressources cluster-scoped autorisées : `khoster.mdlmr.fr/Tenant` seulement ; ressources namespacées autorisées : `khoster.mdlmr.fr/App` seulement.
- ApplicationSet `khoster-tenants` : git generator sur les dossiers `tenants/*`. Il génère une Application `tenant-<name>` par tenant, avec la destination `tenant-<name>`, la sync automatique et `prune` activé.
- `tenant.yaml` porte l'annotation `argocd.argoproj.io/sync-wave: "-1"` et les Apps sont en wave `0`. Une vérification de santé Lua personnalisée pour `Tenant` et `App` (condition `Ready`) est ajoutée dans `valueFiles/argocd.yaml` : ArgoCD attend ainsi que le namespace existe avant d'appliquer les Apps, et l'UI ArgoCD montre l'état réel des sites.

## RBAC de l'opérateur

Un `ClusterRole` est nécessaire, puisque l'opérateur crée des namespaces et agit dans tous les `tenant-*` :
- `tenants`, `apps` (et `/status`) : tous les verbes ;
- `namespaces`, `resourcequotas`, `limitranges`, `deployments`, `services`, `ingresses`, `ciliumnetworkpolicies` : `get`, `list`, `watch`, `create`, `update`, `patch`, `delete` ;
- `externalsecrets` (M6) et `events` (M5) s'ajouteront avec les fonctionnalités qui en ont besoin.

Le ClusterRole est généré par les marqueurs `+kubebuilder:rbac` puis copié dans le chart par `make -C apps/operator chart-sync` ; la CI échoue s'il a dérivé.

L'opérateur ne modifie que les objets portant `app.kubernetes.io/managed-by: khoster-operator`. Il ne lit ni ne crée aucun `Secret`.

## Tests

- Unitaires : fonctions pures qui construisent les objets à partir de la spec (tests table-driven).
- Intégration : envtest (API server réel sans kubelet). Création d'un `Tenant` puis d'une `App`, vérification des objets produits, des ownerReferences et des conditions.
- Bout en bout : cluster k3d jetable. Une CR appliquée doit donner une URL qui répond, et les NetworkPolicies doivent bloquer un pod d'un autre tenant.
