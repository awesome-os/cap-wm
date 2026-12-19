/**
 * @file src/index.mts
 * @description Zero-dependency deterministic Window Manager protocol and state
 * machine for Awesome-OS (`io.github.awesome-os.cap-wm`).
 */

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type WindowMode = 'floating' | 'tiling-2d';

export type WindowState = 'normal' | 'minimized' | 'maximized';

export interface WmWindow {
  id: string;
  title: string;
  rect: Rect;
  restoreRect: Rect;
  state: WindowState;
  minWidth: number;
  minHeight: number;
  resizable: boolean;
  appId?: string;
  focused: boolean;
}

export interface CreateWindowOptions {
  id?: string;
  title: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  minWidth?: number;
  minHeight?: number;
  resizable?: boolean;
  state?: WindowState;
  appId?: string;
  focus?: boolean;
}

export interface WindowManagerOptions {
  workArea?: Rect;
  mode?: WindowMode;
  gap?: number;
  masterRatio?: number;
}

export interface WmSnapshot {
  version: 1;
  workArea: Rect;
  mode: WindowMode;
  gap: number;
  masterRatio: number;
  nextId: number;
  focusedId: string | null;
  zOrder: string[];
  windows: WmWindow[];
}

const DEFAULT_WORK_AREA: Rect = { x: 0, y: 0, width: 1280, height: 720 };
const DEFAULT_WIDTH = 640;
const DEFAULT_HEIGHT = 400;
const DEFAULT_MIN_WIDTH = 160;
const DEFAULT_MIN_HEIGHT = 100;
const DEFAULT_GAP = 8;
const DEFAULT_MASTER_RATIO = 0.55;
const CASCADE_STEP = 28;

function cloneRect(r: Rect): Rect {
  return { x: r.x, y: r.y, width: r.width, height: r.height };
}

function cloneWindow(w: WmWindow): WmWindow {
  const out: WmWindow = {
    id: w.id,
    title: w.title,
    rect: cloneRect(w.rect),
    restoreRect: cloneRect(w.restoreRect),
    state: w.state,
    minWidth: w.minWidth,
    minHeight: w.minHeight,
    resizable: w.resizable,
    focused: w.focused,
  };
  if (w.appId !== undefined) out.appId = w.appId;
  return out;
}

function normalizeWorkArea(rect: Rect): Rect {
  return {
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    width: Math.max(1, Math.round(rect.width)),
    height: Math.max(1, Math.round(rect.height)),
  };
}

function clampPosition(
  x: number,
  y: number,
  width: number,
  height: number,
  workArea: Rect,
): { x: number; y: number } {
  const maxX = workArea.x + Math.max(0, workArea.width - width);
  const maxY = workArea.y + Math.max(0, workArea.height - height);
  return {
    x: Math.min(Math.max(Math.round(x), workArea.x), maxX),
    y: Math.min(Math.max(Math.round(y), workArea.y), maxY),
  };
}

function clampRect(
  rect: Rect,
  minWidth: number,
  minHeight: number,
  workArea: Rect,
): Rect {
  const maxW = Math.max(minWidth, workArea.width);
  const maxH = Math.max(minHeight, workArea.height);
  const width = Math.min(Math.max(Math.round(rect.width), minWidth), maxW);
  const height = Math.min(Math.max(Math.round(rect.height), minHeight), maxH);
  const pos = clampPosition(rect.x, rect.y, width, height, workArea);
  return { x: pos.x, y: pos.y, width, height };
}

function clampMasterRatio(ratio: number): number {
  return Math.min(0.85, Math.max(0.15, ratio));
}

export class WindowManager {
  #workArea: Rect;
  #mode: WindowMode;
  #gap: number;
  #masterRatio: number;
  #nextId: number;
  #focusedId: string | null;
  #zOrder: string[];
  #windows: Map<string, WmWindow>;

  constructor(options: WindowManagerOptions = {}) {
    this.#workArea = normalizeWorkArea(options.workArea ?? DEFAULT_WORK_AREA);
    this.#mode = options.mode ?? 'floating';
    this.#gap = Math.max(0, Math.round(options.gap ?? DEFAULT_GAP));
    this.#masterRatio = clampMasterRatio(options.masterRatio ?? DEFAULT_MASTER_RATIO);
    this.#nextId = 1;
    this.#focusedId = null;
    this.#zOrder = [];
    this.#windows = new Map();
  }

  get workArea(): Rect {
    return cloneRect(this.#workArea);
  }

  get mode(): WindowMode {
    return this.#mode;
  }

  get gap(): number {
    return this.#gap;
  }

  get masterRatio(): number {
    return this.#masterRatio;
  }

  getWindow(id: string): WmWindow | null {
    const win = this.#windows.get(id);
    return win ? cloneWindow(win) : null;
  }

  listWindows(): WmWindow[] {
    return this.#zOrder
      .map((id) => this.#windows.get(id))
      .filter((w): w is WmWindow => w !== undefined)
      .map(cloneWindow);
  }

  getZOrder(): string[] {
    return [...this.#zOrder];
  }

  getFocusedId(): string | null {
    return this.#focusedId;
  }

  #syncFocusedFlags(): void {
    for (const win of this.#windows.values()) {
      win.focused = win.id === this.#focusedId;
    }
  }

  #requireWindow(id: string): WmWindow {
    const win = this.#windows.get(id);
    if (!win) {
      throw new Error(`Window not found: ${id}`);
    }
    return win;
  }

  #focusTopmostVisible(): void {
    for (let i = this.#zOrder.length - 1; i >= 0; i--) {
      const id = this.#zOrder[i];
      const win = this.#windows.get(id);
      if (win && win.state !== 'minimized') {
        this.#focusedId = id;
        this.#syncFocusedFlags();
        return;
      }
    }
    this.#focusedId = null;
    this.#syncFocusedFlags();
  }

  createWindow(opts: CreateWindowOptions): WmWindow {
    const id = opts.id ?? `win-${this.#nextId++}`;
    if (this.#windows.has(id)) {
      throw new Error(`Window id already exists: ${id}`);
    }

    const minWidth = Math.max(1, Math.round(opts.minWidth ?? DEFAULT_MIN_WIDTH));
    const minHeight = Math.max(1, Math.round(opts.minHeight ?? DEFAULT_MIN_HEIGHT));
    const resizable = opts.resizable ?? true;
    const state: WindowState = opts.state ?? 'normal';

    const cascadeIndex = this.#zOrder.length;
    const defaultX = this.#workArea.x + ((cascadeIndex * CASCADE_STEP) % Math.max(1, Math.floor(this.#workArea.width / 3)));
    const defaultY = this.#workArea.y + ((cascadeIndex * CASCADE_STEP) % Math.max(1, Math.floor(this.#workArea.height / 3)));

    const rawRect: Rect = {
      x: opts.x ?? defaultX,
      y: opts.y ?? defaultY,
      width: opts.width ?? Math.min(DEFAULT_WIDTH, this.#workArea.width),
      height: opts.height ?? Math.min(DEFAULT_HEIGHT, this.#workArea.height),
    };

    const normalRect = clampRect(rawRect, minWidth, minHeight, this.#workArea);
    const activeRect = state === 'maximized' ? cloneRect(this.#workArea) : cloneRect(normalRect);

    const win: WmWindow = {
      id,
      title: opts.title,
      rect: activeRect,
      restoreRect: cloneRect(normalRect),
      state,
      minWidth,
      minHeight,
      resizable,
      focused: false,
    };
    if (opts.appId !== undefined) win.appId = opts.appId;

    this.#windows.set(id, win);
    this.#zOrder.push(id);

    const shouldFocus = opts.focus ?? state !== 'minimized';
    if (shouldFocus && state !== 'minimized') {
      this.#focusedId = id;
    }
    this.#syncFocusedFlags();

    if (this.#mode === 'tiling-2d') {
      this.solveTilingLayout();
    }

    return cloneWindow(this.#requireWindow(id));
  }

  focusWindow(id: string): WmWindow {
    const win = this.#requireWindow(id);
    if (win.state === 'minimized') {
      win.state = 'normal';
      win.rect = clampRect(win.restoreRect, win.minWidth, win.minHeight, this.#workArea);
      if (this.#mode === 'tiling-2d') {
        this.#moveToTop(id);
        this.#focusedId = id;
        this.#syncFocusedFlags();
        this.solveTilingLayout();
        return cloneWindow(win);
      }
    }
    this.#moveToTop(id);
    this.#focusedId = id;
    this.#syncFocusedFlags();
    return cloneWindow(win);
  }

  #moveToTop(id: string): void {
    const idx = this.#zOrder.indexOf(id);
    if (idx !== -1 && idx !== this.#zOrder.length - 1) {
      this.#zOrder.splice(idx, 1);
      this.#zOrder.push(id);
    }
  }

  moveWindow(id: string, x: number, y: number): WmWindow {
    const win = this.#requireWindow(id);
    if (win.state === 'maximized') {
      return cloneWindow(win);
    }
    const pos = clampPosition(x, y, win.rect.width, win.rect.height, this.#workArea);
    win.rect.x = pos.x;
    win.rect.y = pos.y;
    if (win.state === 'normal') {
      win.restoreRect = cloneRect(win.rect);
    }
    return cloneWindow(win);
  }

  resizeWindow(id: string, width: number, height: number): WmWindow {
    const win = this.#requireWindow(id);
    if (!win.resizable || win.state === 'maximized') {
      return cloneWindow(win);
    }
    const clamped = clampRect(
      { x: win.rect.x, y: win.rect.y, width, height },
      win.minWidth,
      win.minHeight,
      this.#workArea,
    );
    win.rect = clamped;
    if (win.state === 'normal') {
      win.restoreRect = cloneRect(win.rect);
    }
    return cloneWindow(win);
  }

  minimize(id: string): WmWindow {
    const win = this.#requireWindow(id);
    if (win.state === 'minimized') {
      return cloneWindow(win);
    }
    if (win.state === 'normal') {
      win.restoreRect = cloneRect(win.rect);
    }
    win.state = 'minimized';
    if (this.#focusedId === id) {
      this.#focusTopmostVisible();
    } else {
      this.#syncFocusedFlags();
    }
    if (this.#mode === 'tiling-2d') {
      this.solveTilingLayout();
    }
    return cloneWindow(win);
  }

  maximize(id: string): WmWindow {
    const win = this.#requireWindow(id);
    if (win.state === 'normal') {
      win.restoreRect = cloneRect(win.rect);
    }
    win.state = 'maximized';
    win.rect = cloneRect(this.#workArea);
    this.#moveToTop(id);
    this.#focusedId = id;
    this.#syncFocusedFlags();
    return cloneWindow(win);
  }

  restore(id: string): WmWindow {
    const win = this.#requireWindow(id);
    win.state = 'normal';
    win.rect = clampRect(win.restoreRect, win.minWidth, win.minHeight, this.#workArea);
    this.#moveToTop(id);
    this.#focusedId = id;
    this.#syncFocusedFlags();
    if (this.#mode === 'tiling-2d') {
      this.solveTilingLayout();
    }
    return cloneWindow(win);
  }

  close(id: string): boolean {
    if (!this.#windows.has(id)) {
      return false;
    }
    this.#windows.delete(id);
    const idx = this.#zOrder.indexOf(id);
    if (idx !== -1) {
      this.#zOrder.splice(idx, 1);
    }
    if (this.#focusedId === id) {
      this.#focusTopmostVisible();
    } else {
      this.#syncFocusedFlags();
    }
    if (this.#mode === 'tiling-2d') {
      this.solveTilingLayout();
    }
    return true;
  }

  cycleFocus(reverse = false): WmWindow | null {
    const visibleTopDown: string[] = [];
    for (let i = this.#zOrder.length - 1; i >= 0; i--) {
      const id = this.#zOrder[i];
      const win = this.#windows.get(id);
      if (win && win.state !== 'minimized') {
        visibleTopDown.push(id);
      }
    }
    if (visibleTopDown.length === 0) {
      this.#focusedId = null;
      this.#syncFocusedFlags();
      return null;
    }
    if (visibleTopDown.length === 1) {
      return this.focusWindow(visibleTopDown[0]);
    }
    const currentIdx = this.#focusedId ? visibleTopDown.indexOf(this.#focusedId) : -1;
    let nextIdx: number;
    if (currentIdx === -1) {
      nextIdx = 0;
    } else if (reverse) {
      nextIdx = (currentIdx - 1 + visibleTopDown.length) % visibleTopDown.length;
    } else {
      nextIdx = (currentIdx + 1) % visibleTopDown.length;
    }
    return this.focusWindow(visibleTopDown[nextIdx]);
  }

  setMode(mode: WindowMode): WmWindow[] {
    this.#mode = mode;
    if (mode === 'tiling-2d') {
      return this.solveTilingLayout();
    }
    return this.listWindows();
  }

  setWorkArea(rect: Rect): Rect {
    this.#workArea = normalizeWorkArea(rect);
    for (const win of this.#windows.values()) {
      if (win.state === 'maximized') {
        win.rect = cloneRect(this.#workArea);
      } else if (win.state === 'normal') {
        win.rect = clampRect(win.rect, win.minWidth, win.minHeight, this.#workArea);
        win.restoreRect = cloneRect(win.rect);
      } else {
        win.restoreRect = clampRect(win.restoreRect, win.minWidth, win.minHeight, this.#workArea);
      }
    }
    if (this.#mode === 'tiling-2d') {
      this.solveTilingLayout();
    }
    return cloneRect(this.#workArea);
  }

  solveTilingLayout(): WmWindow[] {
    const tiled: WmWindow[] = [];
    for (let i = this.#zOrder.length - 1; i >= 0; i--) {
      const win = this.#windows.get(this.#zOrder[i]);
      if (win && win.state === 'normal') {
        tiled.push(win);
      }
    }
    if (tiled.length === 0) {
      return [];
    }

    const gap = this.#gap;
    const innerX = this.#workArea.x + gap;
    const innerY = this.#workArea.y + gap;
    const innerW = Math.max(1, this.#workArea.width - gap * 2);
    const innerH = Math.max(1, this.#workArea.height - gap * 2);

    if (tiled.length === 1) {
      const w = tiled[0];
      w.rect = { x: innerX, y: innerY, width: innerW, height: innerH };
      return [cloneWindow(w)];
    }

    const master = tiled[0];
    const stack = tiled.slice(1);
    const availW = Math.max(2, innerW - gap);
    const masterW = Math.max(1, Math.min(availW - 1, Math.floor(availW * this.#masterRatio)));
    const stackW = Math.max(1, availW - masterW);

    master.rect = {
      x: innerX,
      y: innerY,
      width: masterW,
      height: innerH,
    };

    const stackX = innerX + masterW + gap;
    const totalStackGap = gap * (stack.length - 1);
    const availStackH = Math.max(stack.length, innerH - totalStackGap);
    const baseH = Math.floor(availStackH / stack.length);

    let cursorY = innerY;
    for (let i = 0; i < stack.length; i++) {
      const isLast = i === stack.length - 1;
      const h = isLast ? Math.max(1, innerY + innerH - cursorY) : Math.max(1, baseH);
      stack[i].rect = {
        x: stackX,
        y: cursorY,
        width: stackW,
        height: h,
      };
      cursorY += h + gap;
    }

    return tiled.map(cloneWindow);
  }

  hitTest(px: number, py: number): string | null {
    for (let i = this.#zOrder.length - 1; i >= 0; i--) {
      const id = this.#zOrder[i];
      const win = this.#windows.get(id);
      if (!win || win.state === 'minimized') {
        continue;
      }
      const r = win.rect;
      if (px >= r.x && px < r.x + r.width && py >= r.y && py < r.y + r.height) {
        return id;
      }
    }
    return null;
  }

  snapshot(): WmSnapshot {
    return {
      version: 1,
      workArea: cloneRect(this.#workArea),
      mode: this.#mode,
      gap: this.#gap,
      masterRatio: this.#masterRatio,
      nextId: this.#nextId,
      focusedId: this.#focusedId,
      zOrder: [...this.#zOrder],
      windows: this.listWindows(),
    };
  }

  static fromSnapshot(snap: WmSnapshot): WindowManager {
    if (!snap || snap.version !== 1) {
      throw new Error('Unsupported WindowManager snapshot version');
    }
    const wm = new WindowManager({
      workArea: snap.workArea,
      mode: snap.mode,
      gap: snap.gap,
      masterRatio: snap.masterRatio,
    });
    wm.#nextId = Math.max(1, Math.round(snap.nextId));
    wm.#windows.clear();
    wm.#zOrder = [];

    for (const raw of snap.windows) {
      const win = cloneWindow(raw);
      wm.#windows.set(win.id, win);
    }
    for (const id of snap.zOrder) {
      if (wm.#windows.has(id) && !wm.#zOrder.includes(id)) {
        wm.#zOrder.push(id);
      }
    }
    for (const id of wm.#windows.keys()) {
      if (!wm.#zOrder.includes(id)) {
        wm.#zOrder.push(id);
      }
    }
    wm.#focusedId =
      snap.focusedId && wm.#windows.has(snap.focusedId) ? snap.focusedId : null;
    wm.#syncFocusedFlags();
    return wm;
  }
}
