/** The failure answers that the image worker can give to its parent. */
export const inspectionErrors = [
  'payload_too_large',
  'unsupported_media_type',
  'inconsistent_media_type',
  'invalid_image',
] as const;

export type InspectionError =
  | (typeof inspectionErrors)[number]
  /** The parent stopped the check, so the image can be good. */
  | 'timeout';

export type ImageInspectionFailure = {
  readonly ok: false;
  readonly error: InspectionError;
  readonly reason: string;
};

const reasons: Readonly<Record<InspectionError, string>> = {
  payload_too_large: 'The image is too large. Use a smaller image.',
  unsupported_media_type:
    'The image format is not supported. Use PNG, JPEG, GIF or WebP.',
  inconsistent_media_type:
    'The image does not match its file type. Export it as PNG, JPEG, GIF or WebP, then try again.',
  invalid_image:
    'The image cannot be read. Export it as PNG, JPEG, GIF or WebP, then try again.',
  timeout: 'The server is busy. Try again.',
};

/** Library or process text never forms part of a failure answer. */
export function inspectionFailure(
  error: InspectionError,
): ImageInspectionFailure {
  return { ok: false, error, reason: reasons[error] };
}
