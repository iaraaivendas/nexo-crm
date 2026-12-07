import { expect, it } from "vitest";
import { APP_NAME } from "./index.ts";

it("nome do produto", () => {
  expect(APP_NAME).toBe("Nexo");
});
