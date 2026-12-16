# 0013 : Garage plutôt que MinIO en dev local

Statut : accepté (2026-12-16)

## Contexte

Le cadrage prévoyait MinIO dans `docker-compose.yaml` pour remplacer Garage en local. Au démarrage de M0, l'image `minio/minio` n'est plus publiée sur Docker Hub, et celle de quay.io demande une authentification.

## Décision

Le `docker-compose.yaml` lance Garage (`dxflrs/garage`), en un seul nœud, avec la région `garage` comme le NAS. La config est dans `dev/garage.toml`. `dev/garage-init.sh` crée une fois la disposition, une clé de dev factice et les buckets.

## Conséquences

- Même S3 en local et en prod : path-style, région, comportements identiques.
- Une étape en plus au premier démarrage (`dev/garage-init.sh`).
- Pas de console web : le CLI `garage` (`docker compose exec garage /garage ...`) la remplace.
