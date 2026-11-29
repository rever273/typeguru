import { describe, expect, it } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LessonProgress } from "../src/components/LessonProgress";

Object.assign(globalThis, { React });

const draw = (position: number, total: number) => renderToStaticMarkup(React.createElement(LessonProgress, { position, total }));

describe("lesson progress", () => {
  it("decreases from full to empty, counting spaces as part of the lesson", () => {
    const text = ["ab", "cd"].join(" ");
    expect(draw(0, text.length)).toContain("--remaining:100%");
    expect(draw(2, text.length)).toContain("--remaining:60%");
    expect(draw(3, text.length)).toContain("--remaining:40%"); // the space has been typed
    expect(draw(text.length, text.length)).toContain("--remaining:0%");
  });
  it("shows a milestone spark only at intermediate stages", () => {
    expect(draw(0, 100)).not.toContain("lesson-progress-spark");
    expect(draw(25, 100)).toContain("lesson-progress-spark");
    expect(draw(50, 100)).toContain("lesson-progress-spark");
    expect(draw(75, 100)).toContain("lesson-progress-spark");
    expect(draw(100, 100)).not.toContain("lesson-progress-spark");
  });
});
