// Conditional formatting and data validation on the worker side.
import type { Model } from "./engine-wasm/wasm.js";
import type { CfRuleInput, CfView, Validation, ValidationResult } from "./rules";

export function makeRuleOps(m: () => Model) {
  return {
    cfList: (sheet: number): CfView[] => m().getConditionalFormattingList(sheet) as unknown as CfView[],
    cfAdd: (sheet: number, range: string, rule: CfRuleInput) => m().addConditionalFormatting(sheet, range, rule as never),
    cfUpdate: (sheet: number, index: number, range: string, rule: CfRuleInput) => m().updateConditionalFormatting(sheet, index, range, rule as never),
    cfDelete: (sheet: number, index: number) => m().deleteConditionalFormatting(sheet, index),
    cfMove: (sheet: number, index: number, up: boolean) => (up ? m().raiseConditionalFormattingPriority(sheet, index) : m().lowerConditionalFormattingPriority(sheet, index)),
    /** Takes every rule off the sheet (each deletion is one undo step, so this is one batch of them). */
    cfClear: (sheet: number) => {
      const x = m();
      const list = x.getConditionalFormattingList(sheet) as unknown as CfView[];
      // delete from the highest storage index down so that the numbers stay valid
      for (const r of [...list].sort((a, b) => b.index - a.index)) x.deleteConditionalFormatting(sheet, r.index);
      return list.length;
    },
    validations: (sheet: number): Validation[] => m().getDataValidations(sheet) as unknown as Validation[],
    setValidation: (sheet: number, range: string, rule: Validation | null) => m().setDataValidation(sheet, range, rule as never),
    validate: (sheet: number, row: number, col: number, input: string): ValidationResult => m().validateEntry(sheet, row + 1, col + 1, input) as ValidationResult,
    validationList: (sheet: number, row: number, col: number): string[] => m().getValidationList(sheet, row + 1, col + 1),
  };
}
