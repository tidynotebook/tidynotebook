import { productName } from '@tidynotebook/core';
import { AppMarkIcon, IdentityMark, Stack, Viewport } from '@tidynotebook/ui';
import { createElement, type ReactNode } from 'react';

export function StartupScreen({
  problem,
}: {
  readonly problem?: {
    readonly title: string;
    readonly description: string;
    readonly actions: ReactNode;
  };
}): ReactNode {
  const details =
    problem === undefined
      ? createElement(
          Stack,
          { role: 'status', gap: 1, align: 'center' },
          createElement(
            'h1',
            { className: 'text-title-page text-strong' },
            productName,
          ),
          createElement(
            'p',
            { className: 'text-secondary text-muted' },
            'Starting the app',
          ),
        )
      : createElement(
          Stack,
          { gap: 4, align: 'center', className: 'max-w-sm' },
          createElement(
            Stack,
            { gap: 1, role: 'alert' },
            createElement(
              'h1',
              { className: 'text-title-page text-strong' },
              problem.title,
            ),
            createElement(
              'p',
              { className: 'text-body text-muted' },
              problem.description,
            ),
          ),
          problem.actions,
          createElement('app-version'),
        );
  return createElement(
    Viewport,
    {
      as: 'main',
      pad: 4,
      gap: 4,
      align: 'center',
      className: 'justify-center bg-surface text-center',
    },
    createElement(IdentityMark, {
      size: 'brand',
      children: createElement(AppMarkIcon),
    }),
    details,
  );
}
