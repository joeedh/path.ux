```json
{
  "name"    : "2027-01-01-refactor-sweep",
  "plan"    : "documentation/plans/2027-01-01-refactor-sweep.md",
  "status"  : "open",
  "surfaces": ["modules", "behaviour", "dom"],
  "searches": [
    "\\bpickElements?\\(",
    "\\bpushModal\\(",
    "\\bcloseOnMouseUp\\b",
    "\\bContextLike\\b",
    "path-controller/util/(genVectormath|matrix4Code|matrix4|matrix|jobs|expr|kdtree|image|cssutils)\\b",
    "\\bcontextProxy\\b",
    "core/(ui_save|safeobservable)\\b",
    "electron/icogen\\b",
    "scripts/util/graphpack\\b",
    "simple/setup\\b",
    "widgets/ui_colorpicker(\\.ts)?[\"']"
  ],
  "shims"   : []
}
```

# Refactor sweep

Files nothing in path.ux imported are gone, and some arguments that had no effect are too.

## Barrel delta

```text
No change.
```

## Module delta

Written when the record closes.

## What changed

Written when the record closes.

## Mechanical rewrites

Written when the record closes.

## Semantic changes

Written when the record closes.

## Save files

Written when the record closes.

## Compatibility

Written when the record closes.

## Validation

Written when the record closes.
