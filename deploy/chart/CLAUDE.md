# deploy/chart : chart Helm de la plateforme

Déployé par l'Application `khoster` du repo homelab (namespace `khoster`, PSS `restricted` posé par ArgoCD), avec les values de `valueFiles/khoster.yaml` côté homelab. Il contient l'opérateur, web, api (et son initContainer de migration), worker, Redis, l'Ingress `khoster.mdlmr.fr`, les secrets (ExternalSecret depuis Infisical `/khoster`) et les politiques réseau. Postgres : Cluster CloudNativePG `khoster-db` (`templates/database.yaml`), sauvegardé par le plugin Barman Cloud vers le bucket Garage `khoster-pg` ; CNPG écrit le Secret `khoster-db-app` que lit l'api. Prérequis côté homelab : opérateur CNPG et plugin Barman Cloud dans `cnpg-system`, exemption de `private-egress-deny` vers Garage. Restauration : `docs/runbooks/postgres-restore.md`.

## Commandes

```sh
make -C apps/operator chart-sync                             # après toute modif des types ou des marqueurs RBAC
TAGS="--set operator.image.tag=dev --set api.image.tag=dev --set web.image.tag=dev"
helm lint deploy/chart $TAGS
helm template khoster deploy/chart -n khoster $TAGS
```

## Règles

- `templates/crds/` et `templates/operator-clusterrole.yaml` sont générés par `chart-sync` : ne jamais les éditer. La CI échoue s'ils ne correspondent plus au code.
- Les CRDs sont dans `templates/`, pas dans `crds/` : Helm ne met jamais `crds/` à jour.
- Noms fixes (`khoster-operator`), pas de `{{ .Release.Name }}` : le chart n'est installé qu'une fois.
- Tout workload suit les conventions de sécurité du homelab : non-root, `readOnlyRootFilesystem`, `drop: [ALL]`, seccomp `RuntimeDefault`, requests + limit mémoire, pas de limit CPU.
- Le tag d'image n'a pas de valeur par défaut (`required`) : il vient du repo homelab (`sha-<commit>` publié par la CI sur `main`).
- Chaque flux réseau nouveau vers le namespace `khoster` s'ajoute dans `templates/network-policy.yaml`. Les pods du namespace se parlent entre eux ; Traefik n'atteint que web (3000), api (3001), pgAdmin (5050) et RedisInsight (5540).
- `/metrics` (api et worker : 9464, opérateur : 8080, CNPG : 9187) n'est jamais routé par l'Ingress, seul `monitoring` le scrape, et `monitoring` n'atteint que ces ports (Redis n'a pas de mot de passe).
- Secrets : `khoster-secrets` (ExternalSecret, `ClusterSecretStore` `infisical`). Les identifiants SMTP et la clé de la GitHub App ne vont qu'au worker, le secret du webhook qu'à l'api ; les clés Garage (`/khoster/garage/*`, partagées avec la sauvegarde CNPG) aux deux. `DATABASE_URL` vient du Secret `khoster-db-app` écrit par CNPG.
- Images des tenants : `templates/tenant-pull-secret.yaml` (`ClusterExternalSecret`) écrit `ghcr-pull-secret` dans tout namespace portant le label `khoster.mdlmr.fr/tenant`, que l'opérateur référence dans les Deployments des Apps. Objet cluster-scoped : il doit être dans la whitelist de l'AppProject `khoster` (repo homelab).
- L'api et le worker sont les seuls pods du chart avec un token de ServiceAccount hors opérateur (`khoster-api`, `templates/api-rbac.yaml`) : `list` sur les `ingresses` (l'api vérifie qu'un hostname n'est pas déjà servi) et `get` sur les CR `App` (le worker suit les déploiements). Lecture seule : ils n'écrivent jamais dans le cluster.
- Le worker appelle `argocd-server` en HTTP (`argocd.url`, le serveur tourne en `server.insecure`) avec `ARGOCD_TOKEN`, facultatif : sans lui, pas de refresh, ArgoCD synchronise à son passage suivant. Le `NetworkPolicy` d'`argocd-server` accepte déjà toute entrée, et le namespace `khoster` ne filtre pas la sortie.
- Garage : bucket `khoster-uploads` (`garage.uploadsBucket`, zips en transit) à créer sur le NAS et à ouvrir à la clé `/khoster/garage/*`. Le worker décompresse dans un `emptyDir` `/work` (`worker.workDirSize`).
- Les CRs CNPG (`Cluster`, `ObjectStore`, `ScheduledBackup`) ne passent pas le dry-run tant que l'opérateur n'est pas installé : les valider contre les CRDs publiées (manifests des releases CNPG et plugin-barman-cloud), y compris l'absence de champ inconnu, que Kubernetes élaguerait sans erreur.
- Postgres : jamais de `fsGroup` ni de `runAsUser` imposés, CNPG gère le contexte de sécurité de ses pods (il refuse un `PGDATA` aux mauvais droits).
- Outils d'admin (`templates/admin-tools.yaml`, `adminTools.enabled`) : pgAdmin et RedisInsight, exposés derrière Cloudflare Access. Désactivés par défaut : le homelab les active (`adminTools.enabled: true` dans `valueFiles/khoster.yaml`) une fois les hosts ajoutés à la main dans l'application Cloudflare Access `Homelab admin` et le secret `/khoster/pgadmin/*` créé. Sans Access, RedisInsight serait public et sans login. Leur état est en `emptyDir` : les connexions sont recréées à chaque démarrage (`servers.json` et pgpass de CNPG pour pgAdmin, variables `RI_REDIS_*` pour RedisInsight).
- pgAdmin en lecture seule : son entrypoint écrit `config_distro.py` (déplacé dans `/var/lib/pgadmin` par `PGADMIN_CUSTOM_CONFIG_DISTRO_FILE`), et il ne lit un passfile que dans le dossier de stockage de l'utilisateur, d'où la copie du pgpass au démarrage.
- Vérifier un changement : `helm template ... > /tmp/out.yaml`, puis `kubectl apply --dry-run=server -n khoster -f /tmp/out.yaml` sur le homelab (rien n'est persisté, les avertissements PSS s'affichent).
- Alertes : `rules/khoster.rules.yaml` (règles Prometheus brutes, enveloppées par `templates/prometheus-rules.yaml`). Toute alerte nouvelle ou modifiée a son cas dans `rules/khoster.rules.test.yaml` : `docker run --rm -v "$PWD/deploy/chart/rules:/rules:ro,z" -w /rules --entrypoint promtool prom/prometheus:v3.5.0 test rules khoster.rules.test.yaml`.
- Dashboards : éditer `dashboards/generate.py`, puis `python3 deploy/chart/dashboards/generate.py deploy/chart/dashboards`. Ne jamais éditer le JSON. Le homelab route vers Slack les alertes de tous les namespaces et laisse le sidecar Grafana lire le namespace `khoster`.
