<!-- toc -->

- [Context design](#context-design)
  - [Required fields](#required-fields)
  - [Context Overlay](#context-overlay)
  - [Locked contexts](#locked-contexts)
  - [Tool Contexts](#tool-contexts)

<!-- regenerate with pnpm markdown-toc -->

<!-- tocstop -->

# Context design

Context is a simplified API to access the application model. Contexts are passed around
to ToolOps and used by path.ux.

## Required fields

Call contexts are required to have the following fields:

- screen -- the active FrameManager.Screen (or a subclass of it)
- api -- the data path controller, (controller.ModelInterface)
- toolstack -- The tool operator stack (simple_toolsys.ToolStack)

## Context Overlay

A [context overlay](@ContextOverlay) is a class that overrides context fields. It has a validate()
method that is polled regularly; if it returns false the overlay is removed.

Contexts can be "frozen" with .lock. When frozen they should _have no direct object
references at all_, other then .state, .datalib and .api.

Properties can control this with "_save" and "_load" methods inside
of the overlay classes, as well as overriding saveProperty and loadProperty
inside of Context subclasses.

Example of a context overlay:

    class ContextOverlay {
      validate() {
        //check if this overlay is still valid or needs to be removed
      }

      static contextDefine() {return {
        flag    :   0 //see ContextFlags

        //an example of inheritance.  inheritance is automatic for fields
        //that are missing from contextDefine().
        flag    :   Context.inherit([a bitmask to or with parent])
      }}

      get selectedObjects() {
        /*
          if you want to get a property from below the stack in the ctx
          use this.ctx or return Context.super
        */
        if (some_reason) {
            //tell ctx to
            return Context.super();
        } else {
            //this will also work
            return this.ctx.selectedObjects;
        }

        return this.ctx.scene.objects.selected.editable;
      }

      selectedObjects_save() {
        let ret = [];
        for (let ob of this.selectedObjects) {
            ret.push(ob.id);
        }

        return ret;
      }

      selectedObjects_load(ctx, data) {
        let ret = [];

        for (let id of data) {
            ret.push([lookup object from data using (possible new) context ctx])
        }

        return ret;
      }
    }

## Locked contexts

Locked contexts are contexts whose properties are "saved", but not as direct references.
Instead, each property is (ideally) saved as some sort of ID or datapath to look up
the true value on property access.

We suggest you subclass Context and implement saveProperty and loadProperty methods.

    class Overlay extends ContextOverlay {
      get something() {
        return something;
      }

      something_save() {
        return this.state.something.id;
      }

      something_load(ctx, id) {
        return [lookup id somewhere to get something];
      }
    }

A context that does not extend `Context` locks itself with `toLocked = toLockedImpl`:

- `saveProperty(ctx, key, value)` returns what to store for a property, and `loadProperty(ctx, key, data)`
  turns that back into a value on each read. `ctx` is the unlocked context in both.
- They apply to every property without a `_save` or `_load` method of its own, including ones whose value
  is `null` or `undefined`. Methods are left alone.
- Without `saveProperty`, the locked context keeps the value each property had. A redo then changes the old
  object if an undo has replaced it.
- A saved property cannot be assigned in the locked context.

## Tool Contexts

We encourage you to put Context properties related to the view inside
a separate ContextOverlay. That way you can keep ToolOps from accessing
the view by feeding them a special context that lacks that overlay
(but note that the `ToolHandler` of a gesture should always get a full context).

```
class ToolOverlay extends ContextOverlay {
    static contextDefine() {return {
        name : "tool"
    }}

    get mesh() {
        return this.state.mesh;
    }

    get material() {
        return this.state.material;
    }
}
Context.register(ToolOverlay);

class ViewOverlay extends ContextOverlay {
    static contextDefine() {return {
        name : "view",
        flag : ContextFlags.IS_VIEW
    }}

    get screen() {
        return this.state.screen;
    }

    get textEditor() {
        return
    }
}
Context.register(ToolOverlay);
```
