import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The layout cannot be measured in happy-dom: these checks read the stylesheet itself.
const css = readFileSync(join(__dirname, "../../src/app/globals.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\>]/g, "\\$&").replace(/\s+/g, "\\s*");
  const found = css.match(new RegExp(`(?:^|[}\\s])${escaped}\\s*\\{([^}]*)\\}`, "m"));
  return found ? found[1] : "";
}

describe("email panel layout (Fix round 1)", () => {
  // covers FR-001a, US1 scenario 2, US3 scenarios 1 and 4, edge case "The panel open on a 1,440 px window"
  it("makes the page column a size container", () => {
    const body = rule(".withpanel > .pagecol");
    expect(body).toMatch(/container-type:\s*inline-size/);
    expect(body).toMatch(/container-name:\s*pagecol/);
    expect(body).toMatch(/overflow-x:\s*clip/);
  });

  // covers US1 scenario 2: the record's columns stack from the room the page column has, not the window
  it("stacks the record columns when the page column is under 900 px", () => {
    const blocks = [...css.matchAll(/@container\s+pagecol\s*\(\s*max-width:\s*(\d+)px\s*\)\s*\{([\s\S]*?\})\s*\}/g)];
    const stacking = blocks.find(
      (b) => Number(b[1]) <= 899 && /\.recordcols\s*\{[^}]*grid-template-columns:\s*1fr\s*;?/.test(b[2]),
    );
    expect(stacking).toBeTruthy();
    expect(css).not.toMatch(/@media\s*\(\s*max-width:\s*1279px\s*\)\s*\{\s*\.withpanel\s+\.recordcols/);
  });

  // covers US3 scenarios 1 and 4: an email's buttons drop under the subject instead of spilling under the panel
  it("lets an email's top line wrap", () => {
    expect(rule(".eh")).toMatch(/flex-wrap:\s*wrap/);
    expect(rule(".eh > :first-child")).toMatch(/flex:\s*1 1 200px/);
  });
});
