import { ApiError } from './api';

// API messages are English (logs, tooling); the interface speaks French, informally (07-design-system.md).
const messages: Record<string, string> = {
  INVALID_CREDENTIALS: 'Email ou mot de passe incorrect.',
  TOO_MANY_REQUESTS: 'Trop de tentatives. Réessaie dans quelques minutes.',
  INVITATION_INVALID: "Ce lien d'invitation n'est plus valide. Demande une nouvelle invitation.",
  RESET_TOKEN_INVALID: 'Ce lien a expiré ou a déjà servi. Refais une demande.',
  SLUG_TAKEN: 'Ce nom est déjà pris.',
  EMAIL_TAKEN: 'Un compte existe déjà avec cet email.',
  CANNOT_CHANGE_SELF: 'Tu ne peux pas modifier ton propre compte.',
  CANNOT_DELETE_ADMIN: 'Un compte admin ne peut pas être supprimé.',
  SESSION_NOT_FOUND: 'Cet appareil est déjà déconnecté.',
  INVITATION_NOT_FOUND: "Cette invitation n'existe plus.",
  USER_NOT_FOUND: "Ce compte n'existe plus.",
  CROSS_SITE_REQUEST: 'Requête refusée. Recharge la page.',
  APP_NOT_FOUND: "Cette app n'existe plus.",
  APP_LIMIT_REACHED: 'Tu as déjà 4 apps, le maximum. Supprimes-en une pour en créer une autre.',
  APP_SLUG_TAKEN: 'Tu as déjà une app avec cette adresse.',
  HOSTNAME_TAKEN: 'Cette adresse est déjà utilisée. Choisis-en une autre.',
  OUTPUT_DIR_REACT_ONLY: 'Le dossier de sortie ne concerne que les apps React.',
  RELEASE_NOT_FOUND: "Cette release n'existe plus.",
  RELEASE_IN_PROGRESS:
    'Une release est en cours de déploiement : attends la fin avant d’en déposer une autre.',
  RELEASE_NOT_CANCELLABLE: 'Cette release ne peut plus être annulée.',
  ENV_KEY_TAKEN: 'Ce nom est déjà utilisé par une variable ou un secret de l’app.',
  SECRET_NOT_FOUND: 'Ce secret n’existe plus.',
  RELEASE_NOT_ROLLBACKABLE: 'Seule une version déjà remplacée peut être remise en ligne.',
  RELEASE_NOT_AWAITING_APPROVAL:
    'Cette release n’attend plus de relecture : elle a été annulée ou déjà traitée.',
  RUNTIME_ENV_NEXTJS_ONLY: 'Les variables d’exécution ne concernent que les apps Next.js.',
  UPLOAD_TOO_LARGE: 'Ton zip dépasse 50 Mo.',
  UPLOAD_MISSING: 'Aucun zip reçu. Réessaie.',
};

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (messages[error.code]) return messages[error.code]!;
    if (error.status === 503)
      return 'Le service est momentanément indisponible. Réessaie dans un instant.';
    if (error.status === 403) return "Tu n'as pas accès à cette action.";
  }
  return 'Une erreur est survenue. Réessaie.';
}
