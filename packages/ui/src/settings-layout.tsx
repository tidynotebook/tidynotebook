/** Settings components opt into one density and spacing contract. */
import { type ReactNode } from 'react';
import { CardRowsContext } from './card-rows-context.ts';
import { Surface, Row } from './settings-surface.ts';
export function SettingsSurface({
  children,
}: {
  readonly children: ReactNode;
}): ReactNode {
  return <Surface.Provider value>{children}</Surface.Provider>;
}
export function SettingsRowActions({
  children,
}: {
  readonly children: ReactNode;
}): ReactNode {
  return (
    <Row.Provider value>
      <CardRowsContext value={false}>{children}</CardRowsContext>
    </Row.Provider>
  );
}
