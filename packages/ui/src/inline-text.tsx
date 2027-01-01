import { Fragment, type ReactNode } from 'react';

/** Keep a word or path segment intact unless it exceeds the whole column. */
export function WrapText({
  children,
}: {
  readonly children: string;
}): ReactNode {
  return children.split(/(\s+|\/)/).map((part, index) =>
    part === '/' ? (
      <Fragment key={index}>
        /<wbr />
      </Fragment>
    ) : /^\s+$/.test(part) ? (
      part
    ) : (
      <span
        key={index}
        className="inline-block w-max max-w-full align-top wrap-anywhere"
      >
        {part}
      </span>
    ),
  );
}
