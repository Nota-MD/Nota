import { moveLineTable } from "../src/i18n/zh-runtime";
import { uiMessages } from "../src/i18n/zh-ui";

let failures = 0;

function check(actual: unknown, expected: string, label: string): void {
  if (actual === expected) {
    console.log(`  PASS ${label}`);
    return;
  }
  failures += 1;
  console.error(`  FAIL ${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

console.log("\n[Credits translations]");
check(uiMessages["Reading the clipboard"], "读取剪贴板", "clipboard purpose is not progressive");
check(moveLineTable["Finding the system folders"], "查找系统目录", "directory lookup keeps the action");
check(moveLineTable["Error plumbing"], "错误传递机制", "error plumbing is translated as a mechanism");
check(moveLineTable["Extension packages"], "扩展包", "extension packages use standard terminology");

if (failures) process.exitCode = 1;
