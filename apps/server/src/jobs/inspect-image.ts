/**
 * Bounded image inspection job.
 *
 * Spawns an isolated child process to inspect and validate uploaded images
 * using Sharp. Enforces pixel caps and media type consistency without trusting
 * declared MIME types.
 *
 * **The image library runs in a sandbox.** A decoder is native code that reads
 * bytes of a stranger, and the permissions of Node do not bind native code. So
 * the child gets no permission to load native code, and Sharp then loads its
 * WebAssembly build. That code reaches the system only through functions of
 * Node, which the permissions do bind: the child reads its own program and the
 * one image. It writes no file, starts no process and opens no connection. It
 * also gets no environment, because the environment of the server holds
 * secrets.
 */
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isAllowedMediaType } from '@tidynotebook/core';
import type { AttachmentMediaType } from '@tidynotebook/core';
import {
  inspectionErrors,
  inspectionFailure,
  type ImageInspectionFailure,
} from './inspection-failure.ts';

export type ImageInspectionResult =
  | {
      readonly ok: true;
      readonly mediaType: AttachmentMediaType;
      readonly width: number;
      readonly height: number;
    }
  | ImageInspectionFailure;

/**
 * Reads one worker answer, or `null` when the text does not carry one.
 *
 * The worker is a separate process, so its output is text that this process
 * did not build. A partial write, a library notice on standard output, or an
 * older worker can all produce something else. The parser refuses each of
 * them, and the caller turns the refusal into the one failure that the person
 * can act on, so an unchecked shape never reaches the upload handler.
 */
export function parseInspection(value: unknown): ImageInspectionResult | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return null;
  const record: Record<string, unknown> = Object.fromEntries(
    Object.entries(value),
  );
  const ok: unknown = record['ok'];
  if (typeof ok !== 'boolean') return null;
  if (ok) {
    const mediaType: unknown = record['mediaType'];
    const width: unknown = record['width'];
    const height: unknown = record['height'];
    if (typeof mediaType !== 'string' || !isAllowedMediaType(mediaType))
      return null;
    if (typeof width !== 'number' || typeof height !== 'number') return null;
    if (!Number.isInteger(width) || !Number.isInteger(height)) return null;
    if (width <= 0 || height <= 0) return null;
    return { ok: true, mediaType, width, height };
  }
  const reported: unknown = record['error'];
  const error = inspectionErrors.find((entry) => entry === reported);
  return inspectionFailure(error ?? 'invalid_image');
}

const here = dirname(fileURLToPath(import.meta.url));
const workerPath = existsSync(join(here, 'inspect-image-worker.js'))
  ? join(here, 'inspect-image-worker.js')
  : join(here, 'inspect-image-worker.ts');

/** The files of the server package and of the packages that the worker loads. */
const programRoots = [
  join(here, '..', '..'),
  createRequire(import.meta.url)
    .resolve('sharp')
    .replace(/([\\/]node_modules)[\\/].*$/s, `$1${sep}`),
];

/**
 * The Node options of a process that reads only its program and one image.
 *
 * The library runs its threads as Node workers, which keep the permissions of
 * the process.
 */
export function sandboxOptions(filePath: string): string[] {
  return [
    '--permission',
    '--allow-worker',
    ...[...programRoots, filePath].map((path) => `--allow-fs-read=${path}`),
    '--max-old-space-size=128',
  ];
}

export type ImageInspectionLimits = {
  readonly timeoutMs?: number;
  /** The memory of the image library. The process itself needs about 100 MiB. */
  readonly memoryBytes?: number;
};

/** Enough for the pixel limit of the worker at four bytes for each pixel. */
const defaultMemoryBytes = 512 * 1024 * 1024;

export async function inspectImage(
  filePath: string,
  declaredMediaType: string,
  {
    timeoutMs = 5000,
    memoryBytes = defaultMemoryBytes,
  }: ImageInspectionLimits = {},
): Promise<ImageInspectionResult> {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [
        ...sandboxOptions(filePath),
        workerPath,
        filePath,
        declaredMediaType,
        String(memoryBytes),
      ],
      {
        timeout: timeoutMs,
        killSignal: 'SIGKILL',
        maxBuffer: 1024 * 1024,
        env: {},
      },
      (error, stdout) => {
        if (error) {
          if (error.killed) {
            resolve(inspectionFailure('timeout'));
            return;
          }
          const text = stdout.trim();
          if (!text) {
            resolve(inspectionFailure('invalid_image'));
            return;
          }
        }
        let parsed: unknown;
        try {
          parsed = JSON.parse(stdout.trim());
        } catch {
          resolve(inspectionFailure('invalid_image'));
          return;
        }
        resolve(parseInspection(parsed) ?? inspectionFailure('invalid_image'));
      },
    );
  });
}
