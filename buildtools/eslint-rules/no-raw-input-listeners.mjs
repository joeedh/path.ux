/**
 * ESLint rule: flag raw input listeners in application code, so that every place an app takes
 * pointer, mouse, touch, key, wheel or click input outside path.ux is written down.
 *
 * path.ux routes input through surfaces it can describe: a keymap, a bound widget, a tool button,
 * a menu, and a modal tool that owns a drag. A listener added with `addEventListener`, or an
 * `on*` handler assigned to an element, takes input past all of them, and nothing that reads
 * the app's routes can see it.
 *
 * Reported:
 *  - `target.addEventListener(<event>, …)`, where the event name is a literal, a `const` holding
 *    one, or the variable of a `for … of` loop over a literal array of names;
 *  - `target.on<event> = …`, an assigned handler property;
 *  - a class field named `on<event>`;
 *  - an `on<event>` key in an object literal passed to `Object.assign`.
 *
 * An event counts when it is one of the DOM's pointer, mouse, wheel, click, touch, key, drag and
 * drop, or input events, by exact name, and a handler property when it is `on` and one of
 * those names exactly; so `"keyframe-added"` and `model.onkeyChanged` are left alone. A name
 * computed at runtime is left alone rather than guessed at.
 *
 * A listener that is meant is allowed by a comment on its line, or by a comment alone on the
 * line above, which must give a reason: `// raw-listener: the canvas owns its own drag`. A
 * comment that trails code allows only its own line. A bare `// raw-listener:` is reported,
 * since the point of the comment is the reason.
 *
 * This rule is for consumers of path.ux. path.ux's own widgets are where raw listeners belong,
 * so the repo's config enables it only for the paint app, as a warning.
 */

const ALLOW = "raw-listener:";
const EVENTS = new Set([
  "pointerdown",
  "pointerup",
  "pointermove",
  "pointerover",
  "pointerout",
  "pointerenter",
  "pointerleave",
  "pointercancel",
  "pointerrawupdate",
  "gotpointercapture",
  "lostpointercapture",
  "mousedown",
  "mouseup",
  "mousemove",
  "mouseover",
  "mouseout",
  "mouseenter",
  "mouseleave",
  "mousewheel",
  "wheel",
  "click",
  "dblclick",
  "auxclick",
  "contextmenu",
  "touchstart",
  "touchend",
  "touchmove",
  "touchcancel",
  "keydown",
  "keyup",
  "keypress",
  "drag",
  "dragstart",
  "dragend",
  "dragenter",
  "dragleave",
  "dragover",
  "drop",
  "input",
  "beforeinput",
]);

/** The event a handler property names, or undefined when the name is not exactly one. */
function handlerEvent(name) {
  if (typeof name !== "string" || !name.startsWith("on")) return undefined;
  const event = name.slice(2);
  return EVENTS.has(event) ? event : undefined;
}

/** The string a literal holds, or undefined. */
function literalName(node) {
  if (node?.type === "Literal") {
    return typeof node.value === "string" ? node.value : undefined;
  }
  if (node?.type === "TemplateLiteral" && node.expressions.length === 0) {
    return node.quasis[0].value.cooked ?? undefined;
  }
  return undefined;
}

/** The name of a non-computed member or key, or of a computed one keyed by a literal. */
function keyName(key, computed) {
  if (!computed && key.type === "Identifier") return key.name;
  return literalName(key);
}

/** The variable `node` (an identifier) refers to, found through the scopes it is read in. */
function variableOf(node, scope) {
  for (let s = scope; s; s = s.upper) {
    const found = s.set.get(node.name);
    if (found) return found;
  }
  return undefined;
}

/** The literal names an array expression lists, or a `const` bound to one does. */
function arrayNames(node, scope, depth = 0) {
  if (node?.type === "ArrayExpression") {
    return node.elements.map(literalName).filter((name) => name !== undefined);
  }
  if (node?.type === "Identifier" && depth < 4) {
    const def = variableOf(node, scope)?.defs[0];
    if (def?.type === "Variable" && def.parent.kind === "const" && def.node.init) {
      return arrayNames(def.node.init, scope, depth + 1);
    }
  }
  return [];
}

/**
 * The event names an argument can hold: a literal, a `const` holding one, or the variable of a
 * `for … of` over a literal array. Empty when it is computed.
 */
function eventNames(node, scope, depth = 0) {
  const literal = literalName(node);
  if (literal !== undefined) return [literal];
  if (node?.type !== "Identifier" || depth >= 4) return [];

  const def = variableOf(node, scope)?.defs[0];
  if (def?.type !== "Variable") return [];
  const declaration = def.parent;
  if (declaration.kind === "const" && def.node.init) {
    return eventNames(def.node.init, scope, depth + 1);
  }
  const loop = declaration.parent;
  if (loop?.type === "ForOfStatement" && loop.left === declaration) {
    return arrayNames(loop.right, scope);
  }
  return [];
}

export default {
  meta: {
    type    : "suggestion",
    docs: {
      description:
        "report raw pointer, mouse, touch, key, wheel and click listeners in application code",
    },
    schema  : [],
    messages: {
      rawListener:
        "a raw '{{event}}' listener takes input past every route path.ux can describe; " +
        "use a keymap, a widget or a modal tool, or allow it with `// " +
        ALLOW +
        " <reason>`",
      noReason   : "the `" + ALLOW + "` comment must say why this raw listener is needed",
    },
  },
  create(context) {
    const source = context.sourceCode ?? context.getSourceCode();
    // the allow comment's reason by each line it covers: its own, and the next when it stands alone
    const allowed = new Map();
    for (const comment of source.getAllComments()) {
      const text = comment.value.trim();
      if (!text.startsWith(ALLOW)) continue;
      const reason = text.slice(ALLOW.length).trim();
      const line = comment.loc.end.line;
      allowed.set(line, reason);
      const before = source.getTokenBefore(comment, { includeComments: true });
      if (!before || before.loc.end.line < comment.loc.start.line) {
        allowed.set(line + 1, reason);
      }
    }

    function check(node, event) {
      const reason = allowed.get(node.loc.start.line);
      if (reason === undefined) {
        context.report({ node, messageId: "rawListener", data: { event } });
      } else if (reason === "") {
        context.report({ node, messageId: "noReason" });
      }
    }

    const scopeOf = (node) => (source.getScope ? source.getScope(node) : context.getScope());

    return {
      CallExpression(node) {
        const callee = node.callee;
        const name =
          callee.type === "Identifier"
            ? callee.name
            : callee.type === "MemberExpression"
              ? keyName(callee.property, callee.computed)
              : undefined;

        if (name === "addEventListener") {
          const events = eventNames(node.arguments[0], scopeOf(node)).filter((e) => EVENTS.has(e));
          if (events.length > 0) {
            check(node, events.join(", "));
          }
          return;
        }

        const isAssign =
          name === "assign" &&
          callee.type === "MemberExpression" &&
          callee.object.type === "Identifier" &&
          callee.object.name === "Object";
        if (!isAssign) return;
        for (const arg of node.arguments.slice(1)) {
          if (arg.type !== "ObjectExpression") continue;
          for (const prop of arg.properties) {
            const event =
              prop.type === "Property" && handlerEvent(keyName(prop.key, prop.computed));
            if (event) {
              check(prop, event);
            }
          }
        }
      },
      AssignmentExpression(node) {
        if (node.left.type !== "MemberExpression") return;
        const event = handlerEvent(keyName(node.left.property, node.left.computed));
        if (event) {
          check(node, event);
        }
      },
      PropertyDefinition(node) {
        const event = handlerEvent(keyName(node.key, node.computed));
        if (event) {
          check(node, event);
        }
      },
    };
  },
};
