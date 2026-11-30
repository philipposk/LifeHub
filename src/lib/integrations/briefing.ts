import { z } from "zod";

export const proposalSchema = z.object({
  kind: z.enum(["task", "review", "information"]),
  action: z.string().trim().min(1).max(280),
  evidence: z.string().trim().min(1).max(400),
  due: z.string().date().nullable(),
  areaId: z.string().nullable(),
  taskId: z.string().nullable(),
});
export type Proposal = z.infer<typeof proposalSchema>;
export const contextSchema = z.object({
  subject: z.string().max(500),
  from: z.string().max(320),
  received: z.string().date(),
  excerpt: z.string().min(1).max(6500),
  areas: z
    .array(z.object({ id: z.string().max(160), name: z.string().max(200) }))
    .max(50),
  tasks: z
    .array(z.object({ id: z.string().max(160), text: z.string().max(350) }))
    .max(30),
});

export function validateProposal(
  raw: unknown,
  context: z.infer<typeof contextSchema>,
): Proposal {
  const p = proposalSchema.parse(raw);
  if (p.taskId && !context.tasks.some((t) => t.id === p.taskId))
    throw Error("Unknown task");
  if (p.areaId && !context.areas.some((a) => a.id === p.areaId))
    throw Error("Unknown project");
  if (
    !context.excerpt.includes(p.evidence) &&
    !context.subject.includes(p.evidence)
  ) {
    throw Error("Missing source evidence");
  }
  const explicitDeadline =
    p.kind === "task" &&
    /\b(?:by|due(?: on)?)\s+(?:today|tomorrow|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i.test(
      p.evidence,
    );
  if ((!p.due && explicitDeadline) || (p.due && !p.evidence.includes(p.due))) {
    const sourceDay = new Date(context.received + "T12:00:00Z");
    const weekdays = [
      "sunday",
      "monday",
      "tuesday",
      "wednesday",
      "thursday",
      "friday",
      "saturday",
    ];
    const terms = p.evidence
      .toLowerCase()
      .match(
        /\b(today|tomorrow|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/g,
      );
    if (terms?.length === 1 && !/\b(last|next|previous)\b/i.test(p.evidence)) {
      const term = terms[0];
      const offset =
        term === "today"
          ? 0
          : term === "tomorrow"
            ? 1
            : (weekdays.indexOf(term) - sourceDay.getUTCDay() + 7) % 7;
      sourceDay.setUTCDate(sourceDay.getUTCDate() + offset);
      p.due = sourceDay.toISOString().slice(0, 10);
    } else {
      p.kind = "review";
      p.due = null;
    }
  }
  return p;
}
