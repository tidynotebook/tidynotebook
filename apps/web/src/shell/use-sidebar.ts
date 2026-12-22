import { useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { shownSidebarView } from '../lib/sidebar-view.ts';
import type { useFrameSize } from './use-frame-size.ts';
import { useNavigationDrawer } from './use-navigation-drawer.ts';
import type { useSidePanel } from './use-side-panel.ts';
import { useSidebarView } from './use-sidebar-view.ts';

/** The left sidebar: a docked panel, or a drawer over a narrow page. */
export function useSidebar(
  geometry: ReturnType<typeof useFrameSize>,
  side: ReturnType<typeof useSidePanel>,
) {
  const { pathname } = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawer = useNavigationDrawer(
    drawerOpen,
    setDrawerOpen,
    geometry.drawer,
  );
  const [chosenView, chooseView] = useSidebarView();
  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);
  function toggleDrawer(opener?: HTMLElement | null) {
    if (!drawerOpen) drawer.rememberOpener(opener);
    setDrawerOpen((open) => !open);
  }
  return {
    ...drawer,
    drawerOpen,
    size: side.left,
    view: shownSidebarView(chosenView, side.page === 'tasks'),
    chooseView,
    toggleDrawer,
    closeDrawer: () => setDrawerOpen(false),
    toggle: () => {
      if (geometry.drawer) toggleDrawer();
      else if (side.leftStepsAside) side.dismiss();
      else geometry.left.toggle();
    },
    /** Shows the sidebar when it is hidden. */
    show: () => {
      if (geometry.drawer) {
        drawer.rememberOpener(drawer.phoneButton.current);
        setDrawerOpen(true);
      } else if (side.left.collapsed) geometry.left.toggle();
    },
  };
}
