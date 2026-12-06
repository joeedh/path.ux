// A seeded session driver that also moves between the instances of an instanced editor
import { type App } from "../../../scripts/uxmodel/mockhost/host";

// a small seeded generator, so a failure repeats
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** Drives an app with seeded clicks, keys, pointer events and moves between editors. */
export function session(app: App<unknown>, seed: number, steps: number) {
  const r = rng(seed);
  const choose = <T>(list: readonly T[]) => list[Math.floor(r() * list.length)]!;
  const chords = [
    ...new Set([...app.model.keymaps.values()].flatMap((k) => k.bindings.map((b) => b.chord))),
    "Escape",
    "Enter",
    "A",
  ];
  const surfaces = [...app.surfaces.keys()];
  const others = app.editors.filter((editor) => editor.scope.instanced !== true);
  for (let i = 0; i < steps; i++) {
    const roll = r();
    if (roll < 0.1) {
      // another instance, or an editor that is not instanced
      if (r() < 0.7) {
        app.useInstance(choose([...app.instances.keys()]));
      } else if (others.length > 0) {
        app.active = choose(others);
      }
    } else if (roll < 0.4) {
      const nodes = [...app.model.nodes.keys()].filter((id) => !id.includes("surface:"));
      const members = app.families.flatMap((f) => {
        const set = app.model.env(f.members);
        return set instanceof Set ? [...set].map((m) => `${f.prefix}${String(m)}`) : [];
      });
      app.click(choose([...nodes, ...members]));
    } else if (roll < 0.7) {
      app.pressKey(choose(chords));
    } else if (surfaces.length > 0) {
      const shapes = (app.ctx as { shapes?: Map<string, unknown> }).shapes;
      const shape = shapes && shapes.size > 0 && r() < 0.6 ? choose([...shapes.keys()]) : undefined;
      app.pointer(choose(surfaces), choose(["press", "move", "release", "hold", "cancel"]), {
        shape,
        button: choose(["left", "left", "right"]),
        shift : r() < 0.2,
        dx    : 3,
      });
    } else {
      app.pressKey(choose(chords));
    }
  }
}
