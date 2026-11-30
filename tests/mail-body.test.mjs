import test from "node:test";
import assert from "node:assert/strict";
import { bodyText } from "../src/lib/integrations/mail-body.ts";

const part = (text) => ({
  mimeType: "text/plain",
  body: { data: Buffer.from(text).toString("base64url") },
});
const noDownload = () => {
  throw Error("Unexpected attachment request");
};

test("keeps the end of long multilingual messages", async () => {
  const full = "Καλημέρα\n".repeat(900) + "Final instruction";
  assert.equal(await bodyText(part(full), noDownload), full);
});
test("prefers plain text and skips attached files", async () => {
  const payload = {
    mimeType: "multipart/mixed",
    parts: [
      {
        mimeType: "multipart/alternative",
        parts: [
          { mimeType: "text/html", body: { attachmentId: "html" } },
          part("Complete message"),
        ],
      },
      { ...part("Private attachment"), filename: "draft.txt" },
    ],
  };
  assert.equal(await bodyText(payload, noDownload), "Complete message");
});
test("reads externally stored text parts using their original charset", async () => {
  const payload = {
    mimeType: "text/plain",
    headers: [
      { name: "Content-Type", value: "text/plain; charset=iso-8859-1" },
    ],
    body: { attachmentId: "body" },
  };
  assert.equal(
    await bodyText(payload, async (id) => {
      assert.equal(id, "body");
      return Buffer.from([0x63, 0x61, 0x66, 0xe9]).toString("base64url");
    }),
    "café",
  );
});
