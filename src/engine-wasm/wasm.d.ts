/* tslint:disable */
/* eslint-disable */

export class Model {
    free(): void;
    [Symbol.dispose](): void;
    addConditionalFormatting(sheet: number, range: string, rule: CfRuleInput): void;
    /**
     * Adds a picture (`place` says its name, format and corners), as one undoable step. Returns its number.
     */
    addPicture(sheet: number, place: Picture, data: Uint8Array): number;
    applyExternalDiffs(diffs: Uint8Array): void;
    autoFillColumns(source_area: Area, to_column: number): void;
    autoFillRows(source_area: Area, to_row: number): void;
    canRedo(): boolean;
    canUndo(): boolean;
    copyToClipboard(): Clipboard;
    /**
     * Creates a new named style. `includes` selects which formatting
     * categories the style carries.
     */
    createNamedStyle(name: string, style: CellStyle, includes: StyleIncludes): void;
    /**
     * Makes a table of the cells of `range` (the first row holds the headings). One undoable step. Returns its name.
     */
    createTable(sheet: number, range: string, name: string, style: string, row_stripes: boolean, column_stripes: boolean, first_column: boolean, last_column: boolean, filter_buttons: boolean): string;
    /**
     * Cycles the references touched by the cursor through the four
     * absolute/relative states, Excel F4 style: A1 -> $A$1 -> A$1 -> $A1 -> A1.
     * Returns the new text together with the new cursor start and end.
     * `start` and `end` are char offsets into `value`.
     */
    cycleReference(value: string, start: number, end: number): [string, number, number];
    deleteColumns(sheet: number, column: number, column_count: number): void;
    deleteConditionalFormatting(sheet: number, index: number): void;
    deleteDefinedName(name: string, scope?: number | null): void;
    deleteNamedStyle(name: string): void;
    deleteRows(sheet: number, row: number, row_count: number): void;
    deleteSheet(sheet: number): void;
    /**
     * Turns a table back into plain cells.
     */
    deleteTable(name: string): void;
    duplicateSheet(sheet: number): void;
    evaluate(): void;
    /**
     * Makes the column names of the tables agree with their headings; returns how many headings were rewritten.
     */
    fixTableHeadings(): number;
    flushSendQueue(): Uint8Array;
    /**
     * Opens the bytes of an .xlsx file.
     */
    static fromXlsx(bytes: Uint8Array, name: string, locale: string, timezone: string, language_id: string): Model;
    static from_bytes(bytes: Uint8Array, language_id: string): Model;
    /**
     * Returns all Excel built-in named styles as a `NamedStyle[]`.
     * These are always available regardless of whether the workbook uses them.
     */
    getBuiltinNamedStyles(): NamedStyle[];
    getCellArrayStructure(sheet: number, row: number, column: number): CellArrayStructure;
    getCellContent(sheet: number, row: number, column: number): string;
    getCellStyle(sheet: number, row: number, column: number): ExtendedCellStyle;
    getCellType(sheet: number, row: number, column: number): number;
    /**
     * The charts of a sheet.
     */
    getCharts(sheet: number): Chart[];
    /**
     * What the cells of one column hold, for sorting: for each row `first..=last` a kind (0 empty, 1 number, 2 text,
     * 3 TRUE/FALSE, 4 error), the number (numbers and TRUE/FALSE as 1 or 0) and the text (text and errors).
     */
    getColumnValues(sheet: number, column: number, first: number, last: number): { kinds: number[]; numbers: number[]; texts: string[] };
    getColumnWidth(sheet: number, column: number): number;
    getColumnsWithData(sheet: number, row: number): Int32Array;
    /**
     * The notes of a sheet.
     */
    getComments(sheet: number): Comment[];
    getConditionalFormattingList(sheet: number): ConditionalFormattingView[];
    /**
     * The data validations of a sheet.
     */
    getDataValidations(sheet: number): DataValidation[];
    getDefinedNameList(): DefinedName[];
    getDxfForConditionalFormatting(sheet: number, index: number): Dxf | null;
    getFirstNonEmptyInRowAfterColumn(sheet: number, row: number, column: number): number | undefined;
    /**
     * Gets Settings format info
     */
    getFmtSettings(): FmtSettings;
    getFormattedCellValue(sheet: number, row: number, column: number): string;
    /**
     * Returns completion information for a formula being edited in a cell.
     * `formula` is the raw cell input (it may start with `=`) and `cursor` is a
     * char offset into it.
     */
    getFormulaCompletion(sheet: number, row: number, column: number, formula: string, cursor: number): CompletionContext;
    getFrozenColumnsCount(sheet: number): number;
    getFrozenRowsCount(sheet: number): number;
    /**
     * The hidden columns of a sheet (1-based), in order.
     */
    getHiddenColumns(sheet: number): Int32Array;
    /**
     * The hidden rows of a sheet (1-based), in order.
     */
    getHiddenRows(sheet: number): Int32Array;
    /**
     * The links of a sheet.
     */
    getHyperlinks(sheet: number): Hyperlink[];
    /**
     * Gets the language of the model
     */
    getLanguage(): string;
    getLastNonEmptyInRowBeforeColumn(sheet: number, row: number, column: number): number | undefined;
    /**
     * Gets the locale of the model
     */
    getLocale(): string;
    /**
     * The look of one cell (1-based).
     */
    getLook(sheet: number, row: number, column: number): any;
    /**
     * The merged ranges of a sheet, as "A1:B2".
     */
    getMergedCells(sheet: number): string[];
    getName(): string;
    getNamedStyle(name: string): CellStyle;
    /**
     * Returns which formatting categories the named style includes.
     */
    getNamedStyleIncludes(name: string): StyleIncludes;
    getNamedStyleList(): string[];
    /**
     * The bytes of a picture.
     */
    getPictureData(sheet: number, index: number): Uint8Array;
    /**
     * The pictures of a sheet, without their bytes (see `getPictureData`), with the size and a fingerprint of each.
     */
    getPictures(sheet: number): PictureInfo[];
    /**
     * The pivot tables whose result is on a sheet.
     */
    getPivots(sheet: number): Pivot[];
    getRowHeight(sheet: number, row: number): number;
    /**
     * The rows that are not the default height, as pairs: row (1-based), height in pixels. Hidden rows are left out.
     */
    getRowHeights(sheet: number): Float64Array;
    getRowsWithData(sheet: number, column: number): Int32Array;
    getScrollX(): number;
    getScrollY(): number;
    getSelectedCell(): Int32Array;
    getSelectedSheet(): number;
    getSelectedView(): SelectedView;
    getShowGridLines(sheet: number): boolean;
    /**
     * The look of every cell in a rectangle (1-based, inclusive): a table of distinct looks, and for each cell
     * (row by row) the position of its look in that table.
     */
    getStyleWindow(sheet: number, r0: number, c0: number, r1: number, c1: number): any;
    /**
     * The tables of a sheet.
     */
    getTables(sheet: number): Table[];
    /**
     * Returns the current workbook theme.
     */
    getTheme(): IronCalcTheme;
    /**
     * Gets the timezone of the model
     */
    getTimezone(): string;
    /**
     * The last used row and column of a sheet (1-based; 0 for an empty sheet): `[rows, columns]`.
     */
    getUsedExtent(sheet: number): Int32Array;
    /**
     * The data validation of a cell, or null.
     */
    getValidationAt(sheet: number, row: number, column: number): DataValidation | null;
    /**
     * The items of the list validation of a cell.
     */
    getValidationList(sheet: number, row: number, column: number): string[];
    getWorksheetsProperties(): WorksheetProperties[];
    hideSheet(sheet: number): void;
    insertColumns(sheet: number, column: number, column_count: number): void;
    insertRows(sheet: number, row: number, row_count: number): void;
    isValidDefinedName(name: string, scope: number | null | undefined, formula: string): void;
    lowerConditionalFormattingPriority(sheet: number, index: number): void;
    /**
     * Merges the cells of the area (keeping the top left value), as one undoable step.
     */
    mergeCells(area: Area): void;
    moveColumns(sheet: number, column: number, column_count: number, delta: number): void;
    moveRows(sheet: number, row: number, row_count: number, delta: number): void;
    moveSheet(sheet: number, new_index: number): void;
    constructor(name: string, locale: string, timezone: string, language_id: string);
    newDefinedName(name: string, scope: number | null | undefined, formula: string): void;
    newSheet(): void;
    /**
     * Applies a named style to the current selection.
     * If the style is a built-in not yet in the workbook, it is added first.
     */
    onApplyNamedStyle(name: string): void;
    onAreaSelecting(target_row: number, target_column: number): void;
    onArrowDown(): void;
    onArrowLeft(): void;
    onArrowRight(): void;
    onArrowUp(): void;
    onExpandSelectedRange(key: string): void;
    onNavigateToEdgeInDirection(direction: string): void;
    onPageDown(): void;
    onPageUp(): void;
    onPasteStyles(styles: CellStyle[][]): void;
    pasteCsvText(area: Area, csv: string): void;
    pasteFromClipboard(source_sheet: number, source_range: [number, number, number, number], clipboard: ClipboardData, is_cut: boolean): void;
    /**
     * Pastes rows of text (as a user would type them) with their top left at `area`, as one undoable step.
     */
    pasteGrid(area: Area, rows: string[][]): void;
    /**
     * Paste Special: see `UserModel::paste_special`.
     */
    pasteSpecial(source_sheet: number, source_range: [number, number, number, number], clipboard: ClipboardData, kind: string, transpose: boolean, target: Area): void;
    pauseEvaluation(): void;
    raiseConditionalFormattingPriority(sheet: number, index: number): void;
    rangeClearAll(sheet: number, start_row: number, start_column: number, end_row: number, end_column: number): void;
    rangeClearContents(sheet: number, start_row: number, start_column: number, end_row: number, end_column: number): void;
    rangeClearFormatting(sheet: number, start_row: number, start_column: number, end_row: number, end_column: number): void;
    redo(): void;
    /**
     * Takes a picture away, as one undoable step.
     */
    removePicture(sheet: number, index: number): void;
    renameSheet(sheet: number, name: string): void;
    /**
     * Gives a table other cells (the same first cell).
     */
    resizeTable(name: string, range: string): void;
    /**
     * Resolves a `Color` value to a CSS hex string using the current workbook theme.
     * Accepts `Color`; returns `""` for absent/None colors.
     */
    resolveColor(color: Color): string;
    resumeEvaluation(): void;
    setAreaWithBorder(area: Area, border_area: BorderArea): void;
    /**
     * Types into many cells as one undoable step: cell `i` is (`rows[i]`, `columns[i]`) and gets `inputs[i]`.
     */
    setCells(sheet: number, rows: Int32Array, columns: Int32Array, inputs: string[]): void;
    /**
     * Replaces all the charts of a sheet, as one undoable step.
     */
    setCharts(sheet: number, charts: Chart[]): void;
    setColumnsHidden(sheet: number, column_start: number, column_end: number, hidden: boolean): void;
    setColumnsWidth(sheet: number, column_start: number, column_end: number, width: number): void;
    /**
     * Gives a cell a note, or (with empty text) takes its note away, as one undoable step.
     */
    setComment(sheet: number, cell_ref: string, text: string, author: string): void;
    /**
     * Puts a data validation on the cells of `range` (null takes any off them), as one undoable step.
     */
    setDataValidation(sheet: number, range: string, rule: DataValidation | null): void;
    /**
     * Freezes the first `rows` rows and `columns` columns, as one undoable step.
     */
    setFrozen(sheet: number, rows: number, columns: number): void;
    setFrozenColumnsCount(sheet: number, count: number): void;
    setFrozenRowsCount(sheet: number, count: number): void;
    /**
     * Puts a link on the cells of `cell_ref` (null takes the links off them), as one undoable step.
     */
    setHyperlink(sheet: number, cell_ref: string, link: Hyperlink | null): void;
    /**
     * Sets the language of the model
     */
    setLanguage(language: string): void;
    setLocale(locale: string): void;
    setName(name: string): void;
    /**
     * Crops and turns a picture, as one undoable step: `look` has cropLeft, cropTop, cropRight, cropBottom and rotation.
     */
    setPictureLook(sheet: number, index: number, look: PictureLook): void;
    /**
     * Moves or resizes a picture, as one undoable step.
     */
    setPicturePlace(sheet: number, index: number, place: Picture): void;
    /**
     * Replaces the pivot tables of a sheet, empties the cells of the old results and writes the new ones, as one undoable step.
     */
    setPivots(sheet: number, pivots: Pivot[], clear: [number, number, number, number][], cells: [number, number, string][]): void;
    /**
     * Hides the rows listed in `hidden` and shows the other rows of `first..=last`, as one undoable step.
     */
    setRowFilter(sheet: number, first: number, last: number, hidden: Int32Array): void;
    /**
     * Sets the heights in pixels of the rows `rows[i]` (1-based) to `heights[i]`, as one undoable step.
     */
    setRowHeights(sheet: number, rows: Int32Array, heights: Float64Array): void;
    setRowsHeight(sheet: number, row_start: number, row_end: number, height: number): void;
    setRowsHidden(sheet: number, row_start: number, row_end: number, hidden: boolean): void;
    setSelectedCell(row: number, column: number): void;
    setSelectedRange(start_row: number, start_column: number, end_row: number, end_column: number): void;
    setSelectedSheet(sheet: number): void;
    setSheetColor(sheet: number, color: Color): void;
    setShowGridLines(sheet: number, show_grid_lines: boolean): void;
    /**
     * Changes the name, style and options of a table.
     */
    setTableOptions(name: string, new_name: string, style: string, row_stripes: boolean, column_stripes: boolean, first_column: boolean, last_column: boolean, filter_buttons: boolean): void;
    /**
     * Sets the workbook theme.
     */
    setTheme(theme: IronCalcTheme): void;
    setTimezone(timezone: string): void;
    setTopLeftVisibleCell(top_row: number, top_column: number): void;
    setUserArrayFormula(sheet: number, row: number, column: number, width: number, height: number, formula: string): void;
    setUserInput(sheet: number, row: number, column: number, input: string): void;
    setWindowHeight(window_height: number): void;
    setWindowWidth(window_width: number): void;
    /**
     * Rearranges the rows of `area` (row `i` of the result is row `order[i]`), as one undoable step.
     */
    sortRows(area: Area, order: Int32Array): void;
    toBytes(): Uint8Array;
    /**
     * The bytes of an .xlsx file holding this workbook.
     */
    toXlsx(): Uint8Array;
    undo(): void;
    unhideSheet(sheet: number): void;
    /**
     * Unmerges the merged ranges that touch the area.
     */
    unmergeCells(area: Area): void;
    updateConditionalFormatting(sheet: number, index: number, new_range: string, new_rule: CfRuleInput): void;
    updateDefinedName(name: string, scope: number | null | undefined, new_name: string, new_scope: number | null | undefined, new_formula: string): void;
    updateNamedStyle(name: string, new_name: string, style: CellStyle, includes: StyleIncludes): void;
    updateRangeStyle(range: Area, style_path: string, value: string): void;
    /**
     * Checks what is about to be typed into a cell against its data validation.
     */
    validateEntry(sheet: number, row: number, column: number, input: string): { valid: boolean; alert: string; title: string; message: string };
}

export function columnNameFromNumber(column: number): string;

export function columnNumberFromName(column: string): number;

/**
 * Gets all timezones
 */
export function getAllTimezones(): string[];

/**
 * Gets all supported locales
 */
export function getSupportedLocales(): string[];

/**
 * Returns the list of builtin themes with their color slots.
 */
export function getThemeList(): IronCalcTheme[];

/**
 * Return an array with a list of all the tokens from a formula
 * This is used by the UI to color them according to a theme.
 */
export function getTokens(formula: string): MarkedToken[];

/**
 * Tint algorithm
 */
export function hexWithTintToRgb(hex: string, tint: number): string;

export function quoteName(name: string): string;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_model_free: (a: number, b: number) => void;
    readonly columnNameFromNumber: (a: number, b: number) => void;
    readonly columnNumberFromName: (a: number, b: number, c: number) => void;
    readonly getAllTimezones: (a: number) => void;
    readonly getSupportedLocales: (a: number) => void;
    readonly getThemeList: () => number;
    readonly getTokens: (a: number, b: number, c: number) => void;
    readonly hexWithTintToRgb: (a: number, b: number, c: number, d: number) => void;
    readonly model_addConditionalFormatting: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly model_addPicture: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly model_applyExternalDiffs: (a: number, b: number, c: number, d: number) => void;
    readonly model_autoFillColumns: (a: number, b: number, c: number, d: number) => void;
    readonly model_autoFillRows: (a: number, b: number, c: number, d: number) => void;
    readonly model_canRedo: (a: number) => number;
    readonly model_canUndo: (a: number) => number;
    readonly model_copyToClipboard: (a: number, b: number) => void;
    readonly model_createNamedStyle: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly model_createTable: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number, m: number, n: number) => void;
    readonly model_cycleReference: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly model_deleteColumns: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly model_deleteConditionalFormatting: (a: number, b: number, c: number, d: number) => void;
    readonly model_deleteDefinedName: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly model_deleteNamedStyle: (a: number, b: number, c: number, d: number) => void;
    readonly model_deleteRows: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly model_deleteSheet: (a: number, b: number, c: number) => void;
    readonly model_deleteTable: (a: number, b: number, c: number, d: number) => void;
    readonly model_duplicateSheet: (a: number, b: number, c: number) => void;
    readonly model_evaluate: (a: number) => void;
    readonly model_fixTableHeadings: (a: number, b: number) => void;
    readonly model_flushSendQueue: (a: number, b: number) => void;
    readonly model_fromXlsx: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number) => void;
    readonly model_from_bytes: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly model_getBuiltinNamedStyles: (a: number, b: number) => void;
    readonly model_getCellArrayStructure: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly model_getCellContent: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly model_getCellStyle: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly model_getCellType: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly model_getCharts: (a: number, b: number, c: number) => void;
    readonly model_getColumnValues: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly model_getColumnWidth: (a: number, b: number, c: number, d: number) => void;
    readonly model_getColumnsWithData: (a: number, b: number, c: number, d: number) => void;
    readonly model_getComments: (a: number, b: number, c: number) => void;
    readonly model_getConditionalFormattingList: (a: number, b: number, c: number) => void;
    readonly model_getDataValidations: (a: number, b: number, c: number) => void;
    readonly model_getDefinedNameList: (a: number, b: number) => void;
    readonly model_getDxfForConditionalFormatting: (a: number, b: number, c: number, d: number) => void;
    readonly model_getFirstNonEmptyInRowAfterColumn: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly model_getFmtSettings: (a: number, b: number) => void;
    readonly model_getFormattedCellValue: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly model_getFormulaCompletion: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => void;
    readonly model_getFrozenColumnsCount: (a: number, b: number, c: number) => void;
    readonly model_getFrozenRowsCount: (a: number, b: number, c: number) => void;
    readonly model_getHiddenColumns: (a: number, b: number, c: number) => void;
    readonly model_getHiddenRows: (a: number, b: number, c: number) => void;
    readonly model_getHyperlinks: (a: number, b: number, c: number) => void;
    readonly model_getLanguage: (a: number, b: number) => void;
    readonly model_getLastNonEmptyInRowBeforeColumn: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly model_getLocale: (a: number, b: number) => void;
    readonly model_getLook: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly model_getMergedCells: (a: number, b: number, c: number) => void;
    readonly model_getName: (a: number, b: number) => void;
    readonly model_getNamedStyle: (a: number, b: number, c: number, d: number) => void;
    readonly model_getNamedStyleIncludes: (a: number, b: number, c: number, d: number) => void;
    readonly model_getNamedStyleList: (a: number, b: number) => void;
    readonly model_getPictureData: (a: number, b: number, c: number, d: number) => void;
    readonly model_getPictures: (a: number, b: number, c: number) => void;
    readonly model_getPivots: (a: number, b: number, c: number) => void;
    readonly model_getRowHeight: (a: number, b: number, c: number, d: number) => void;
    readonly model_getRowHeights: (a: number, b: number, c: number) => void;
    readonly model_getRowsWithData: (a: number, b: number, c: number, d: number) => void;
    readonly model_getScrollX: (a: number, b: number) => void;
    readonly model_getScrollY: (a: number, b: number) => void;
    readonly model_getSelectedCell: (a: number, b: number) => void;
    readonly model_getSelectedSheet: (a: number) => number;
    readonly model_getSelectedView: (a: number) => number;
    readonly model_getShowGridLines: (a: number, b: number, c: number) => void;
    readonly model_getStyleWindow: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => void;
    readonly model_getTables: (a: number, b: number, c: number) => void;
    readonly model_getTheme: (a: number, b: number) => void;
    readonly model_getTimezone: (a: number, b: number) => void;
    readonly model_getUsedExtent: (a: number, b: number, c: number) => void;
    readonly model_getValidationAt: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly model_getValidationList: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly model_getWorksheetsProperties: (a: number) => number;
    readonly model_hideSheet: (a: number, b: number, c: number) => void;
    readonly model_insertColumns: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly model_insertRows: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly model_isValidDefinedName: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => void;
    readonly model_lowerConditionalFormattingPriority: (a: number, b: number, c: number, d: number) => void;
    readonly model_mergeCells: (a: number, b: number, c: number) => void;
    readonly model_moveColumns: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly model_moveRows: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly model_moveSheet: (a: number, b: number, c: number, d: number) => void;
    readonly model_new: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number) => void;
    readonly model_newDefinedName: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => void;
    readonly model_newSheet: (a: number, b: number) => void;
    readonly model_onApplyNamedStyle: (a: number, b: number, c: number, d: number) => void;
    readonly model_onAreaSelecting: (a: number, b: number, c: number, d: number) => void;
    readonly model_onArrowDown: (a: number, b: number) => void;
    readonly model_onArrowLeft: (a: number, b: number) => void;
    readonly model_onArrowRight: (a: number, b: number) => void;
    readonly model_onArrowUp: (a: number, b: number) => void;
    readonly model_onExpandSelectedRange: (a: number, b: number, c: number, d: number) => void;
    readonly model_onNavigateToEdgeInDirection: (a: number, b: number, c: number, d: number) => void;
    readonly model_onPageDown: (a: number, b: number) => void;
    readonly model_onPageUp: (a: number, b: number) => void;
    readonly model_onPasteStyles: (a: number, b: number, c: number) => void;
    readonly model_pasteCsvText: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly model_pasteFromClipboard: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly model_pasteGrid: (a: number, b: number, c: number, d: number) => void;
    readonly model_pasteSpecial: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number) => void;
    readonly model_pauseEvaluation: (a: number) => void;
    readonly model_raiseConditionalFormattingPriority: (a: number, b: number, c: number, d: number) => void;
    readonly model_rangeClearAll: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => void;
    readonly model_rangeClearContents: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => void;
    readonly model_rangeClearFormatting: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => void;
    readonly model_redo: (a: number, b: number) => void;
    readonly model_removePicture: (a: number, b: number, c: number, d: number) => void;
    readonly model_renameSheet: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly model_resizeTable: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly model_resolveColor: (a: number, b: number, c: number) => void;
    readonly model_resumeEvaluation: (a: number) => void;
    readonly model_setAreaWithBorder: (a: number, b: number, c: number, d: number) => void;
    readonly model_setCells: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number) => void;
    readonly model_setCharts: (a: number, b: number, c: number, d: number) => void;
    readonly model_setColumnsHidden: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly model_setColumnsWidth: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly model_setComment: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number) => void;
    readonly model_setDataValidation: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly model_setFrozen: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly model_setFrozenColumnsCount: (a: number, b: number, c: number, d: number) => void;
    readonly model_setFrozenRowsCount: (a: number, b: number, c: number, d: number) => void;
    readonly model_setHyperlink: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly model_setLanguage: (a: number, b: number, c: number, d: number) => void;
    readonly model_setLocale: (a: number, b: number, c: number, d: number) => void;
    readonly model_setName: (a: number, b: number, c: number) => void;
    readonly model_setPictureLook: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly model_setPicturePlace: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly model_setPivots: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly model_setRowFilter: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => void;
    readonly model_setRowHeights: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => void;
    readonly model_setRowsHeight: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly model_setRowsHidden: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly model_setSelectedCell: (a: number, b: number, c: number, d: number) => void;
    readonly model_setSelectedRange: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly model_setSelectedSheet: (a: number, b: number, c: number) => void;
    readonly model_setSheetColor: (a: number, b: number, c: number, d: number) => void;
    readonly model_setShowGridLines: (a: number, b: number, c: number, d: number) => void;
    readonly model_setTableOptions: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number, m: number) => void;
    readonly model_setTheme: (a: number, b: number, c: number) => void;
    readonly model_setTimezone: (a: number, b: number, c: number, d: number) => void;
    readonly model_setTopLeftVisibleCell: (a: number, b: number, c: number, d: number) => void;
    readonly model_setUserArrayFormula: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number) => void;
    readonly model_setUserInput: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => void;
    readonly model_setWindowHeight: (a: number, b: number) => void;
    readonly model_setWindowWidth: (a: number, b: number) => void;
    readonly model_sortRows: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly model_toBytes: (a: number, b: number) => void;
    readonly model_toXlsx: (a: number, b: number) => void;
    readonly model_undo: (a: number, b: number) => void;
    readonly model_unhideSheet: (a: number, b: number, c: number) => void;
    readonly model_unmergeCells: (a: number, b: number, c: number) => void;
    readonly model_updateConditionalFormatting: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => void;
    readonly model_updateDefinedName: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number) => void;
    readonly model_updateNamedStyle: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => void;
    readonly model_updateRangeStyle: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => void;
    readonly model_validateEntry: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => void;
    readonly quoteName: (a: number, b: number, c: number) => void;
    readonly __wbindgen_export: (a: number, b: number) => number;
    readonly __wbindgen_export2: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_export3: (a: number) => void;
    readonly __wbindgen_add_to_stack_pointer: (a: number) => number;
    readonly __wbindgen_export4: (a: number, b: number, c: number) => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
