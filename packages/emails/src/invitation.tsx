import { Button, Heading, Text } from 'react-email';
import { colors, Layout } from './layout';

export interface InvitationProps {
  inviterName: string;
  inviteUrl: string;
  /** ISO 8601: job data goes through JSON. */
  expiresAt: string;
}

export const invitationSubject = (p: InvitationProps) => `${p.inviterName} t'invite sur Khoster`;

export function InvitationEmail({ inviterName, inviteUrl, expiresAt }: InvitationProps) {
  const expires = new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'long',
    timeZone: 'Europe/Paris',
  }).format(new Date(expiresAt));
  return (
    <Layout preview={`${inviterName} t'invite à héberger ton site sur Khoster`}>
      <Heading as="h1" style={{ fontSize: 24 }}>
        Bienvenue sur Khoster
      </Heading>
      <Text>
        {inviterName} t'invite à créer ton compte. Tu pourras y déposer ton site et le mettre en
        ligne sur ton adresse à toi.
      </Text>
      <Button
        href={inviteUrl}
        style={{
          backgroundColor: colors.primary,
          borderRadius: 999,
          color: '#ffffff',
          padding: '12px 24px',
        }}
      >
        Créer mon compte
      </Button>
      <Text style={{ color: colors.muted, fontSize: 14 }}>
        Ce lien ne sert qu'une fois et expire le {expires}.
      </Text>
    </Layout>
  );
}
