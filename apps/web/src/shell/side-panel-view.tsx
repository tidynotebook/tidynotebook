import type { ReactNode } from 'react';
import {
  frameSideClass,
  frameSideSheetClass,
  PhoneSheetHeader,
  transitionSheet,
  transitionSheetScrim,
} from '@tidynotebook/ui';
import { FrameSeparator } from './frame-separator.tsx';
import { sidePanelTitle } from './side-panel.ts';
import type { ShellFrameModel } from './use-shell-frame.ts';

/** The panel at the right edge, or the sheet that replaces it. */
export function SidePanel({
  frame: { side, sidebar, geometry },
}: {
  readonly frame: ShellFrameModel;
}): ReactNode {
  const title = sidePanelTitle(side.page);
  const { size } = geometry.right;
  return (
    <>
      {side.sheetOpen && (
        <div
          aria-hidden="true"
          data-frame-side-scrim=""
          className={`fixed inset-0 z-30 bg-scrim/70 ${transitionSheetScrim}`}
          onClickCapture={side.dropSecondTap}
          onClick={side.close}
        />
      )}
      <aside
        id="frame-side"
        aria-label={title}
        inert={sidebar.modal}
        hidden={!side.visible}
        onClickCapture={side.dropSecondTap}
        className={`${side.overlay ? `${frameSideSheetClass} ${transitionSheet}` : frameSideClass} ${side.visible ? 'flex' : 'hidden'}`}
      >
        {side.overlay && (
          <PhoneSheetHeader
            title={title}
            closeLabel="Close the side panel"
            closeRef={side.closeButton}
            onClose={side.close}
          />
        )}
        <div
          ref={side.setTarget}
          className="flex-1 overflow-y-auto overscroll-contain"
        />
      </aside>
      {/* A dialog keeps this container inert while a separator mounts. */}
      <div className="contents">
        {side.available &&
          !sidebar.modal &&
          !side.overlay &&
          (side.band === 'wide' || side.visible) && (
            <FrameSeparator
              edge="right"
              controls="frame-side"
              {...geometry.right}
              size={side.band === 'wide' ? size : { ...size, collapsed: false }}
              commit={side.commit}
            />
          )}
      </div>
    </>
  );
}
