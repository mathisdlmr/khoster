# 0011 : réutiliser l'observabilité du homelab

Statut : accepté (2026-12-16)

## Décision

Aucun composant d'observabilité propre à Khoster. Les métriques passent par Prometheus (ServiceMonitors), les logs par Alloy et Loki, les traces par OTLP vers Alloy puis Tempo. Dashboards et alertes vivent dans le repo homelab. Pas de « metrics service » dédié : l'API interroge Loki (et Prometheus en v2) en imposant le label du tenant.

## Conséquences

- Pas de RAM consommée par une seconde stack.
- La rétention est celle du homelab (7 jours pour les logs), ce qui suffit pour les logs affichés aux utilisateurs.
