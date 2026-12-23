# cxx: the slicing pipeline

Rules and traps for the C++ side. What each file is:
[docs/architecture.md](../docs/architecture.md).

- `slice_core` is shared by the cxx bridge and the wasm bridge. Keep it
  engine-agnostic: no Rust or Emscripten includes. Anything specific goes in
  the bridge (`slicer_bridge.cpp`, `wasm/bridge/`).
- `NDEBUG` must be defined (`build.rs` does it): Eigen 5.x has a debug
  assertion that fails, `issues/eigen-2d-3d-matrix-mismatch.md`.
- The `Print` lives in zeroed memory (`ZeroedPrint`). libslic3r reads an
  uninitialised stand-in prime tower when a multi-filament config prints one
  filament: `issues/libslic3r-fake-wipe-tower.md`.
- Load 3MFs with `LoadStrategy::LoadModel`. Without it every 3MF fails with
  "the file is empty".
- `arrange_models`: items must start on bed 0. libnest2d's first-fit skips bin
  -1, which is also its "unfit" mark. libnest2d isn't in the wasm engine, so
  arranging is native only (`FARMSLICER_ARRANGE`).
- libslic3r calls back without user data, so callbacks look jobs up by id
  (`src/progress.rs`).
- No GL anywhere: thumbnails come from the software rasteriser in
  `thumbnail.cpp`.
- libslic3r's GCodeProcessor logs `Invalid T command (T1000)` for Bambu start
  G-code on every slice. Harmless.
