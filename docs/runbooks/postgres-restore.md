# Restaurer Postgres depuis Garage

La base `khoster-db` (CloudNativePG, namespace `khoster`) est sauvegardée par le plugin Barman Cloud dans le bucket Garage `khoster-pg` : une sauvegarde de base par jour (`ScheduledBackup` `khoster-db-daily`, 3 h 30) et l'archivage continu des WAL. Rétention : 14 jours. Manifests : `deploy/chart/templates/database.yaml`.

Toutes les commandes : `KUBECONFIG=~/.kube/config.homelab kubectl --context default -n khoster ...` (abrégé `k` ci-dessous).

## 1. Vérifier que les sauvegardes existent

```sh
k get scheduledbackups,backups            # la dernière Backup doit être en phase completed
k get cluster khoster-db -o jsonpath='{.status.conditions[?(@.type=="ContinuousArchiving")].status}'   # True
k get objectstore khoster-pg -o yaml      # .status : premier et dernier point de restauration
```

Si `ContinuousArchiving` n'est pas `True`, regarder les logs du conteneur `plugin-barman-cloud` du pod `khoster-db-1`. Causes connues : Garage injoignable (exemption de `private-egress-deny` pour le namespace `khoster`, port 3900), clé Garage absente d'Infisical (`/khoster/garage/*`).

## 2. Test de restauration (à faire à chaque milestone d'exploitation)

On restaure dans un cluster jetable `khoster-db-restore`, à côté de la base de production, sans y toucher. Le cluster restauré n'archive pas ses WAL : il ne peut pas écrire dans les sauvegardes de la production.

```sh
cat <<'YAML' | k apply -f -
apiVersion: postgresql.cnpg.io/v1
kind: Cluster
metadata:
  name: khoster-db-restore
spec:
  instances: 1
  imageName: <même image que khoster-db : k get cluster khoster-db -o jsonpath='{.spec.imageName}'>
  storage:
    size: 5Gi
    storageClass: longhorn
  bootstrap:
    recovery:
      source: origin
      # Restauration à un instant précis (optionnel), avec le fuseau :
      # recoveryTarget:
      #   targetTime: "2026-12-19 10:00:00+01"
  externalClusters:
    - name: origin
      plugin:
        name: barman-cloud.cloudnative-pg.io
        parameters:
          barmanObjectName: khoster-pg
          serverName: khoster-db
YAML

k get cluster khoster-db-restore -w       # attendre "Cluster in healthy state"
```

Comparer quelques comptages avec la production (`app` est la base de l'application) :

```sh
for c in khoster-db khoster-db-restore; do
  k exec "$c-1" -c postgres -- psql -d app -tAc \
    "select '$c', (select count(*) from users), (select count(*) from audit_logs), (select max(created_at) from audit_logs)"
done
```

Les comptages doivent être égaux, à l'activité des dernières minutes près (dernier WAL archivé). Puis supprimer le cluster de test et son volume :

```sh
k delete cluster khoster-db-restore       # supprime aussi son PVC
```

Noter la date du test et la durée de la restauration dans le PR ou le milestone concerné.

## 3. Restauration réelle (perte de la base)

1. Dans ArgoCD, désactiver la sync automatique de l'Application `khoster-platform` (sinon elle recrée une base vide), puis couper les écritures : `k scale deploy khoster-api khoster-worker --replicas 0`.
2. Restaurer dans `khoster-db-restore` comme au point 2, avec `recoveryTarget` si la perte est logique (suppression par erreur), et vérifier les données : c'est le point de restauration retenu.
3. Supprimer la base perdue : `k delete cluster khoster-db`.
4. Dans `deploy/chart/templates/database.yaml`, remplacer `bootstrap.initdb` par le bloc `bootstrap.recovery` et `externalClusters` du point 2 (même `recoveryTarget`), et ajouter `serverName: khoster-db-v2` aux `parameters` du plugin : la nouvelle base archive dans un dossier neuf, l'ancien reste intact comme source. Merger, puis réactiver la sync : ArgoCD recrée `khoster-db` restaurée, et CNPG régénère le Secret `khoster-db-app`.
5. `k scale deploy khoster-api khoster-worker --replicas 1`, vérifier la connexion sur `https://khoster.mdlmr.fr`, puis `k delete cluster khoster-db-restore`.

Le bloc `bootstrap` peut rester tel quel ensuite : CNPG ne le lit qu'à la création du cluster.
