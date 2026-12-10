import { config } from '../core/config.ts';

/**
 * Provider-neutral optional LLM adapter.
 * Strictly disabled by default (LLM_ENABLED=false) and NEVER permitted
 * to decide rule outcomes, severities, costs, entity links, or reviewer decisions.
 */
export async function draftNeutralExplanationIfEnabled(verifiedEvidence: {
  rule_id: string;
  title: string;
  compared_values: Record<string, unknown>;
}): Promise<{ enabled: false; note: string } | { enabled: true; draft_text: string }> {
  if (!config.llmEnabled) {
    return {
      enabled: false,
      note: 'LLM wording drafts are disabled (LLM_ENABLED=false); deterministic explanation is used.',
    };
  }
  // Even if enabled, deterministic text remains canonical and external calls are gated
  return {
    enabled: true,
    draft_text: `Verify ${verifiedEvidence.rule_id}: ${verifiedEvidence.title} using the referenced source locators.`,
  };
}
