import {
  Inline,
  Button,
  buttonClassName,
  Page,
  PageHeader,
} from '@tidynotebook/ui';
/**
 * The screen of a route boundary.
 *
 * The router renders it in place of a page whose render failed. The page
 * boundary draws it in the outlet of the workspace frame, so the sidebar and
 * the header stay. The application boundary draws it with no frame.
 *
 * `lib/route-error.ts` decides the words, the second action and the log
 * fields, so this component only draws them: the title, one sentence, Reload
 * as the one primary action, and a link to the notes of the workspace when
 * that is another page. The failure goes to the log and to the error reports
 * once for each error.
 */
import { Component, useEffect, type ReactNode } from 'react';
import { Link, useLocation, useParams } from 'react-router';

import {
  openNotesLabel,
  reloadLabel,
  routeErrorLog,
  routeErrorScreen,
  type RouteErrorScope,
} from '../lib/route-error.ts';
import { reportCaughtError } from '../lib/error-reports-start.ts';
import { leaveComingTask } from '../features/tasks/coming-task.ts';
import { webLogger } from '../logging.ts';
import { useDocumentTitle } from './document-title.ts';
import { StartupScreen } from './startup-screen.ts';

type BoundaryProps = {
  readonly scope: RouteErrorScope;
  readonly children: ReactNode;
};

type RenderBoundaryProps = BoundaryProps & { readonly locationKey: string };
type RenderBoundaryState = {
  readonly locationKey: string;
  readonly failure: { readonly error: unknown } | null;
};

class RenderBoundary extends Component<
  RenderBoundaryProps,
  RenderBoundaryState
> {
  override state: RenderBoundaryState = {
    locationKey: this.props.locationKey,
    failure: null,
  };

  static getDerivedStateFromError(
    error: unknown,
  ): Pick<RenderBoundaryState, 'failure'> {
    return { failure: { error } };
  }

  static getDerivedStateFromProps(
    props: RenderBoundaryProps,
    state: RenderBoundaryState,
  ): RenderBoundaryState | null {
    if (props.locationKey === state.locationKey) return null;
    return { locationKey: props.locationKey, failure: null };
  }

  override render(): ReactNode {
    const { failure } = this.state;
    return failure === null ? (
      this.props.children
    ) : (
      <RouteError scope={this.props.scope} error={failure.error} />
    );
  }
}

export function RouteBoundary(props: BoundaryProps): ReactNode {
  const { key } = useLocation();
  return <RenderBoundary {...props} locationKey={key} />;
}

/** What a boundary shows in place of the page that failed. */
function RouteError({
  scope,
  error,
}: {
  readonly scope: RouteErrorScope;
  readonly error: unknown;
}): ReactNode {
  const location = useLocation();
  const params = useParams();
  const workspaceId =
    typeof params.workspaceId === 'string' ? params.workspaceId : null;
  const screen = routeErrorScreen({
    scope,
    error,
    pathname: location.pathname,
    workspaceId,
  });
  useDocumentTitle(screen.title);

  useEffect(() => {
    webLogger.emit('web.render_failed', routeErrorLog(scope, error));
    reportCaughtError(error);
    leaveComingTask();
  }, [scope, error]);

  const actions = (
    <>
      <Button
        onClick={(): void => {
          window.location.reload();
        }}
      >
        {reloadLabel}
      </Button>
      {screen.notesPath === null ? null : (
        <Link
          className={buttonClassName({ variant: 'secondary' })}
          to={screen.notesPath}
        >
          {openNotesLabel}
        </Link>
      )}
    </>
  );
  return scope === 'application' ? (
    <StartupScreen
      problem={{
        ...screen,
        actions: (
          <Inline gap={2} wrap justify="center">
            {actions}
          </Inline>
        ),
      }}
    />
  ) : (
    <Page>
      <PageHeader
        title={screen.title}
        description={screen.description}
        actions={actions}
      />
      <app-version />
    </Page>
  );
}
