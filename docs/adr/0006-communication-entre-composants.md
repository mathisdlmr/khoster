# 0006 : BullMQ entre processus Node, CRs entre l'API et l'opérateur

Statut : accepté (2026-12-16)

## Contexte

La première proposition faisait passer des jobs BullMQ entre NestJS et Go. BullMQ est une bibliothèque Node, et ses clients Go ne sont pas officiels.

## Décision

- BullMQ sur Redis uniquement entre l'API et le worker, tous deux en NestJS.
- Entre l'API et l'opérateur, aucune file : l'API écrit des CRs (via Git et ArgoCD) et lit leur `.status`.
- La vérité métier est en Postgres, Redis ne fait que transporter les jobs.

## Conséquences

- Ni RabbitMQ ni NATS à opérer.
- L'opérateur ne dépend d'aucun service Khoster.
- Si Redis est perdu, le job `reconcile-releases` relance les traitements à partir de l'état en base.
