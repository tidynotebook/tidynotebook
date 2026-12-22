import { useLocation, useNavigate } from 'react-router';
import { afterTaskClose } from './task-path.ts';

/** Takes the selected task out of the address. The caller moves the focus. */
export function useCloseTask(workspaceId: string, list: string): () => void {
  const navigate = useNavigate();
  const location = useLocation();
  return () => {
    const next = afterTaskClose(
      workspaceId,
      list,
      location.state?.taskDetailsOpenedHere === true,
    );
    if (next === -1) void navigate(next);
    else void navigate(next, { replace: true });
  };
}
