/** The compact document scale of a template, separate from note editing. */
import type { ComponentPropsWithRef, ReactNode } from 'react';
import { noteProseClassName } from './static.ts';
export function PreviewSurface({
  plain = false,
  fill = false,
  expandOnPhone = false,
  className = '',
  ...props
}: ComponentPropsWithRef<'div'> & {
  /** The text alone, with no edge and no scroll of its own. */
  readonly plain?: boolean;
  readonly fill?: boolean;
  readonly expandOnPhone?: boolean;
}): ReactNode {
  return (
    <div
      {...props}
      className={`${plain ? '' : `${fill ? 'flex-1 overflow-auto' : expandOnPhone ? 'fine:max-h-72 fine:overflow-auto' : 'max-h-72 overflow-auto'} rounded-lg border border-edge-subtle bg-app p-4`} flex flex-col gap-2 text-body text-strong ${noteProseClassName} content-h1:text-title-header content-h2:text-label content-h3:text-label content-h4:text-label content-h5:text-label content-h6:text-label content-emphasis:text-label content-th:text-label content-ul:list-disc content-task-list-item:list-none content-task-list-item-input:size-4 content-task-list-item:flex content-task-list-item:items-center content-task-list-item:gap-2 content-task-list-item-input:align-middle content-notes-task-mark:hidden content-ol:list-decimal content-pre:bg-surface content-pre:p-3 content-a:text-accent content-table-cell:min-w-table-cell-min content-table-cell:max-w-table-cell content-table-cell:p-2 content-img:max-w-full ${className}`}
    />
  );
}
