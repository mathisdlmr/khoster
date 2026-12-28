# Plan M7 : observabilité et durcissement

Source : `docs/specs/08-roadmap.md` (M7), specs 01, 05, 06. Branches empilées, une PR finale vers `main`. Homelab : branche `feat/khoster-m7` dans `k3s-project`.

## Décisions

- Métriques par app minimales : CPU et RAM (cAdvisor), requêtes et codes HTTP (Traefik). Pas d'IP ni de visiteurs uniques (donnée personnelle) : v2.
- Dashboards et `PrometheusRule` dans le chart Khoster, à côté du code qu'ils observent.
- Alertes envoyées sur Slack par l'`AlertmanagerConfig` existant du homelab.

## Prérequis homelab

- Flux vers `monitoring` : API et worker vers Alloy (OTLP 4317), API vers Prometheus.
- Sidecar Grafana qui lit les dashboards du namespace `khoster`, métriques Traefik par service.

## Tâches

- [x] 1. `feat(api,worker): job and HTTP metrics` : par file et nom de job (terminés, échecs par tentative, échecs définitifs, durée), profondeur des files, durée HTTP par route et statut, releases par statut.
- [x] 2. `feat(api,worker): traces` : OpenTelemetry (HTTP, Express, pg, ioredis, undici), OTLP sur HTTP (4318) vers Alloy, contexte propagé dans les jobs BullMQ, `traceId` dans les logs.
- [x] 3. `feat(chart): dashboards and alerts` : dashboards plateforme, Postgres, opérateur ; alertes échec définitif de job, 5xx, composant absent, Postgres, backup, release bloquée, erreurs de réconciliation.
- [x] 4. `feat(api,web): app metrics` : panneau « Activité » d'une app, lu dans Prometheus par l'API (propriétaire ou admin).
- [x] 5. `test(operator): network isolation` : CronJob quotidien entre deux tenants factices, alerte sur échec, script manuel. Supprimé depuis.
- [x] 6. `ci: trivy` et revue de sécurité (`security-auditor`), corrections.
- [x] 7. `docs` : schéma d'architecture final, README (focus par app, intégrations GitHub et cluster).
  Revue de sécurité : M2 (hostname d'une CR `App`) déjà couvert par l'opérateur (`InvalidHostname`). Corrigés : clickjacking, quota GitHub (réduit : plafond et budget horaire par utilisateur), écritures d'un compte désactivé, ports ouverts à `monitoring`, actions non épinglées.
- [ ] 8. Vérification sur le cluster (avec l'utilisateur).
