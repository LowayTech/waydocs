// Two people at one spreadsheet: node --test loway/tests/sheets.test.mjs
import test from "node:test"; import assert from "node:assert/strict";
import { joinSheets, oneTab, brNumber, commaNumbers, english } from "../web/loway-sheets.js";
const book = (cells, more = {}) => ({ id: "w", sheets: { s: { id: "s", cellData: cells, mergeData: [] } }, ...more });
test("cells of two people both stay", () => {
  const base = book({ 0: { 0: { v: "A" }, 1: { v: "B" } } }), mine = book({ 0: { 0: { v: "A1" }, 1: { v: "B" } }, 3: { 0: { v: 3 } } }), theirs = book({ 0: { 0: { v: "A" }, 1: { v: "B2" } }, 2: { 0: { v: 9 } } });
  assert.deepEqual(joinSheets(base, mine, theirs).sheets.s.cellData, { 0: { 0: { v: "A1" }, 1: { v: "B2" } }, 2: { 0: { v: 9 } }, 3: { 0: { v: 3 } } });
});
test("a new sheet opened by two people at once has one tab", () => {
  const tab = (id, cells) => ({ id: "w" + id, sheetOrder: [id], sheets: { [id]: { id, name: "Sheet1", cellData: cells } } }), theirs = tab("t", { 0: { 1: { v: "ela" } } });
  assert.deepEqual(joinSheets(null, oneTab(tab("m", { 0: { 0: { v: "eu" } } }), theirs), theirs), tab("t", { 0: { 0: { v: "eu" }, 1: { v: "ela" } } }));
});
test("one cell both changed is mine; one I emptied stays empty", () => {
  const base = book({ 0: { 0: { v: "A" }, 1: { v: "B" } } });
  assert.deepEqual(joinSheets(base, book({ 0: { 0: { v: "eu" } } }), book({ 0: { 0: { v: "ela" }, 1: { v: "B" }, 2: { v: "C" } } })).sheets.s.cellData, { 0: { 0: { v: "eu" }, 2: { v: "C" } } });
  assert.deepEqual(joinSheets(base, base, book({})), book({}));
});
test("a number written with a decimal comma is a number", () => {
  for (const [text, n] of [["1,5", 1.5], ["-2,5", -2.5], [" 0,75 ", 0.75], ["1.234,56", 1234.56], ["12.345.678,9", 12345678.9], ["1234,5", 1234.5]]) assert.equal(brNumber(text), n, text);
});
test("anything else is left to the spreadsheet", () => {
  for (const text of ["1.5", "1.500", "10", "1,234.56", "1,2,3", "12.34,5", "1,", ",5", "a1,5", "=A1*1,5", "1,5 kg", "0,1234567890123456", "", 1.5, null, undefined]) assert.equal(brNumber(text), null, String(text));
});
test("cells being written get their numbers; forced text and text cells stay text", () => {
  const cells = { 0: { 0: { v: "1,5", t: 1 }, 1: { v: "1,5", t: 4 }, 2: { v: "2,5" } }, 1: { 0: { v: "3,5", t: 1 }, 1: { f: "=A1", v: "1,5" }, 2: null } };
  commaNumbers(cells, (r, c) => r === 1 && c === 0);
  assert.deepEqual(cells, { 0: { 0: { v: 1.5, t: 2 }, 1: { v: "1,5", t: 4 }, 2: { v: 2.5, t: 2 } }, 1: { 0: { v: "3,5", t: 1 }, 1: { f: "=A1", v: "1,5" }, 2: null } });
});
test("functions written in Portuguese are the spreadsheet's", () => {
  for (const [pt, en] of [["=SOMA(A1:A3)", "=SUM(A1:A3)"], ["=média(A1:A3)", "=AVERAGE(A1:A3)"], ["=SE(A1>2;\"SOMA(x)\";MÁXIMO(B1;2))", "=IF(A1>2,\"SOMA(x)\",MAX(B1,2))"],
    ["=SOMA(1,5;2)", "=SUM(1.5,2)"], ["=SOMA(1,5)", "=SUM(1,5)"], ["=CONT.SE(A1:A3;\">1,5\")", "=COUNTIF(A1:A3,\">1,5\")"], ["='Se(1;2)'!A1", "='Se(1;2)'!A1"], ["=MINHASOMA(1)", "=MINHASOMA(1)"], ["=SUM(A1,B1)", "=SUM(A1,B1)"], ["={1;2}", "={1;2}"]]) assert.equal(english(pt), en, pt);
  const cells = { 0: { 0: { f: "=SOMA(A1;A2)" } } }; commaNumbers(cells, () => false); assert.equal(cells[0][0].f, "=SUM(A1,A2)");
});
