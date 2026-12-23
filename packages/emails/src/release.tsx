import { Button, Heading, Link, Text } from 'react-email';
import { colors, Layout } from './layout';

export type ReleaseEmailKind =
  'awaitingApproval' | 'live' | 'rejected' | 'buildFailed' | 'deployFailed';

export interface ReleaseProps {
  kind: ReleaseEmailKind;
  appName: string;
  releaseNumber: number;
  /** The page to act from: the app page, or the approval queue for the admin. */
  actionUrl: string;
  /** The public site (live). */
  siteUrl?: string;
  /** Who uploaded it (awaitingApproval, sent to the admins). */
  authorName?: string;
  /** The admin's comment (rejected) or the platform's reason (deployFailed). */
  reason?: string;
  /** The GitHub Actions run (buildFailed). */
  runUrl?: string;
}

const copy: Record<
  ReleaseEmailKind,
  { subject: (p: ReleaseProps) => string; title: string; action: string }
> = {
  awaitingApproval: {
    subject: (p) => `${p.appName} v${p.releaseNumber} attend ta validation`,
    title: 'Une release attend ta validation',
    action: 'Voir la file de validation',
  },
  live: {
    subject: (p) => `${p.appName} est en ligne`,
    title: 'Ton site est en ligne',
    action: 'Voir mon app',
  },
  rejected: {
    subject: (p) => `${p.appName} v${p.releaseNumber} n'a pas été validée`,
    title: "Ta release n'a pas été validée",
    action: 'Déposer une nouvelle version',
  },
  buildFailed: {
    subject: (p) => `Le build de ${p.appName} a échoué`,
    title: 'Le build a échoué',
    action: 'Voir mon app',
  },
  deployFailed: {
    subject: (p) => `Le déploiement de ${p.appName} a échoué`,
    title: "Le déploiement n'a pas abouti",
    action: 'Voir mon app',
  },
};

export const releaseSubject = (p: ReleaseProps) => copy[p.kind].subject(p);

function Body(p: ReleaseProps) {
  const release = `la version ${p.releaseNumber} de ${p.appName}`;
  switch (p.kind) {
    case 'awaitingApproval':
      return (
        <Text>
          {p.authorName} a déposé {release}. Le build est passé : relis la PR et valide-la, ou
          refuse-la avec un mot d'explication.
        </Text>
      );
    case 'live':
      return (
        <Text>
          {release[0]!.toUpperCase() + release.slice(1)} est en ligne sur{' '}
          <Link href={p.siteUrl} style={{ color: colors.primary }}>
            {p.siteUrl?.replace(/^https:\/\//, '')}
          </Link>
          .
        </Text>
      );
    case 'rejected':
      return (
        <>
          <Text>
            {release[0]!.toUpperCase() + release.slice(1)} n'a pas été validée. Le motif :
          </Text>
          <Text style={{ borderLeft: `3px solid ${colors.primary}`, paddingLeft: 12 }}>
            {p.reason}
          </Text>
          <Text>Ton site actuel, s'il y en a un, reste en ligne.</Text>
        </>
      );
    case 'buildFailed':
      return (
        <Text>
          L'image de {release} n'a pas pu être construite.{' '}
          {p.runUrl ? (
            <>
              Les{' '}
              <Link href={p.runUrl} style={{ color: colors.primary }}>
                logs du build
              </Link>{' '}
              disent pourquoi.
            </>
          ) : null}{' '}
          Corrige le projet et dépose un nouveau zip.
        </Text>
      );
    case 'deployFailed':
      return (
        <>
          <Text>{release[0]!.toUpperCase() + release.slice(1)} n'a pas pu être mise en ligne.</Text>
          {p.reason ? <Text>{p.reason}</Text> : null}
        </>
      );
  }
}

export function ReleaseEmail(p: ReleaseProps) {
  const { title, action } = copy[p.kind];
  return (
    <Layout preview={releaseSubject(p)}>
      <Heading as="h1" style={{ fontSize: 24 }}>
        {title}
      </Heading>
      <Body {...p} />
      <Button
        href={p.actionUrl}
        style={{
          backgroundColor: colors.primary,
          borderRadius: 999,
          color: '#ffffff',
          padding: '12px 24px',
        }}
      >
        {action}
      </Button>
    </Layout>
  );
}
