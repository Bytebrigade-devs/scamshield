import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultGeneratorOptions, generatePassword, healthOf, removeFolder, safeWebsite, unfiled, type Login, type SecureNote } from "../src/features/vault/model.ts";

test("generator respects required character classes, length and ambiguity exclusions", () => {
  for (const length of [8, 16, 64]) {
    for (let i = 0; i < 50; i++) {
      const value = generatePassword({ ...defaultGeneratorOptions, length });
      assert.equal(value.length, length);
      assert.match(value, /[A-Z]/); assert.match(value, /[a-z]/); assert.match(value, /[0-9]/); assert.match(value, /[!@#$%&*+\-=?]/);
      assert.doesNotMatch(value, /[O0Il1]/);
    }
  }
});
test("generator enforces selected types and rejects invalid option combinations", () => {
  const options = { ...defaultGeneratorOptions, uppercase:false, lowercase:false, symbols:false };
  assert.match(generatePassword(options), /^[2-9]{16}$/);
  assert.throws(() => generatePassword({ ...options, numbers:false }), /at least one/);
  assert.throws(() => generatePassword({ ...options, length:7 }), /between 8 and 64/);
  assert.throws(() => generatePassword({ ...options, length:65 }), /between 8 and 64/);
  assert.throws(() => generatePassword({ ...options, length:12.5 }), /between 8 and 64/);
});
test("reuse is exact and marks both participating entries", () => {
  const entry = (id: string, password: string): Login => ({ id, title: "Test entry", website: "", username: "test", password, folderId: unfiled, notes: "", favorite: false, updatedAt: "2026-12-10T00:00:00.000Z" });
  const a = entry("a", "Unique-Example!22");
  const b = entry("b", "Unique-Example!22");
  assert.equal(healthOf(a,[a,b]),"reused"); assert.equal(healthOf(b,[a,b]),"reused");
  assert.equal(healthOf(a,[a,{...b,password:"unique-example!22"}]),"strong");
  assert.equal(healthOf(a,[a,{...b,password:"Unique-Example!22 "}]),"strong");
});
test("deleting a folder preserves all items and moves only its contents to Unfiled", () => {
  const entries: Login[] = ["a","b","c"].map((id, index) => ({ id, title: id, website: "", username: "u", password: `secret-${index}`, folderId: index < 2 ? "work" : unfiled, notes: "", favorite: false, updatedAt: "2026-12-10T00:00:00.000Z" }));
  const entriesAfter = removeFolder(entries,"work");
  assert.equal(entriesAfter.length,3);
  assert.equal(entriesAfter.filter(item => item.folderId === "work").length,0);
  assert.equal(entriesAfter.filter(item => item.folderId === unfiled).length,3);
  const notes: SecureNote[] = [{ id: "note", title: "n", content: "c", folderId: "work", updatedAt: "2026-12-10T00:00:00.000Z" }];
  assert.equal(removeFolder(notes,"work")[0].folderId,unfiled);
});
test("website fields reject executable or malformed addresses", () => {
  assert.equal(safeWebsite("javascript:alert(1)"),null);
  assert.equal(safeWebsite("data:text/html,test"),null);
  assert.equal(safeWebsite("not a URL"),null);
  assert.equal(safeWebsite("https://example.com"),"https://example.com/");
});
