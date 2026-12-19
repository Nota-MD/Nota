import {
  consumePinchWheelZoom,
  newPinchWheelBudget,
  pinchGestureZoomPercent,
} from "@/ui/useZoom";

let pass = 0;
let fail = 0;

function testCase(name: string, body: () => void): void {
  try {
    body();
    pass += 1;
    console.log(`  PASS ${name}`);
  } catch (error) {
    fail += 1;
    console.log(`  FAIL ${name}`);
    console.log(
      `       ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

function equal(actual: unknown, expected: unknown, message: string): void {
  if (actual !== expected) {
    throw new Error(
      `${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
  }
}

testCase("pinch wheel events accumulate into ten-percent zoom steps", () => {
  const budget = newPinchWheelBudget();
  equal(consumePinchWheelZoom(budget, -10, 0), 0, "small first delta");
  equal(consumePinchWheelZoom(budget, -10, 10), 1, "accumulated zoom-in step");
  equal(budget.remainder, 2, "unused delta remainder");
  equal(consumePinchWheelZoom(budget, -16, 20), 1, "second zoom-in step");
  equal(budget.remainder, 0, "finished remainder");
});

testCase("a direction reversal discards the old pinch remainder", () => {
  const budget = newPinchWheelBudget();
  equal(consumePinchWheelZoom(budget, -10, 0), 0, "partial zoom-in");
  equal(consumePinchWheelZoom(budget, 10, 10), 0, "partial zoom-out");
  equal(consumePinchWheelZoom(budget, 10, 20), -1, "completed zoom-out");
});

testCase("an idle gap starts a fresh pinch gesture", () => {
  const budget = newPinchWheelBudget();
  equal(consumePinchWheelZoom(budget, -10, 0), 0, "first partial gesture");
  equal(consumePinchWheelZoom(budget, -10, 500), 0, "stale delta carried over");
});

testCase("one oversized event cannot jump across the whole zoom range", () => {
  const budget = newPinchWheelBudget();
  equal(consumePinchWheelZoom(budget, -1000, 0), 4, "step cap");
});

testCase("gesture scale snaps whole-page zoom to ten-percent steps", () => {
  equal(pinchGestureZoomPercent(100, 1.06), 110, "zoom in");
  equal(pinchGestureZoomPercent(100, 0.94), 90, "zoom out");
  equal(pinchGestureZoomPercent(300, 2), 300, "upper clamp");
  equal(pinchGestureZoomPercent(50, 0.1), 50, "lower clamp");
  equal(pinchGestureZoomPercent(100, Number.NaN), null, "invalid scale");
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exitCode = 1;
