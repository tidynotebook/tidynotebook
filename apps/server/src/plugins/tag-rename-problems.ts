/** What a person reads when a rename of a tag cannot start or be undone. */
export const tagRenameTitles = {
  tag_rename_open: 'Another rename of a tag is not complete in this workspace.',
  tag_rename_limit:
    'This workspace has as many renames of tags to undo as it may.',
  tag_rename_newer: 'A newer rename changed the same tag in the same notes.',
  tag_rename_storage:
    'The storage is full, and this undo needs more than its rename used.',
  tags_unread: 'The server did not read the tags of each note yet.',
} as const;

export const tagRenameStatus = {
  tag_rename_open: { status: 409, code: 'tag_rename_open' },
  tag_rename_limit: { status: 409, code: 'tag_rename_limit' },
  tag_rename_newer: { status: 409, code: 'tag_rename_newer' },
  tag_rename_storage: { status: 413, code: 'tag_rename_storage' },
  tags_unread: { status: 409, code: 'tags_unread' },
} as const;
