/** Tag oculta que a IA usa para pedir transferência para a equipe humana (puro). */
export function extractHandoffTag(reply: string): { handoff: boolean; text: string } {
  const handoff = /\[\[HANDOFF\]\]/i.test(reply);
  return { handoff, text: handoff ? reply.replace(/\s*\[\[HANDOFF\]\]\s*/gi, " ").trim() : reply };
}
