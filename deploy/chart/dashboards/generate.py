"""Generates the Khoster Grafana dashboards: python3 deploy/chart/dashboards/generate.py deploy/chart/dashboards

Edit this file, never the JSON. Queries use the metric names of docs/specs/06-engineering.md.
"""
import json, sys
out = sys.argv[1]
DS = {"type": "prometheus", "uid": "${datasource}"}

def templating(extra=()):
    return {"list": [{"name": "datasource", "label": "Source", "type": "datasource", "query": "prometheus",
                      "current": {}, "hide": 0}, *extra]}

class Board:
    def __init__(self, uid, title, desc, extra_vars=()):
        self.d = {"uid": uid, "title": title, "description": desc, "tags": ["khoster"], "timezone": "browser",
                  "refresh": "30s", "schemaVersion": 39, "editable": False, "graphTooltip": 1,
                  "time": {"from": "now-6h", "to": "now"}, "templating": templating(extra_vars),
                  "panels": [], "links": [{"title": "Khoster", "type": "dashboards", "tags": ["khoster"], "asDropdown": True}]}
        self.y = 0; self.x = 0; self.row_h = 0; self.id = 0
    def row(self, title):
        self.newline(); self.id += 1
        self.d["panels"].append({"type": "row", "title": title, "id": self.id, "collapsed": False,
                                 "gridPos": {"x": 0, "y": self.y, "w": 24, "h": 1}, "panels": []})
        self.y += 1
    def newline(self):
        if self.x: self.y += self.row_h; self.x = 0; self.row_h = 0
    def panel(self, p, w, h):
        if self.x + w > 24: self.newline()
        self.id += 1
        p.update({"id": self.id, "datasource": DS, "gridPos": {"x": self.x, "y": self.y, "w": w, "h": h}})
        self.d["panels"].append(p); self.x += w; self.row_h = max(self.row_h, h)
    def stat(self, title, expr, unit="short", desc="", steps=None, w=4, mappings=None):
        steps = steps or [{"color": "green", "value": None}]
        self.panel({"type": "stat", "title": title, "description": desc,
                    "targets": [{"refId": "A", "expr": expr, "instant": True}],
                    "options": {"reduceOptions": {"calcs": ["lastNotNull"], "values": False}, "colorMode": "background",
                                "graphMode": "none", "textMode": "value"},
                    "fieldConfig": {"defaults": {"unit": unit, "thresholds": {"mode": "absolute", "steps": steps},
                                                 "mappings": mappings or []}, "overrides": []}}, w, 4)
    def ts(self, title, targets, unit="short", desc="", w=12, h=8, stack=False):
        self.panel({"type": "timeseries", "title": title, "description": desc,
                    "targets": [{"refId": chr(65 + i), "expr": e, "legendFormat": l} for i, (e, l) in enumerate(targets)],
                    "options": {"legend": {"displayMode": "table", "placement": "right", "calcs": ["lastNotNull", "max"]},
                                "tooltip": {"mode": "multi", "sort": "desc"}},
                    "fieldConfig": {"defaults": {"unit": unit, "custom": {"fillOpacity": 10, "lineWidth": 1, "showPoints": "never",
                                                                           "stacking": {"mode": "normal" if stack else "none"}}},
                                    "overrides": []}}, w, h)
    def table(self, title, expr, desc="", w=24, h=8, rename=None):
        self.panel({"type": "table", "title": title, "description": desc,
                    "targets": [{"refId": "A", "expr": expr, "instant": True, "format": "table"}],
                    "transformations": [{"id": "organize", "options": {"excludeByName": {"Time": True}, "renameByName": rename or {}}}],
                    "fieldConfig": {"defaults": {}, "overrides": []}, "options": {"showHeader": True}}, w, h)
    def save(self, name):
        self.newline()
        json.dump(self.d, open(f"{out}/{name}.json", "w"), ensure_ascii=False, indent=2); open(f"{out}/{name}.json", "a").write("\n")

UP = [{"color": "red", "value": None}, {"color": "green", "value": 1}]
UPMAP = [{"type": "value", "options": {"0": {"text": "DOWN"}, "1": {"text": "UP"}}}]
NS = 'namespace="khoster"'

# Platform: RED of the API, jobs (USE of the queues), releases, GitHub, processes.
b = Board("khoster-platform", "Khoster / Plateforme", "API, worker, files BullMQ, releases et GitHub (spec 06).")
b.row("État")
b.stat("API", f'min(up{{{NS},job="khoster-api"}})', mappings=UPMAP, steps=UP)
b.stat("Worker", f'min(up{{{NS},job="khoster-worker-metrics"}})', mappings=UPMAP, steps=UP)
b.stat("Opérateur", f'min(up{{{NS},job="khoster-operator-metrics"}})', mappings=UPMAP, steps=UP)
b.stat("Postgres", f'min(cnpg_collector_up{{{NS}}})', mappings=UPMAP, steps=UP)
b.stat("Échecs définitifs (24 h)", 'sum(increase(khoster_job_failures_total{final="true"}[24h])) or vector(0)',
       desc="Jobs dont toutes les tentatives ont échoué.", steps=[{"color": "green", "value": None}, {"color": "red", "value": 1}])
b.stat("Releases en cours", 'sum(khoster_releases{status=~"UPLOADED|VALIDATING|BUILDING|AWAITING_APPROVAL|APPROVED|DEPLOYING"}) or vector(0)')
b.row("API (RED)")
b.ts("Requêtes par route", [('sum by (route) (rate(khoster_http_request_duration_seconds_count{route!="*path"}[5m]))', "{{route}}")], "reqps")
b.ts("Erreurs", [('sum by (status) (rate(khoster_http_request_duration_seconds_count{status=~"[45].."}[5m]))', "{{status}}")], "reqps",
     desc="401 et 404 sont routiniers (session expirée, ressource d'un autre). Les 5xx déclenchent KhosterApiErrors.")
b.ts("Latence p95 par route", [('histogram_quantile(0.95, sum by (le, route) (rate(khoster_http_request_duration_seconds_bucket{route!="*path"}[5m])))', "{{route}}")], "s", w=24)
b.row("Jobs BullMQ")
b.ts("Jobs terminés", [("sum by (queue, job) (rate(khoster_jobs_completed_total[5m]))", "{{queue}}/{{job}}")], "ops")
b.ts("Échecs", [('sum by (queue, job, template) (rate(khoster_job_failures_total{final="false"}[5m]))', "{{queue}}/{{job}} {{template}} (réessayé)"),
                ('sum by (queue, job, template) (rate(khoster_job_failures_total{final="true"}[5m]))', "{{queue}}/{{job}} {{template}} (définitif)")], "ops")
b.ts("Durée p95", [("histogram_quantile(0.95, sum by (le, queue, job) (rate(khoster_job_duration_seconds_bucket[15m])))", "{{queue}}/{{job}}")], "s")
b.ts("Profondeur des files", [('sum by (queue, state) (khoster_queue_jobs{state!="failed"})', "{{queue}} {{state}}")], "short",
     desc="Jobs en attente, actifs ou différés. Une file qui ne se vide plus déclenche KhosterQueueBacklog.")
b.row("Releases")
b.ts("Releases ouvertes par statut", [('khoster_releases{status=~"UPLOADED|VALIDATING|BUILDING|AWAITING_APPROVAL|APPROVED|DEPLOYING"}', "{{status}}")], stack=True)
b.ts("Âge de la plus ancienne release par statut", [('khoster_release_oldest_seconds{status=~"UPLOADED|VALIDATING|BUILDING|AWAITING_APPROVAL|APPROVED|DEPLOYING"}', "{{status}}")], "s",
     desc="Temps depuis son dernier changement. Au-delà des seuils de KhosterReleaseStuck, elle est bloquée.")
b.ts("Durée des phases (médiane)", [("histogram_quantile(0.5, sum by (le, phase) (rate(khoster_release_phase_duration_seconds_bucket[1d])))", "{{phase}}")], "s",
     desc="Temps passé dans un statut, observé à sa sortie : validation, build, relecture, déploiement.")
b.stat("Releases en ligne", 'sum(khoster_releases{status="LIVE"}) or vector(0)', w=6)
b.stat("Échecs de build / déploiement", 'sum(khoster_releases{status=~"BUILD_FAILED|DEPLOY_FAILED"}) or vector(0)', w=6)
b.row("GitHub")
b.ts("Erreurs de l'API GitHub par statut", [("sum by (status) (rate(khoster_github_api_errors_total[5m]))", "{{status}}")], "ops",
     desc="404 attendus (fichier pas encore créé). 0 : pas de réponse (timeout de 30 s).")
b.ts("Requêtes GitHub restantes dans l'heure", [("min(khoster_github_rate_limit_remaining)", "restantes")], "short")
b.row("Processus Node")
b.ts("CPU", [(f'rate(process_cpu_seconds_total{{{NS},job=~"khoster-api|khoster-worker-metrics"}}[5m])', "{{pod}}")], "percentunit", w=8)
b.ts("Mémoire résidente", [(f'process_resident_memory_bytes{{{NS},job=~"khoster-api|khoster-worker-metrics"}}', "{{pod}}")], "bytes", w=8)
b.ts("Latence de la boucle d'évènements (p99)", [(f'nodejs_eventloop_lag_p99_seconds{{{NS},job=~"khoster-api|khoster-worker-metrics"}}', "{{pod}}")], "s", w=8)
b.save("platform")

# Postgres (CloudNativePG): USE of the database, backups.
b = Board("khoster-postgres", "Khoster / Postgres", "Cluster CloudNativePG khoster-db : activité, connexions, backups.")
b.row("État")
b.stat("Postgres", f'min(cnpg_collector_up{{{NS}}})', mappings=UPMAP, steps=UP)
b.stat("Démarré il y a", f'time() - max(cnpg_pg_postmaster_start_time{{{NS}}})', "s")
b.stat("Dernier backup", f'time() - max(cnpg_collector_last_available_backup_timestamp{{{NS}}})', "s",
       steps=[{"color": "green", "value": None}, {"color": "red", "value": 26 * 3600}])
b.stat("Connexions", f'sum(cnpg_backends_total{{{NS}}})')
b.stat("Connexions en attente", f'sum(cnpg_backends_waiting_total{{{NS}}})', steps=[{"color": "green", "value": None}, {"color": "orange", "value": 1}])
b.stat("Taille de la base app", f'sum(cnpg_pg_database_size_bytes{{{NS},datname="app"}})', "bytes")
b.row("Activité")
b.ts("Transactions validées", [(f'sum by (datname) (rate(cnpg_pg_stat_database_xact_commit{{{NS}}}[5m]))', "{{datname}}")], "ops")
b.ts("Connexions par base et état", [(f'sum by (datname, state) (cnpg_backends_total{{{NS}}})', "{{datname}} {{state}}")])
b.ts("Taille des bases", [(f'cnpg_pg_database_size_bytes{{{NS}}}', "{{datname}}")], "bytes")
b.ts("Retard de réplication", [(f'cnpg_pg_replication_lag{{{NS}}}', "{{pod}}")], "s")
b.row("Backups et WAL")
b.ts("Âge du dernier backup réussi", [(f'time() - cnpg_collector_last_available_backup_timestamp{{{NS}}}', "réussi"),
                                      (f'time() - cnpg_collector_last_failed_backup_timestamp{{{NS}}}', "échoué")], "s")
b.ts("Archivage des WAL", [(f'cnpg_pg_stat_archiver_seconds_since_last_archival{{{NS}}}', "depuis le dernier archivage"),
                           (f'cnpg_pg_stat_archiver_seconds_since_last_failure{{{NS}}}', "depuis le dernier échec")], "s")
b.save("postgres")

# Operator (controller-runtime).
OP = 'job="khoster-operator-metrics"'
b = Board("khoster-operator", "Khoster / Opérateur", "Réconciliation des CRs Tenant et App.")
b.row("Réconciliations")
b.ts("Réconciliations par contrôleur et résultat", [(f'sum by (controller, result) (rate(controller_runtime_reconcile_total{{{OP}}}[5m]))', "{{controller}} {{result}}")], "ops")
b.ts("Erreurs", [(f'sum by (controller) (rate(controller_runtime_reconcile_errors_total{{{OP}}}[5m]))', "{{controller}}")], "ops",
     desc="Des erreurs pendant plus de 10 min déclenchent KhosterReconcileErrors.")
b.ts("Durée p95", [(f'histogram_quantile(0.95, sum by (le, controller) (rate(controller_runtime_reconcile_time_seconds_bucket{{{OP}}}[5m])))', "{{controller}}")], "s")
b.ts("Files de travail", [(f'workqueue_depth{{{OP}}}', "{{name}}")])
b.save("operator")

# Hosted sites: per tenant namespace (cAdvisor) and per Service (Traefik).
tenant = {"name": "tenant", "label": "Tenant", "type": "query", "datasource": DS, "refresh": 2, "includeAll": True, "multi": True,
          "query": {"query": 'label_values(kube_namespace_status_phase{namespace=~"tenant-.*"}, namespace)', "refId": "A"},
          "current": {}, "allValue": "tenant-.*"}
b = Board("khoster-sites", "Khoster / Sites", "Consommation et trafic des sites hébergés, par tenant.", [tenant])
POD = 'namespace=~"$tenant",container!="",container!="POD"'
b.row("Ressources")
b.ts("CPU par pod", [(f'sum by (namespace, pod) (rate(container_cpu_usage_seconds_total{{{POD}}}[5m]))', "{{namespace}}/{{pod}}")], "cores")
b.ts("Mémoire par pod", [(f'sum by (namespace, pod) (container_memory_working_set_bytes{{{POD}}})', "{{namespace}}/{{pod}}")], "bytes")
b.ts("Redémarrages", [('sum by (namespace, pod) (increase(kube_pod_container_status_restarts_total{namespace=~"$tenant"}[1h]))', "{{namespace}}/{{pod}}")])
b.ts("Trafic réseau sortant", [('sum by (namespace, pod) (rate(container_network_transmit_bytes_total{namespace=~"$tenant"}[5m]))', "{{namespace}}/{{pod}}")], "Bps")
b.row("Trafic (Traefik)")
b.ts("Requêtes par site", [('sum by (exported_service) (rate(traefik_service_requests_total{exported_service=~"tenant-.*"}[5m]))', "{{exported_service}}")], "reqps")
b.ts("Réponses par code", [('sum by (code) (rate(traefik_service_requests_total{exported_service=~"tenant-.*"}[5m]))', "{{code}}")], "reqps", stack=True)
b.ts("Latence p95 par site", [('histogram_quantile(0.95, sum by (le, exported_service) (rate(traefik_service_request_duration_seconds_bucket{exported_service=~"tenant-.*"}[5m])))', "{{exported_service}}")], "s", w=24)
b.save("sites")
