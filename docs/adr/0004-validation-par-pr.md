# 0004 : validation humaine par PR et approbation dans Khoster

Statut : accepté (2026-12-16)

## Contexte

L'administrateur veut relire tout code avant sa mise en ligne et pouvoir relier chaque image au code exact déposé.

## Décision

- Chaque upload devient une PR dans `khoster-builds`, qui remplace le dossier `tenants/<user>/<app>/`.
- L'administrateur relit le diff sur GitHub. Il approuve ou refuse ensuite dans Khoster : c'est la seule validation.
- L'approbation merge la PR, pose le tag `<user>/<app>/v<N>` et déploie l'image par digest.

## Conséquences

- L'administrateur ne relit que ce qui change depuis la version en ligne.
- La traçabilité est complète : release, PR, tag, digest.
- Un rollback vers une version déjà approuvée ne demande pas de nouvelle relecture.
- Rien n'est mis en ligne si l'administrateur n'est pas disponible. C'est voulu.
