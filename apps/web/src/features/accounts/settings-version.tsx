import { useEffect, useState, type ReactNode } from 'react';
import { focusOutlineInset, Region, StatusLine } from '@tidynotebook/ui';
import { pageBuild } from '../../lib/page-build.ts';
import { copyText } from '../../platform.ts';

/** How long the result of a copy stays. */
const resultMs = 2000;

/** The version of the page below the list of Settings. A press copies it. */
export function SettingsVersion(): ReactNode {
  const { version = '' } = pageBuild();
  const [result, setResult] = useState('');
  useEffect(() => {
    if (result === '') return;
    const timeout = window.setTimeout(() => setResult(''), resultMs);
    return () => window.clearTimeout(timeout);
  }, [result]);
  return (
    <Region
      scroll="none"
      edge="top"
      safeArea
      pad={{ fine: 2, coarse: 4 }}
      className="shrink-0"
    >
      <StatusLine
        as="button"
        type="button"
        data-app-version=""
        aria-label={`Version ${version}. Copy`}
        className={`flex w-full cursor-pointer items-center rounded-md bg-transparent text-left text-secondary text-muted hover:bg-hover ${focusOutlineInset}`}
        onClick={() => {
          void copyText(version).then((done) =>
            setResult(done ? 'Copied' : 'The version was not copied'),
          );
        }}
      >
        {result === '' ? `Version ${version}` : result}
      </StatusLine>
      <span role="status" className="sr-only">
        {result}
      </span>
    </Region>
  );
}
