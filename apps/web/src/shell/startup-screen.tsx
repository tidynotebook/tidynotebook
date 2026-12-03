import { productName } from '@notesapp/core';
import { AppMarkIcon, IdentityMark, Stack, Viewport } from '@notesapp/ui';
import type { ReactNode } from 'react';

export function StartupScreen({
  problem,
}: {
  readonly problem?: {
    readonly title: string;
    readonly description: string;
    readonly actions: ReactNode;
  };
}): ReactNode {
  return (
    <Viewport
      as="main"
      pad={4}
      gap={4}
      align="center"
      className="justify-center bg-surface text-center"
    >
      <IdentityMark size="brand">
        <AppMarkIcon />
      </IdentityMark>
      {problem === undefined ? (
        <Stack role="status" gap={1} align="center">
          <h1 className="text-title-page text-strong">{productName}</h1>
          <p className="text-secondary text-muted">Starting the app</p>
        </Stack>
      ) : (
        <Stack gap={4} align="center" className="max-w-sm">
          <Stack gap={1} role="alert">
            <h1 className="text-title-page text-strong">{problem.title}</h1>
            <p className="text-body text-muted">{problem.description}</p>
          </Stack>
          {problem.actions}
        </Stack>
      )}
    </Viewport>
  );
}
