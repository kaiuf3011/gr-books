// The functions offered while typing a formula: name, how it is written, and what it does. At start the worker checks which of
// them this engine knows, so that only those are offered. One per line: NAME | arguments | what it does.
const TABLE = `
SUM|number1, [number2], …|Adds numbers and ranges
SUMIF|range, criteria, [sum_range]|Adds the cells that meet a condition
SUMIFS|sum_range, criteria_range1, criteria1, …|Adds the cells that meet all the conditions
SUMPRODUCT|array1, [array2], …|Multiplies ranges item by item and adds the results
AVERAGE|number1, [number2], …|The average of the numbers
AVERAGEIF|range, criteria, [average_range]|The average of the cells that meet a condition
AVERAGEIFS|average_range, criteria_range1, criteria1, …|The average of the cells that meet all the conditions
COUNT|value1, [value2], …|How many cells hold numbers
COUNTA|value1, [value2], …|How many cells are not empty
COUNTBLANK|range|How many cells are empty
COUNTIF|range, criteria|How many cells meet a condition
COUNTIFS|criteria_range1, criteria1, …|How many cells meet all the conditions
MIN|number1, [number2], …|The smallest number
MAX|number1, [number2], …|The largest number
MINIFS|min_range, criteria_range1, criteria1, …|The smallest number among cells that meet the conditions
MAXIFS|max_range, criteria_range1, criteria1, …|The largest number among cells that meet the conditions
ROUND|number, digits|Rounds to a number of digits
ROUNDUP|number, digits|Rounds away from zero
ROUNDDOWN|number, digits|Rounds towards zero
INT|number|Rounds down to a whole number
TRUNC|number, [digits]|Cuts off the decimals
MOD|number, divisor|The remainder of a division
ABS|number|The size of a number, without its sign
SIGN|number|1, 0 or -1 for positive, zero or negative
SQRT|number|The square root
POWER|number, power|A number raised to a power
EXP|number|e raised to a power
LN|number|The natural logarithm
LOG|number, [base]|The logarithm to a base
LOG10|number|The logarithm to base 10
PI||The number pi
RAND||A random number from 0 up to 1
RANDBETWEEN|bottom, top|A random whole number between two numbers
CEILING|number, significance|Rounds up to a multiple
FLOOR|number, significance|Rounds down to a multiple
PRODUCT|number1, [number2], …|Multiplies numbers
QUOTIENT|numerator, denominator|The whole part of a division
GCD|number1, [number2], …|The greatest common divisor
LCM|number1, [number2], …|The least common multiple
FACT|number|The factorial
COMBIN|number, chosen|The number of combinations
RADIANS|angle|Degrees to radians
DEGREES|angle|Radians to degrees
SIN|angle|The sine
COS|angle|The cosine
TAN|angle|The tangent
ASIN|number|The arcsine
ACOS|number|The arccosine
ATAN|number|The arctangent
ATAN2|x, y|The arctangent of a point
SUBTOTAL|function_number, ref1, [ref2], …|A total that ignores other subtotals
MEDIAN|number1, [number2], …|The middle number
MODE|number1, [number2], …|The most common number
STDEV|number1, [number2], …|The standard deviation of a sample
VAR|number1, [number2], …|The variance of a sample
LARGE|array, k|The k-th largest number
SMALL|array, k|The k-th smallest number
RANK|number, ref, [order]|The place of a number in a list
PERCENTILE|array, k|The k-th percentile
QUARTILE|array, quart|The quartile
CORREL|array1, array2|How closely two ranges move together
SLOPE|known_y's, known_x's|The slope of the line through the points
INTERCEPT|known_y's, known_x's|Where the line through the points meets the axis
FORECAST|x, known_y's, known_x's|A value on the line through the points
IF|condition, value_if_true, [value_if_false]|One value if a condition holds, another if not
IFS|condition1, value1, [condition2, value2], …|The value of the first condition that holds
IFERROR|value, value_if_error|A value of your choice when there is an error
IFNA|value, value_if_na|A value of your choice when the result is #N/A
AND|logical1, [logical2], …|TRUE when all the conditions hold
OR|logical1, [logical2], …|TRUE when any condition holds
NOT|logical|Turns TRUE into FALSE and back
XOR|logical1, [logical2], …|TRUE when an odd number of conditions hold
TRUE||The logical value TRUE
FALSE||The logical value FALSE
SWITCH|expression, value1, result1, [default_or_value2, …]|Picks the result for the first matching value
LEFT|text, [chars]|The first characters of text
RIGHT|text, [chars]|The last characters of text
MID|text, start, chars|Characters from the middle of text
LEN|text|How many characters
TRIM|text|Removes extra spaces
UPPER|text|Capital letters
LOWER|text|Small letters
PROPER|text|A Capital Letter For Each Word
CONCAT|text1, [text2], …|Joins texts
CONCATENATE|text1, [text2], …|Joins texts
TEXTJOIN|delimiter, ignore_empty, text1, …|Joins texts with a separator
TEXT|value, format|A number as text in a format
VALUE|text|Text that looks like a number, as a number
FIND|find, within, [start]|Where text starts inside other text (exact case)
SEARCH|find, within, [start]|Where text starts inside other text (any case)
SUBSTITUTE|text, old, new, [instance]|Replaces some text with other text
REPLACE|text, start, chars, new|Replaces characters at a place
REPT|text, times|Repeats text
EXACT|text1, text2|TRUE when two texts are the same, case included
CHAR|number|The character with a code
CODE|text|The code of the first character
CLEAN|text|Removes characters that do not print
NUMBERVALUE|text, [decimal], [group]|Text as a number, in any local style
TEXTBEFORE|text, delimiter, …|The text before a delimiter
TEXTAFTER|text, delimiter, …|The text after a delimiter
TEXTSPLIT|text, col_delimiter, [row_delimiter], …|Splits text into cells
FIXED|number, [decimals], [no_commas]|A number as text with fixed decimals
VLOOKUP|lookup, table, column, [exact]|Finds a value in the first column and returns another column
HLOOKUP|lookup, table, row, [exact]|Finds a value in the first row and returns another row
XLOOKUP|lookup, lookup_array, return_array, [if_not_found], …|Finds a value and returns the matching one
LOOKUP|lookup, lookup_vector, [result_vector]|Finds a value in a sorted list
INDEX|array, row, [column]|The value at a place in a range
MATCH|lookup, array, [type]|The place of a value in a range
XMATCH|lookup, array, [match_mode], [search_mode]|The place of a value in a range
OFFSET|reference, rows, cols, [height], [width]|A range moved from another
INDIRECT|ref_text|The cell named by a text
CHOOSE|index, value1, [value2], …|The value at a place in a list
ROW|[reference]|The row number
ROWS|array|How many rows
COLUMN|[reference]|The column number
COLUMNS|array|How many columns
ADDRESS|row, column, [abs], …|The address of a cell as text
TRANSPOSE|array|Turns rows into columns
UNIQUE|array, [by_col], [exactly_once]|The different values of a range
SORT|array, [sort_index], [sort_order], …|A range in order
SORTBY|array, by_array1, [order1], …|A range ordered by another
FILTER|array, include, [if_empty]|The rows that meet a condition
SEQUENCE|rows, [columns], [start], [step]|A list of numbers in order
TODAY||Today's date
NOW||The date and time now
DATE|year, month, day|A date from its parts
DATEVALUE|text|Text that looks like a date, as a date
TIME|hour, minute, second|A time from its parts
TIMEVALUE|text|Text that looks like a time, as a time
YEAR|date|The year of a date
MONTH|date|The month of a date
DAY|date|The day of a date
HOUR|time|The hour of a time
MINUTE|time|The minute of a time
SECOND|time|The second of a time
WEEKDAY|date, [type]|The day of the week
WEEKNUM|date, [type]|The week of the year
EDATE|start_date, months|A date some months away
EOMONTH|start_date, months|The last day of a month, some months away
DATEDIF|start, end, unit|The time between two dates in days, months or years
DAYS|end_date, start_date|The days between two dates
NETWORKDAYS|start_date, end_date, [holidays]|The working days between two dates
WORKDAY|start_date, days, [holidays]|The date some working days away
YEARFRAC|start_date, end_date, [basis]|The part of a year between two dates
ISBLANK|value|TRUE when the cell is empty
ISNUMBER|value|TRUE when it is a number
ISTEXT|value|TRUE when it is text
ISERROR|value|TRUE when it is an error
ISERR|value|TRUE when it is an error other than #N/A
ISNA|value|TRUE when it is #N/A
ISLOGICAL|value|TRUE when it is TRUE or FALSE
ISEVEN|number|TRUE when the number is even
ISODD|number|TRUE when the number is odd
ISFORMULA|reference|TRUE when the cell holds a formula
NA||The error #N/A
N|value|A value as a number
TYPE|value|What kind of value it is
PMT|rate, nper, pv, [fv], [type]|The payment of a loan
PV|rate, nper, pmt, [fv], [type]|The present value
FV|rate, nper, pmt, [pv], [type]|The future value
NPV|rate, value1, [value2], …|The net present value
IRR|values, [guess]|The internal rate of return
RATE|nper, pmt, pv, [fv], [type], [guess]|The interest rate
NPER|rate, pmt, pv, [fv], [type]|The number of payments
IPMT|rate, per, nper, pv, [fv], [type]|The interest part of a payment
PPMT|rate, per, nper, pv, [fv], [type]|The principal part of a payment
XNPV|rate, values, dates|The net present value of dated payments
XIRR|values, dates, [guess]|The internal rate of return of dated payments
SLN|cost, salvage, life|Straight-line depreciation
`;

export interface FunctionDoc {
  name: string;
  args: string;
  about: string;
}

export const FUNCTION_DOCS: FunctionDoc[] = TABLE.trim()
  .split("\n")
  .map((line) => {
    const [name, args, about] = line.split("|");
    return { name, args, about };
  });

/** The call as it is written: SUM(number1, [number2], …) */
export const signature = (d: FunctionDoc): string => `${d.name}(${d.args})`;
