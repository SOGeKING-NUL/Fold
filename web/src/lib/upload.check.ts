// node --experimental-strip-types src/lib/upload.check.ts
import assert from "node:assert/strict";
// @ts-expect-error Node needs the extension to run this file directly.
import { fitSize } from "./upload.ts";

const size = (w: number, h: number) => Object.values(fitSize(w, h)).join("x");

assert.equal(size(4000, 3000), "1600x1200");
assert.equal(size(3000, 4000), "1200x1600");
assert.equal(size(800, 600), "800x600"); // never upscaled
assert.equal(size(1080, 2400), "900x2000"); // phone screenshot
assert.equal(size(1200, 7200), "816x4899"); // long receipt: the pixel budget decides
assert.equal(size(600, 5000), "600x5000"); // already narrow: left alone
const tiny = fitSize(100000, 1);
assert.ok(tiny.width >= 1 && tiny.height >= 1);

console.log("upload.check ok");
