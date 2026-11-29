import test from "node:test";
import assert from "node:assert/strict";
import { validateProposal } from "../src/lib/integrations/briefing.ts";

const context = {
  subject: "Figures",
  from: "Jaime",
  received: "2026-11-30",
  excerpt: "Revise the figures by Friday",
  areas: [],
  tasks: [],
};
const proposal = {
  kind: "task",
  action: "Revise figures",
  evidence: context.excerpt,
  due: "2026-12-02",
  taskId: null,
  areaId: null,
};
test("Friday deadlines use the received date, even when the model miscalculates", () => {
  assert.equal(validateProposal(proposal, context).due, "2026-12-04");
});
test("source evidence and proposed IDs must exist", () => {
  for (const patch of [
    { evidence: "fabricated" },
    { areaId: "unknown" },
    { taskId: "unknown" },
  ])
    assert.throws(() => validateProposal({ ...proposal, ...patch }, context));
});
test("unverifiable dates stay open for review", () => {
  const result = validateProposal(
    { ...proposal, evidence: "Revise the figures" },
    context,
  );
  assert.equal(result.due, null);
  assert.equal(result.kind, "review");
});
