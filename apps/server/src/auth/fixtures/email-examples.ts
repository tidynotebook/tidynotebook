/** Fixed, non-secret examples for golden files and visual review. */
import {
  invitationMessage,
  verificationMessage,
  workspaceInvitationMessage,
  signUpAttemptMessage,
  passwordResetMessage,
  passwordChangedMessage,
  testMessage,
  removalNoticeMessage,
} from '../messages.ts';

const base = {
  to: 'morgan.fernandez@example.test',
  origin: 'https://notebook.northshore-research.example.test',
};
const token = 'EXAMPLE_ONLY_gT4vrQ9mV7nC1bkW8zK2FnR0XpA6cQxK3vP8sZhW1uT7eJ5';
const inviterName = 'Alexandra Fernández de la Cruz';
const workspace = {
  ...base,
  workspaceName: 'Northshore Field Research and Accessibility Working Group',
  link: `${base.origin}/join#${token}_nQ7dK3aM8cY4wZ1vL6fF2hJ0sP5eW9qB7uG4vA1nT0rC5zX6mH3`,
  lifetimeHours: 168,
};
export const emailExamples = [
  {
    name: 'invitation',
    message: invitationMessage({
      ...base,
      link: `${base.origin}/invitation#${token}`,
      lifetimeHours: 168,
      inviterName,
    }),
  },
  {
    name: 'invitation-no-name',
    message: invitationMessage({
      ...base,
      link: `${base.origin}/invitation#${token}`,
      lifetimeHours: 168,
    }),
  },
  {
    name: 'workspace-invitation',
    message: workspaceInvitationMessage({ ...workspace, inviterName }),
  },
  {
    name: 'workspace-invitation-no-name',
    message: workspaceInvitationMessage({ ...workspace, inviterName: null }),
  },
  {
    name: 'verification',
    message: verificationMessage({
      ...base,
      link: `${base.origin}/verify#${token}`,
      lifetimeHours: 24,
    }),
  },
  { name: 'sign-up-attempt', message: signUpAttemptMessage(base) },
  {
    name: 'password-reset',
    message: passwordResetMessage({
      ...base,
      link: `${base.origin}/reset-password#${token}`,
      lifetimeHours: 1,
    }),
  },
  {
    name: 'password-changed',
    message: passwordChangedMessage({
      ...base,
      changedAt: '2026-10-23T14:05:00Z',
    }),
  },
  { name: 'test-message', message: testMessage(base) },
  ...[30, 7].flatMap((days) =>
    [true, false].map((portal) => ({
      name: `removal-${String(days)}-${portal ? 'billing' : 'administrator'}`,
      message: removalNoticeMessage({
        ...base,
        days,
        portal,
        removalAt: days === 7 ? '2026-10-30T00:30:00Z' : '2026-11-22T00:30:00Z',
      }),
    })),
  ),
  {
    name: 'support',
    message: testMessage({
      ...base,
      supportUrl: 'https://support.example.test/help?from=email&topic=account',
    }),
  },
  {
    name: 'long-addresses',
    message: invitationMessage({
      ...base,
      origin: `https://${'long-installation-name-'.repeat(2)}example.notes.example.com`,
      link: `https://${'long-installation-name-'.repeat(2)}example.notes.example.com/invitation#${'EXAMPLE-NOT-A-REAL-TOKEN-'.repeat(16)}`,
      supportUrl: `https://support.example.test/${'long-support-path/'.repeat(12)}`,
      inviterName: 'Alexandra ' + 'Longname'.repeat(14),
      lifetimeHours: 1,
    }),
  },
];
