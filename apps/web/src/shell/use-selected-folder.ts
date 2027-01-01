import { useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import {
  isAllNotes,
  selectedFolderOrRoot,
  selectionForOpenNote,
} from '../lib/folder-selection.ts';

/** The folder that receives a new note or a new folder. */
export function useSelectedFolder({
  workspaceId,
  openNotePath,
  folders,
  loading,
}: {
  workspaceId: string;
  openNotePath: string | null;
  /** Every folder of the tree. */
  folders: readonly string[];
  loading: boolean;
}) {
  const { key: navigation, pathname } = useLocation();
  const [selected, select] = useState('');
  useEffect(() => {
    select('');
  }, [workspaceId]);
  // Opening a note selects the folder of that note. The rule runs on the
  // address of the screen and not only on the path value, because a person who
  // selects another folder and then opens the same note again has opened a
  // note: that act moves the selection back to its folder.
  useEffect(() => {
    select((current) => selectionForOpenNote(current, openNotePath));
  }, [openNotePath, navigation]);
  // All notes shows no folder, so a new note there goes outside every folder,
  // from the button of the page and from the search. A folder that the person
  // selects after that keeps the selection.
  useEffect(() => {
    if (isAllNotes(pathname)) select('');
  }, [pathname]);
  // A folder that left the tree cannot be a parent. The list of an area that
  // has not answered yet holds nothing, so the check waits for the answer:
  // without that wait every background refresh would send the selection of
  // the person back to the top.
  useEffect(() => {
    if (loading) return;
    select((current) => selectedFolderOrRoot(current, folders));
  }, [folders, loading]);
  return [selected, select] as const;
}
