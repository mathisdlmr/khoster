# Claude Structure

```sh
Your-project/
├── CLAUDE.md                    # Instructions de session et aperçu du projet -> C'est ici qu'on précise à claude d'utiliser des sub-agents pour déléguer les tâches et utiliser moins de contexte
├── CLAUDE.local.md              # Instructions locales propres au projet
├── .mcp.json                    # Connexions aux outils MCP externes : GitHub, Jira, Slack, etc.
└── .claude/
    ├── settings.json            # Permissions, hooks et règles partagées du projet
    ├── settings.local.json      # Configuration locale avec priorité sur la configuration partagée
    ├── rules/                   # Règles ciblées pour les sujets liés au style ou au comportement
    │   ├── code-style.md        # Conventions de style du code
    │   ├── testing.md           # Conventions et pratiques de test
    │   └── api-conventions.md   # Conventions relatives aux API
    ├── commands/                # Commandes slash personnalisées pour les workflows répétitifs
    │   ├── review.md            # Revue de code
    │   └── fix-issue.md         # Correction d’une issue
    ├── skills/                  # Workflows chargés automatiquement selon le contexte
    │   └── deploy/
    │       ├── SKILL.md         # Instructions principales du workflow de déploiement
    │       └── deploy-config.md # Configuration du déploiement
    ├── agents/                  # Agents spécialisés avec des contextes isolés
    │   ├── code-reviewer.md     # Agent dédié à la revue de code
    │   └── security-auditor.md  # Agent dédié à l’audit de sécurité
    └── hooks/                   # Scripts déclenchés par des événements
        └── validate-bash.sh     # Valide, formate ou bloque l’exécution de commandes Bash
```
