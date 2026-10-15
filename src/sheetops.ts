// Worker operations for the sheets themselves: tab colours, hiding, gridlines, and named ranges.
import type { Model } from "./engine-wasm/wasm.js";

export interface NameInfo {
  name: string;
  /** The sheet the name belongs to, or null when it works in the whole book. */
  scope: number | null;
  formula: string;
}

export function makeSheetOps(m: () => Model) {
  return {
    names: (): NameInfo[] => (m().getDefinedNameList() as { name: string; scope?: number | null; formula: string }[]).map((n) => ({ name: n.name, scope: n.scope ?? null, formula: n.formula })),
    addName: (name: string, scope: number | null, formula: string) => {
      const x = m();
      x.isValidDefinedName(name, scope, formula);
      x.newDefinedName(name, scope, formula);
    },
    deleteName: (name: string, scope: number | null) => m().deleteDefinedName(name, scope),
    tabColor: (sheet: number, color: string) => m().setSheetColor(sheet, color as never),
    hideSheet: (sheet: number) => m().hideSheet(sheet),
    unhideSheet: (sheet: number) => m().unhideSheet(sheet),
    gridlines: (sheet: number) => m().getShowGridLines(sheet),
    setGridlines: (sheet: number, on: boolean) => m().setShowGridLines(sheet, on),
  };
}
