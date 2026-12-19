import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { WindowManager, type WmSnapshot } from '../src/index.mts';
import { capabilityManifest, createWmCapability } from '../src/capability.mts';

describe('WindowManager', () => {
  it('creates windows with deterministic ids, z-order, and focus', () => {
    const wm = new WindowManager({ workArea: { x: 0, y: 0, width: 1000, height: 800 } });
    const w1 = wm.createWindow({ title: 'Terminal', x: 10, y: 20, width: 400, height: 300 });
    const w2 = wm.createWindow({ title: 'Editor', x: 100, y: 120, width: 500, height: 400 });

    assert.equal(w1.id, 'win-1');
    assert.equal(w2.id, 'win-2');
    assert.deepEqual(wm.getZOrder(), ['win-1', 'win-2']);
    assert.equal(wm.getFocusedId(), 'win-2');
    assert.equal(wm.getWindow('win-1')?.focused, false);
    assert.equal(wm.getWindow('win-2')?.focused, true);

    assert.throws(() => wm.createWindow({ id: 'win-1', title: 'Duplicate' }));
  });

  it('focusWindow promotes window to top of z-order', () => {
    const wm = new WindowManager();
    wm.createWindow({ id: 'a', title: 'A' });
    wm.createWindow({ id: 'b', title: 'B' });
    wm.createWindow({ id: 'c', title: 'C' });

    assert.deepEqual(wm.getZOrder(), ['a', 'b', 'c']);
    wm.focusWindow('a');
    assert.deepEqual(wm.getZOrder(), ['b', 'c', 'a']);
    assert.equal(wm.getFocusedId(), 'a');
  });

  it('clamps moveWindow to workArea', () => {
    const wm = new WindowManager({ workArea: { x: 10, y: 20, width: 800, height: 600 } });
    wm.createWindow({ id: 'w1', title: 'Box', x: 50, y: 50, width: 200, height: 150 });

    const topLeft = wm.moveWindow('w1', -100, -50);
    assert.equal(topLeft.rect.x, 10);
    assert.equal(topLeft.rect.y, 20);

    const bottomRight = wm.moveWindow('w1', 5000, 5000);
    assert.equal(bottomRight.rect.x, 10 + 800 - 200);
    assert.equal(bottomRight.rect.y, 20 + 600 - 150);
  });

  it('clamps resizeWindow to minWidth/minHeight and workArea', () => {
    const wm = new WindowManager({ workArea: { x: 0, y: 0, width: 800, height: 600 } });
    wm.createWindow({
      id: 'w1',
      title: 'Resizable',
      x: 50,
      y: 50,
      width: 300,
      height: 200,
      minWidth: 180,
      minHeight: 120,
    });

    const tooSmall = wm.resizeWindow('w1', 50, 40);
    assert.equal(tooSmall.rect.width, 180);
    assert.equal(tooSmall.rect.height, 120);

    const tooBig = wm.resizeWindow('w1', 1200, 900);
    assert.equal(tooBig.rect.width, 800);
    assert.equal(tooBig.rect.height, 600);
    assert.equal(tooBig.rect.x, 0);
    assert.equal(tooBig.rect.y, 0);

    wm.createWindow({ id: 'fixed', title: 'Fixed', width: 200, height: 150, resizable: false });
    const unchanged = wm.resizeWindow('fixed', 400, 400);
    assert.equal(unchanged.rect.width, 200);
    assert.equal(unchanged.rect.height, 150);
  });

  it('handles minimize, maximize, restore, and close transitions', () => {
    const wm = new WindowManager({ workArea: { x: 0, y: 24, width: 1024, height: 744 } });
    wm.createWindow({ id: 'a', title: 'A', x: 40, y: 60, width: 320, height: 240 });
    wm.createWindow({ id: 'b', title: 'B', x: 120, y: 120, width: 320, height: 240 });

    const maxA = wm.maximize('a');
    assert.equal(maxA.state, 'maximized');
    assert.deepEqual(maxA.rect, { x: 0, y: 24, width: 1024, height: 744 });
    assert.equal(wm.getFocusedId(), 'a');

    // Moving/resizing maximized window is a no-op
    const movedMax = wm.moveWindow('a', 100, 100);
    assert.deepEqual(movedMax.rect, { x: 0, y: 24, width: 1024, height: 744 });

    const restoredA = wm.restore('a');
    assert.equal(restoredA.state, 'normal');
    assert.deepEqual(restoredA.rect, { x: 40, y: 60, width: 320, height: 240 });

    const minA = wm.minimize('a');
    assert.equal(minA.state, 'minimized');
    assert.equal(wm.getFocusedId(), 'b');

    // Focusing minimized window restores it
    const refocusedA = wm.focusWindow('a');
    assert.equal(refocusedA.state, 'normal');
    assert.equal(wm.getFocusedId(), 'a');

    assert.equal(wm.close('missing'), false);
    assert.equal(wm.close('a'), true);
    assert.equal(wm.getWindow('a'), null);
    assert.equal(wm.getFocusedId(), 'b');
  });

  it('cycles focus forward and backward skipping minimized windows', () => {
    const wm = new WindowManager();
    wm.createWindow({ id: 'a', title: 'A' });
    wm.createWindow({ id: 'b', title: 'B' });
    wm.createWindow({ id: 'c', title: 'C' });
    wm.minimize('b');

    assert.equal(wm.getFocusedId(), 'c');
    assert.equal(wm.cycleFocus()?.id, 'a');
    assert.equal(wm.cycleFocus(true)?.id, 'c');

    wm.minimize('a');
    wm.minimize('c');
    assert.equal(wm.cycleFocus(), null);
    assert.equal(wm.getFocusedId(), null);
  });

  it('solves deterministic master-stack 2D tiling within workArea', () => {
    const workArea = { x: 0, y: 0, width: 1000, height: 600 };
    const wm = new WindowManager({ workArea, gap: 10, masterRatio: 0.6 });
    wm.createWindow({ id: 'm', title: 'Master' });
    wm.createWindow({ id: 's1', title: 'Stack 1' });
    wm.createWindow({ id: 's2', title: 'Stack 2' });
    wm.focusWindow('m');

    const tiled = wm.setMode('tiling-2d');
    assert.equal(tiled.length, 3);

    const m = wm.getWindow('m')!.rect;
    const s1 = wm.getWindow('s1')!.rect;
    const s2 = wm.getWindow('s2')!.rect;

    // Master occupies left side inside outer gaps
    assert.equal(m.x, 10);
    assert.equal(m.y, 10);
    assert.equal(m.height, 580);
    assert.ok(m.width > s1.width);

    // Stack windows fill right side vertically with gap (topmost first: s2 then s1)
    assert.equal(s2.x, m.x + m.width + 10);
    assert.equal(s1.x, s2.x);
    assert.equal(s2.y, 10);
    assert.equal(s1.y, s2.y + s2.height + 10);
    assert.equal(s1.y + s1.height, 590);
    assert.equal(s2.x + s2.width, 990);

    // Single visible window fills entire workArea minus gaps
    wm.minimize('s1');
    wm.minimize('s2');
    assert.deepEqual(wm.getWindow('m')!.rect, { x: 10, y: 10, width: 980, height: 580 });
  });

  it('updates windows when setWorkArea changes', () => {
    const wm = new WindowManager({ workArea: { x: 0, y: 0, width: 1000, height: 800 } });
    wm.createWindow({ id: 'max', title: 'Max', state: 'maximized' });
    wm.createWindow({ id: 'flt', title: 'Float', x: 700, y: 600, width: 200, height: 150 });

    wm.setWorkArea({ x: 0, y: 0, width: 640, height: 480 });
    assert.deepEqual(wm.getWindow('max')!.rect, { x: 0, y: 0, width: 640, height: 480 });
    assert.equal(wm.getWindow('flt')!.rect.x, 440);
    assert.equal(wm.getWindow('flt')!.rect.y, 330);
  });

  it('hitTest returns topmost non-minimized window id', () => {
    const wm = new WindowManager();
    wm.createWindow({ id: 'bg', title: 'Background', x: 0, y: 0, width: 400, height: 400 });
    wm.createWindow({ id: 'fg', title: 'Foreground', x: 100, y: 100, width: 200, height: 200 });

    assert.equal(wm.hitTest(50, 50), 'bg');
    assert.equal(wm.hitTest(150, 150), 'fg');
    assert.equal(wm.hitTest(500, 500), null);

    wm.minimize('fg');
    assert.equal(wm.hitTest(150, 150), 'bg');
  });

  it('round-trips full state through JSON snapshot()', () => {
    const wm = new WindowManager({
      workArea: { x: 0, y: 24, width: 1280, height: 696 },
      mode: 'floating',
      gap: 6,
      masterRatio: 0.5,
    });
    wm.createWindow({ id: 'w1', title: 'One', x: 20, y: 40, width: 300, height: 200, appId: 'term' });
    wm.createWindow({ id: 'w2', title: 'Two', x: 100, y: 120, width: 400, height: 300 });
    wm.maximize('w2');

    const rawJson = JSON.stringify(wm.snapshot());
    const parsed = JSON.parse(rawJson) as WmSnapshot;
    const restored = WindowManager.fromSnapshot(parsed);

    assert.deepEqual(restored.snapshot(), wm.snapshot());
    assert.equal(restored.getWindow('w1')?.appId, 'term');
    assert.equal(restored.getWindow('w2')?.state, 'maximized');
  });

  it('exposes capability manifest and entrypoint functions', () => {
    assert.equal(capabilityManifest.id, 'io.github.awesome-os.cap-wm');
    const cap = createWmCapability();
    const wm = cap['wm.create']({ workArea: { x: 0, y: 0, width: 800, height: 600 } });
    wm.createWindow({ id: 'a', title: 'A' });
    wm.createWindow({ id: 'b', title: 'B' });

    const tiled = cap['wm.solveTiling'](wm);
    assert.equal(tiled.length, 2);
    const snap = cap['wm.snapshot'](wm);
    assert.equal(snap.windows.length, 2);
  });
});
