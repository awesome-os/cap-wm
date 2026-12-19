# awesome-os/cap-wm

Deterministic Window Manager protocol and state machine capability (`io.github.awesome-os.cap-wm`) for **Awesome-OS**.

- **Zero external dependencies** — native Node.js `.mts` (`erasableSyntaxOnly`)
- **Deterministic state machine** — z-order management, focus cycling, move/resize clamping, minimize/maximize/restore, hit-testing, and master-stack 2D tiling layout solver
- **JSON serialization** — full round-trip `snapshot()` / `WindowManager.fromSnapshot()`
- **SemVer-Triplet Algebra** — deterministic `prebuilt/manifest` built via `awesome-os/buildchain`
- **License** — Apache-2.0

## Capability Provides

- `wm.create` — creates a `WindowManager` instance with optional work area, mode, gap, and master ratio
- `wm.snapshot` — returns a deterministic, JSON-serializable `WmSnapshot`
- `wm.solveTiling` — solves the deterministic master-stack tiling layout within the current work area

## Commands

```bash
npm run build:prebuilt
npm test
```
