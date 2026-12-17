import { Button, Heading, Text } from 'react-email';
import { colors, Layout } from './layout';

export interface PasswordResetProps {
  resetUrl: string;
}

export const passwordResetSubject = () => 'Réinitialise ton mot de passe Khoster';

export function PasswordResetEmail({ resetUrl }: PasswordResetProps) {
  return (
    <Layout preview="Choisis un nouveau mot de passe">
      <Heading as="h1" style={{ fontSize: 24 }}>
        Mot de passe oublié ?
      </Heading>
      <Text>
        Choisis un nouveau mot de passe avec le bouton ci-dessous. Toutes tes sessions seront
        fermées.
      </Text>
      <Button
        href={resetUrl}
        style={{
          backgroundColor: colors.primary,
          borderRadius: 999,
          color: '#ffffff',
          padding: '12px 24px',
        }}
      >
        Choisir un mot de passe
      </Button>
      <Text style={{ color: colors.muted, fontSize: 14 }}>
        Ce lien ne sert qu'une fois et expire dans une heure. Si tu n'as rien demandé, ignore cet
        email : ton mot de passe reste le même.
      </Text>
    </Layout>
  );
}
