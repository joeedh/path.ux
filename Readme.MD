# path.ux

An HTML5 UI library with Blender-RNA-style data binding.

- [Documentation](https://joeedh.github.io/path.ux/docs/index.html)
- [Documentation source](documentation/index.md)

# Setup

path.ux uses **pnpm** and carries submodules.

```bash
git submodule update --init --recursive
pnpm install
pnpm run build
```

# Running paint

The paint app under `paint/` is the reference consumer. Launch it in NW.js or
Electron, each with the Chrome DevTools Protocol on port 9222:

```bash
pnpm nwjs
pnpm electron
```

Or serve it over http and open <http://localhost:5002>. The server's root page opens paint,
whose bundle is not tracked, so run `pnpm run build` first:

```bash
pnpm run build
node serv.js
```

# Running the showcase

The showcase app under `showcase/` has one section for each major feature: the node editor, widget
dependencies, the asset gallery, rich text, forms, the theme editor, dock panels, xmlpage and JSX pages,
and a tool log. After `pnpm run build`, serve it with `node serv.js` and open
<http://localhost:5002/showcase/index.html>. Its plan is
[documentation/plans/2026-12-27-showcase-app.md](documentation/plans/2026-12-27-showcase-app.md).

# Checks

```bash
pnpm run typecheck   # the library, paint/, the showcase and the rest
pnpm run test        # vitest
pnpm run lint        # eslint + the comment prose linter
pnpm run format      # prettier
```
