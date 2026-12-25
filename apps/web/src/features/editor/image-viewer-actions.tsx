/** What the image viewer can do with one picture of a note. */
import type { ReactNode } from 'react';
import {
  ArrowRightIcon,
  Button,
  buttonClassName,
  CopyIcon,
  DownloadIcon,
  IconButton,
  Menu,
  MoreIcon,
} from '@tidynotebook/ui';
import type { ImageOpenRequest } from '@tidynotebook/editor';
import {
  actionNeedsPicture,
  imageActionLabels,
  imageActions,
  imageWidths,
  type ImageAction,
} from '../../lib/image-viewer.ts';

function actionIcon(action: ImageAction): ReactNode {
  if (action === 'download') return <DownloadIcon />;
  if (action === 'open') return <ArrowRightIcon />;
  return <CopyIcon />;
}

export function ImageViewerActions({
  image,
  phone,
  idle,
  run,
  onRemove,
  onResize,
}: {
  readonly image: ImageOpenRequest;
  readonly phone: boolean;
  /** True until the picture states its size. */
  readonly idle: boolean;
  readonly run: (action: ImageAction) => void;
  readonly onRemove: () => void;
  readonly onResize: (width: number | null) => void;
}): ReactNode {
  const widths =
    image.resize === undefined
      ? []
      : imageWidths(image.width).map(({ id, label, width, chosen }) => ({
          id,
          label,
          selected: chosen,
          group: 'width',
          onSelect: () => onResize(width),
        }));
  if (phone)
    return (
      <Menu
        phoneSheet
        label="Image actions"
        icon={<MoreIcon />}
        items={[
          ...imageActions(image.external).map((action) => ({
            id: action,
            label: imageActionLabels[action],
            icon: actionIcon(action),
            disabled: actionNeedsPicture(action) && idle,
            onSelect: () => {
              if (action === 'open')
                window.open(image.url, '_blank', 'noopener,noreferrer');
              else run(action);
            },
          })),
          ...widths,
          ...(image.remove === undefined
            ? []
            : [
                {
                  id: 'remove',
                  label: 'Remove image',
                  danger: true,
                  group: 'remove',
                  onSelect: onRemove,
                },
              ]),
        ]}
      />
    );
  return (
    <>
      {imageActions(image.external).map((action) =>
        action === 'open' ? (
          <a
            key={action}
            className={buttonClassName({
              variant: 'ghost',
              size: 'compact',
              iconOnly: true,
            })}
            href={image.url}
            target="_blank"
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
            aria-label={imageActionLabels[action]}
            data-tooltip={imageActionLabels[action]}
          >
            {actionIcon(action)}
          </a>
        ) : (
          <IconButton
            key={action}
            variant="ghost"
            label={imageActionLabels[action]}
            tooltip={imageActionLabels[action]}
            glyph={actionIcon(action)}
            disabled={actionNeedsPicture(action) && idle}
            onClick={() => {
              run(action);
            }}
          />
        ),
      )}
      {widths.length === 0 ? null : (
        <Menu label="Width in the note" items={widths}>
          Width
        </Menu>
      )}
      {image.remove === undefined ? null : (
        <Button variant="ghost" size="compact" onClick={onRemove}>
          Remove
        </Button>
      )}
    </>
  );
}
