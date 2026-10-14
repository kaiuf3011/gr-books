// Conditional formatting and data validation on the real engine.
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import init, { Model } from "../src/engine-wasm/wasm.js";
import { makeRuleOps } from "../src/ruleops";
import { COLOR_SCALES, ICON_SETS, colorScale, dataBar, highlightFormat, iconSet, rects } from "../src/rules";

beforeAll(async () => {
  await init({ module_or_path: readFileSync("src/engine-wasm/wasm_bg.wasm") });
});

function book() {
  const m = new Model("b", "en", "UTC", "en");
  [1, 5, 9, 12, 20].forEach((n, i) => m.setUserInput(0, i + 1, 1, String(n)));
  return { m, ops: makeRuleOps(() => m) };
}
type Win = { indices: number[]; looks: { fill: string; color: string; b: boolean }[]; deco: { i: number; fill?: string; bar?: { value: number }; icon?: { icon: string } }[] };
const win = (m: Model) => m.getStyleWindow(0, 1, 1, 5, 1) as unknown as Win;

describe("conditional formatting", () => {
  it("highlights cells greater than a value, and the rule is listed and removable", () => {
    const { m, ops } = book();
    ops.cfAdd(0, "A1:A5", { type: "CellIs", operator: "GreaterThan", formula: "8", formula2: null, format: highlightFormat("red-light"), stop_if_true: false });
    const w = win(m);
    const fills = w.indices.map((i) => w.looks[i].fill);
    expect(fills.map((f) => f.toLowerCase())).toEqual(["", "", "#ffc7ce", "#ffc7ce", "#ffc7ce"].map((f) => (f === "" ? fills[0] : f)));
    expect(fills[0]).not.toBe("#ffc7ce");
    expect(ops.cfList(0)).toHaveLength(1);
    expect(ops.cfList(0)[0].cf_rule.type).toBe("CellIs");
    ops.cfDelete(0, ops.cfList(0)[0].index);
    expect(ops.cfList(0)).toHaveLength(0);
  });
  it("draws colour scales, data bars and icon sets", () => {
    const { m, ops } = book();
    ops.cfAdd(0, "A1:A5", colorScale(COLOR_SCALES[0][2]));
    expect(win(m).deco.map((d) => d.fill?.toLowerCase())).toEqual(["#63be7b", expect.any(String), expect.any(String), expect.any(String), "#f8696b"]);
    ops.cfClear(0);
    expect(ops.cfList(0)).toHaveLength(0);
    ops.cfAdd(0, "A1:A5", dataBar("#638ec6"));
    const bars = win(m).deco.map((d) => d.bar?.value ?? -1);
    expect(bars[4]).toBeGreaterThan(bars[0]);
    ops.cfClear(0);
    ops.cfAdd(0, "A1:A5", iconSet(ICON_SETS[0][2]));
    expect(win(m).deco.map((d) => d.icon?.icon)).toEqual(["ArrowDown", "ArrowDown", "ArrowRight", "ArrowRight", "ArrowUp"]);
  });
  it("keeps the rules in an xlsx file", () => {
    const { m, ops } = book();
    ops.cfAdd(0, "A1:A5", { type: "Top10", rank: 2, percent: false, format: highlightFormat("green"), stop_if_true: false });
    const back = Model.fromXlsx(m.toXlsx(), "b", "en", "UTC", "en");
    expect(makeRuleOps(() => back).cfList(0)[0].cf_rule.type).toBe("Top10");
  });
});

describe("data validation", () => {
  const rule = (over: object) => ({ range: "A1:A5", kind: "whole", operator: "between", formula1: "1", formula2: "10", allowBlank: true, showDropdown: true, showInputMessage: false, promptTitle: "", prompt: "", showErrorMessage: true, alert: "stop", errorTitle: "", error: "", ...over }) as never;
  it("refuses entries that break a whole-number rule, and accepts the others", () => {
    const { ops } = book();
    ops.setValidation(0, "A1:A5", rule({}));
    expect(ops.validate(0, 0, 0, "5").valid).toBe(true);
    const bad = ops.validate(0, 0, 0, "50");
    expect(bad.valid).toBe(false);
    expect(bad.alert).toBe("stop");
    expect(ops.validate(0, 0, 0, "abc").valid).toBe(false);
    expect(ops.validate(0, 9, 0, "50").valid).toBe(true);
    expect(ops.validations(0)).toHaveLength(1);
  });
  it("offers the items of a list, and takes the rule off again", () => {
    const { ops } = book();
    ops.setValidation(0, "B1:B3", rule({ range: "B1:B3", kind: "list", formula1: "\"Yes,No,Maybe\"", formula2: "" }));
    expect(ops.validationList(0, 0, 1)).toEqual(["Yes", "No", "Maybe"]);
    expect(ops.validate(0, 0, 1, "Perhaps").valid).toBe(false);
    ops.setValidation(0, "B1:B3", null);
    expect(ops.validations(0)).toHaveLength(0);
  });
  it("reads ranges", () => {
    expect(rects("A1:B5 D7")).toEqual([{ r0: 0, c0: 0, r1: 4, c1: 1 }, { r0: 6, c0: 3, r1: 6, c1: 3 }]);
  });
});
