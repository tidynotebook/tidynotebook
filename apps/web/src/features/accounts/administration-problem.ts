import { problemMessage } from '../../app/problem-message.ts';
import { problemCode } from '../../lib/problem-text.ts';

/** Only an administrator meets these, so the first screen does not load them. */
const sentences: Readonly<Record<string, string>> = {
  setting_locked:
    'The server environment sets this, so it changes there and not on this page.',
  setting_required:
    'Anybody can sign up now, and sign-up needs this. Let only invited people make an account first.',
  legal_document_unfinished: 'Fill each blank of the template before you save.',
  mail_password_required:
    'Enter the password of the user name, or leave the user name empty.',
  open_registration_unavailable:
    'Open sign-up needs a mail server, an address for published pages and legal documents first.',
};

/** The sentence of a refused change of the installation. */
export function administrationProblem(error: unknown): string {
  const message = problemMessage(error);
  return sentences[problemCode(error) ?? ''] ?? message;
}
