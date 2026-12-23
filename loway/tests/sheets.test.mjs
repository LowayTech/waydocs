// Two people at one spreadsheet: node --test loway/tests/sheets.test.mjs
import test from "node:test"; import assert from "node:assert/strict";
import { joinSheets, oneTab } from "../web/loway-sheets.js";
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
