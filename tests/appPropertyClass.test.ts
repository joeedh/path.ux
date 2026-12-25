import { beforeAll, describe, expect, test } from "vitest";
import { iconmanager, UIBase } from "../scripts/core/ui_base";
import "../scripts/pathux";
import type { Container } from "../scripts/core/ui";
import { DataAPI } from "../scripts/path-controller/controller/controller";
import { DataPathSetOp } from "../scripts/path-controller/controller/controller_ops";
import type { CategoryClass } from "../scripts/path-controller/toolsys/props/category";
import { SAVED_TYPES } from "../scripts/path-controller/toolsys/props/type_ids";
import {
  Access,
  Bitfield,
  Enum,
  Numeric,
  type OptionsOf,
  Text,
  ToolPropertyBase,
} from "../scripts/path-controller/toolsys/toolprop";
import { buildToolSysAPI } from "../scripts/path-controller/toolsys/toolsys";
import { ToolStack } from "../scripts/path-controller/toolsys/toolstack";

/** What the classes below share, which an app writes for a class of its own. */
class AppProperty<
  V,
  TYPE extends string,
  C extends readonly CategoryClass[],
> extends ToolPropertyBase<V, TYPE, C> {
  constructor(value?: V, options?: OptionsOf<C>) {
    super(options);
    this.data = value as V;
  }

  copyTo(b: this): void {
    super.copyTo(b);
    b.data = this.data;
  }
}

const AMOUNT = [Access, Numeric] as const;
class AmountProperty extends AppProperty<number, "test.amount", typeof AMOUNT> {
  static readonly type = "test.amount";
  static categories = AMOUNT;
}

const NAME = [Access, Text] as const;
class NameProperty extends AppProperty<string, "test.name", typeof NAME> {
  static readonly type = "test.name";
  static categories = NAME;
}

const CHOICE = [Access, Enum] as const;
class ChoiceProperty extends AppProperty<number, "test.choice", typeof CHOICE> {
  static readonly type = "test.choice";
  static categories = CHOICE;
}

const MARKS = [Access, Enum, Bitfield] as const;
class MarksProperty extends AppProperty<number, "test.marks", typeof MARKS> {
  static readonly type = "test.marks";
  static categories = MARKS;
}

/** Doubles as the data-api root, since path resolution starts at the context. */
class Ctx {
  amount = 2;
  name = "a";
  choice = 1;
  marks = 1;
  items = [1, 2];
  state = {};
  api = new DataAPI();
  toolstack: ToolStack;
  screen = {} as never;

  constructor() {
    const st = this.api.mapStruct(Ctx, true);
    st.fromToolProp("amount", new AmountProperty(0, { range: [0, 10] }));
    st.fromToolProp("name", new NameProperty(""));
    st.fromToolProp("choice", new ChoiceProperty(0, { enum: { A: 0, B: 1 } }));
    st.fromToolProp("marks", new MarksProperty(0, { enum: { P: 1, Q: 2 } }));
    st.arrayList("items", "items", st, "Items", "Items");
    this.api.rootContextStruct = st as never;
    buildToolSysAPI(this.api, false);
    this.toolstack = new ToolStack(this as never);
  }

  toLocked() {
    return this;
  }
}

beforeAll(() => {
  const proto = HTMLCanvasElement.prototype as unknown as { getContext(kind: string): unknown };
  proto.getContext = () =>
    new Proxy(
      {},
      {
        get: (_t, key) => (key === "measureText" ? () => ({ width: 10 }) : () => undefined),
        set: () => true,
      }
    );
  const sheets = (iconmanager as unknown as { iconsheets: { image: unknown }[] }).iconsheets;
  for (const sheet of sheets) {
    sheet.image ||= { src: "" };
  }
});

describe("a property class of an app", () => {
  test("gets the widget that its categories call for", () => {
    const con = UIBase.createElement("colframe-x") as unknown as Container;
    document.body.appendChild(con);
    con.ctx = new Ctx() as never;
    const tagOf = (path: string) => con.prop(path).tagName.toLowerCase();

    expect(tagOf("amount")).toMatch(/^numslider/);
    expect(tagOf("name")).toBe("textbox-x");
    expect(tagOf("choice")).toBe("dropbox-x");
    expect(tagOf("choice[B]")).toMatch(/check/);
    expect(tagOf("marks[Q]")).toMatch(/check/);
    expect(() => con.prop("marks")).not.toThrow();
    expect(() => con.prop("items")).toThrow("Unsupported property");
    con.remove();
  });

  test("is read and written by path as a built-in with the same categories is", () => {
    const ctx = new Ctx();
    const api = ctx.api;
    const c = ctx as never;

    api.setValue(c, "amount", 50);
    api.setValue(c, "marks[Q]", true);
    expect([ctx.amount, ctx.marks]).toEqual([10, 3]);
    api.setValue(c, "marks[P]", false);
    api.setValue(c, "choice[A]", true);
    expect([ctx.marks, ctx.choice]).toEqual([2, 0]);
    expect(api.getValue(c, "choice[A]")).toBe(true);
    expect(api.getValue(c, "choice = B")).toBe(false);
  });

  test("makes a set op that knows a bit field when it sees one", () => {
    const ctx = new Ctx();
    const op = (path: string, value: unknown) =>
      DataPathSetOp.create(ctx as never, path, value, 0)!.inputs;

    const marks = op("marks[Q]", true);
    expect([marks.prop.getValue(), marks.destType.getValue()]).toEqual([3, SAVED_TYPES.FLAG]);
    expect([marks.useFlagBit.getValue(), marks.flagBit.getValue()]).toEqual([true, 2]);
    expect(op("choice[A]", true).prop.getValue()).toBe(0);
    // files have no number for the class, so the input keeps its default
    expect(op("amount", 3).destType.getValue()).toBe(SAVED_TYPES.INT);
  });
});
