import { readFileSync } from "node:fs";

let passed = 0;
let failed = 0;

function read(path: string): string {
  return readFileSync(path, "utf8");
}

function check(condition: unknown, message: string): void {
  if (!condition) throw new Error(message);
}

function testCase(name: string, run: () => void): void {
  try {
    run();
    passed += 1;
    console.log(`PASS ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}`);
    console.log(`  ${error instanceof Error ? error.message : String(error)}`);
  }
}

const documents = read("src/ui/useDocuments.ts");
const external = read("src/ui/useExternalChanges.ts");
const commands = read("src/ui/useCommandTable.ts");

testCase("disk reload cancels queued editor synchronization before applying the snapshot", () => {
  check(
    documents.includes("editor?.replaceAllFromHost(fresh.text)"),
    "reload does not use the preview-safe host replacement path",
  );
  check(
    !documents.includes("setMarkdownFromHost(fresh.text)") &&
      !documents.includes("editor?.setMarkdown(fresh.text)"),
    "reload still uses the preview-filtered or synchronization-leaking path",
  );
});

testCase("disk reload reports cancellation and failures instead of claiming success", () => {
  check(
    documents.includes('if (answer !== "confirm") return false;'),
    "cancelled confirmation is not reported",
  );
  check(
    /catch \(e\) \{\s*toast\(String\(e\), "error"\);\s*return false;\s*\}/.test(documents),
    "reload errors are not reported",
  );
  check(
    /await refreshDocs\(\);\s*return true;/.test(documents),
    "successful reload does not report completion after refreshes",
  );
});

testCase("external-change UI closes its diff only after a successful reload", () => {
  check(
    /const reloaded = await reloadDoc\(id\);\s*if \(!reloaded\) return;\s*setChanges/.test(
      external,
    ),
    "external-change state is cleared even when reload fails or is cancelled",
  );
  check(
    commands.includes("reloadDocument: (id: DocId) => Promise<boolean>"),
    "shared reload type still hides failure",
  );
});

if (failed > 0) process.exit(1);
console.log(`\n${passed} passed, 0 failed`);
