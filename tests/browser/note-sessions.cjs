const assert = require("node:assert/strict");
const test = require("node:test");
const { chromium } = require("playwright");

// Point only at a local LifeHub development server without auth configured.
const origin = new URL(process.env.LIFEHUB_TEST_URL || "http://127.0.0.1:3000").origin;
if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(origin).hostname)) {
  throw new Error("Run this against a loopback sample workspace only.");
}

test("new notes save only their own draft and pin choice", async (t) => {
  const browser = await chromium.launch({
    ...(process.env.CHROMIUM_PATH && { executablePath: process.env.CHROMIUM_PATH }),
  });
  t.after(() => browser.close());

  for (const [exit, pin] of [["Cancel", true], ["Save", false], ["Save", true]]) {
    await t.test(exit + (pin ? " pinned" : " unpinned"), async () => {
      const context = await browser.newContext({
        serviceWorkers: "block",
        ...(exit === "Save" && pin && { viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true }),
      });
      try {
        await context.route("**/*", (route) =>
          new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
        );
        const page = await context.newPage();
        await page.goto(origin + "/notes");
        await page.getByText("Sample workspace.", { exact: false }).first().waitFor();
        const open = page.getByRole("button", { name: "New note", exact: true });
        const title = page.getByPlaceholder("Title", { exact: true });
        const body = page.getByPlaceholder("Write your note", { exact: false });
        const tag = page.getByPlaceholder("#tag");
        const pinned = page.getByRole("checkbox", { name: "Pinned" });
        const dismiss = (how) => page.getByRole("button", {
          name: how === "Save" ? /^Save\s/ : "Cancel", exact: how !== "Save",
        }).click();
        const name = "Synthetic note " + exit;

        await open.click();
        await title.fill(name);
        await body.fill("Synthetic first draft.");
        await tag.fill("fixture");
        if (pin) await pinned.check();
        await dismiss(exit);
        await title.waitFor({ state: "hidden" });
        const tile = page.getByRole("button", { name: "Edit note: " + name, exact: true });
        if (exit === "Save") {
          await tile.waitFor();
          assert.equal(await tile.getByText("Pinned", { exact: true }).count(), Number(pin),
            "The saved note must reflect the selected pin.");
        }
        await open.click();

        assert.deepEqual(
          [await title.inputValue(), await body.inputValue(), await tag.inputValue(), await pinned.isChecked()],
          ["", "", "", false],
          "A fresh editor must not inherit another draft.",
        );
        await dismiss("Cancel");

        await page.reload();
        await open.waitFor();
        if (exit === "Cancel") {
          await page.getByRole("button", { name: /^Edit note:/ }).first().waitFor();
          assert.equal(await tile.count(), 0, "Cancel must not persist the draft.");
        } else {
          await tile.click();
          assert.equal(await body.inputValue(), "Synthetic first draft.");
          assert.equal(await tag.inputValue(), "fixture");
          assert.equal(await pinned.isChecked(), pin);
          await body.fill("Synthetic revised draft.");
          await pinned.setChecked(!pin);
          await dismiss("Save");
          await title.waitFor({ state: "hidden" });
          await page.reload();
          await tile.click();
          assert.equal(await body.inputValue(), "Synthetic revised draft.");
          assert.equal(await pinned.isChecked(), !pin);
        }
      } finally {
        await context.close();
      }
    });
  }
});
