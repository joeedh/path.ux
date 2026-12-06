import { describe, test } from "vitest";
import { RuleTester } from "eslint";

// @ts-expect-error - pure JS build helper, no type decls
import noRawInputListeners from "../buildtools/eslint-rules/no-raw-input-listeners.mjs";

RuleTester.describe = describe;
RuleTester.it = test;

const ruleTester = new RuleTester({
  languageOptions: { ecmaVersion: 2022, sourceType: "module" },
});

ruleTester.run("pathux/no-raw-input-listeners", noRawInputListeners, {
  valid: [
    // events that are not input
    'el.addEventListener("load", cb);',
    'window.addEventListener("resize", cb);',
    'el.addEventListener("focus", cb);',
    "el.onload = cb;",
    // a name only known at runtime is left alone
    "el.addEventListener(name, cb);",
    "el.addEventListener(`${kind}down`, cb);",
    // a widget's own handler methods are not assignments
    "class A { on_pointerdown(e) {} onkeydown(e) {} }",
    // a reason on the line above, or on the same line
    '// raw-listener: the canvas owns its drag\nel.addEventListener("pointerdown", cb);',
    "el.onclick = cb; // raw-listener: a row is not a widget",
    '/* raw-listener: Space held turns a press into a pan */\nwindow.addEventListener("keyup", cb);',
    // a reason above a call that spans lines
    '// raw-listener: test\nel.addEventListener(\n  "wheel",\n  cb\n);',
    // names that only look like input events
    'bus.addEventListener("keyframe-added", cb);',
    'el.addEventListener("pointerlock", cb);',
    "model.onkeyChanged = cb;",
    "class A { onkeyChanged = () => {}; }",
    "Object.assign(el, { onkeyChanged: cb });",
    // a variable that is not a const, or a loop over names not known
    'let ev = "click";\nev = name;\nel.addEventListener(ev, cb);',
    "for (const ev of names) el.addEventListener(ev, cb);",
  ],
  invalid: [
    {
      code  : 'el.addEventListener("pointerdown", cb);',
      errors: [{ messageId: "rawListener", data: { event: "pointerdown" } }],
    },
    {
      code  : 'window.addEventListener("keyup", cb);',
      errors: [{ messageId: "rawListener", data: { event: "keyup" } }],
    },
    {
      code  : 'addEventListener("keydown", cb);',
      errors: [{ messageId: "rawListener", data: { event: "keydown" } }],
    },
    {
      code  : "el.addEventListener(`touchstart`, cb, { passive: true });",
      errors: [{ messageId: "rawListener", data: { event: "touchstart" } }],
    },
    ...["mousemove", "wheel", "click", "dblclick", "auxclick", "contextmenu"].map((event) => ({
      code  : `el.addEventListener("${event}", cb);`,
      errors: [{ messageId: "rawListener", data: { event } }],
    })),
    {
      code  : "row.onclick = () => select(id);",
      errors: [{ messageId: "rawListener", data: { event: "click" } }],
    },
    {
      code  : "name.ondblclick = rename;",
      errors: [{ messageId: "rawListener", data: { event: "dblclick" } }],
    },
    {
      code  : 'el["onpointerup"] = cb;',
      errors: [{ messageId: "rawListener", data: { event: "pointerup" } }],
    },
    {
      code  : 'const ev = "pointerdown";\nel.addEventListener(ev, cb);',
      errors: [{ messageId: "rawListener", data: { event: "pointerdown" } }],
    },
    {
      code  : 'const DOWN = "pointerdown";\nconst ev = DOWN;\nel.addEventListener(ev, cb);',
      errors: [{ messageId: "rawListener", data: { event: "pointerdown" } }],
    },
    {
      code  : 'for (const ev of ["pointerdown", "pointerup"]) el.addEventListener(ev, cb);',
      errors: [{ messageId: "rawListener", data: { event: "pointerdown, pointerup" } }],
    },
    {
      code: 'const EVENTS = ["load", "keydown"];\nfor (const ev of EVENTS) el.addEventListener(ev, cb);',
      errors: [{ messageId: "rawListener", data: { event: "keydown" } }],
    },
    {
      code  : 'el?.addEventListener("click", cb);',
      errors: [{ messageId: "rawListener", data: { event: "click" } }],
    },
    {
      code  : "class A extends HTMLElement { onclick = () => {}; }",
      errors: [{ messageId: "rawListener", data: { event: "click" } }],
    },
    {
      code  : "Object.assign(el, { onclick: cb, title: 'x' });",
      errors: [{ messageId: "rawListener", data: { event: "click" } }],
    },
    {
      code  : "Object.assign(el, { onpointerdown });",
      errors: [{ messageId: "rawListener", data: { event: "pointerdown" } }],
    },
    ...["dragstart", "drag", "dragover", "drop", "input", "beforeinput"].map((event) => ({
      code  : `el.addEventListener("${event}", cb);`,
      errors: [{ messageId: "rawListener", data: { event } }],
    })),
    {
      code  : "el.ondrop = cb;",
      errors: [{ messageId: "rawListener", data: { event: "drop" } }],
    },
    // a comment trailing code allows its own line only, not the next
    {
      code: 'a.addEventListener("click", f); // raw-listener: rows\nb.addEventListener("pointerdown", g);',
      errors: [{ messageId: "rawListener", data: { event: "pointerdown" }, line: 2 }],
    },
    // the comment must give a reason
    {
      code  : '// raw-listener:\nel.addEventListener("click", cb);',
      errors: [{ messageId: "noReason" }],
    },
    // a comment two lines up does not reach
    {
      code  : '// raw-listener: too far\n\nel.addEventListener("click", cb);',
      errors: [{ messageId: "rawListener" }],
    },
    // another comment is not an allow comment
    {
      code  : '// the canvas owns its drag\nel.addEventListener("pointerdown", cb);',
      errors: [{ messageId: "rawListener" }],
    },
  ],
});
