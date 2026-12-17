import { createElement, type FunctionComponent } from 'react';
import { render } from 'react-email';
import { InvitationEmail, invitationSubject, type InvitationProps } from './invitation';

export interface EmailTemplates {
  invitation: InvitationProps;
}
export type EmailName = keyof EmailTemplates;

const templates: {
  [N in EmailName]: {
    component: FunctionComponent<EmailTemplates[N]>;
    subject: (p: EmailTemplates[N]) => string;
  };
} = {
  invitation: { component: InvitationEmail, subject: invitationSubject },
};

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export async function renderEmail<N extends EmailName>(
  name: N,
  props: EmailTemplates[N],
): Promise<RenderedEmail> {
  const { component, subject } = templates[name];
  const element = createElement(component, props);
  return {
    subject: subject(props),
    html: await render(element),
    text: await render(element, { plainText: true }),
  };
}
