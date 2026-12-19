/**
 * @file src/capability.mts
 * @description Native Capability entrypoint (`io.github.awesome-os.cap-wm`).
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  WindowManager,
  type CreateWindowOptions,
  type Rect,
  type WindowManagerOptions,
  type WindowMode,
  type WindowState,
  type WmSnapshot,
  type WmWindow,
} from './index.mts';

export {
  WindowManager,
  type CreateWindowOptions,
  type Rect,
  type WindowManagerOptions,
  type WindowMode,
  type WindowState,
  type WmSnapshot,
  type WmWindow,
};

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export const capabilityManifest = JSON.parse(
  readFileSync(join(root, 'manifest.json'), 'utf8'),
) as Record<string, unknown>;

export function createWmCapability() {
  return {
    'wm.create': (options?: WindowManagerOptions) => new WindowManager(options),
    'wm.snapshot': (wm: WindowManager) => wm.snapshot(),
    'wm.solveTiling': (wm: WindowManager) => wm.solveTilingLayout(),
  };
}
