// Called by the scoring API with the identity from the authenticated session.
export function readScore(
  subject: { role: "applicant" | "reviewer" },
  proposalId: string,
) {
  if (subject.role !== "reviewer") return new Response(null, { status: 403 });
  return Response.json({ proposalId, score: 84 });
}
