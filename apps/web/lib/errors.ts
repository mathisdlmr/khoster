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
  INVITATION_NOT_FOUND: "Cette invitation n'existe plus.",
  USER_NOT_FOUND: "Ce compte n'existe plus.",
  CROSS_SITE_REQUEST: 'Requête refusée. Recharge la page.',
};

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (messages[error.code]) return messages[error.code]!;
    if (error.status === 403) return "Tu n'as pas accès à cette action.";
  }
  return 'Une erreur est survenue. Réessaie.';
}
