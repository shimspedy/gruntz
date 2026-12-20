import { allowed, fail, type Fields, record, respond } from './http.ts';
import { buildPromptParts } from '../../../studio/api/coach/core/prompt.js';
import { SCHEMAS } from '../../../studio/api/coach/core/schemas.js';
import { openaiSpec } from '../../../studio/api/coach/core/adapters/openai.js';
import { inferNutrition, inputFor } from './nutrition-ai.js';

const model = 'gpt-5.4-mini';
const base = 'https://api.openai.com';
type Dependencies = {
  apiKey: string;
  reserve: (uid: string, feature: 'coach' | 'nutrition') => Promise<boolean>;
  transport: typeof fetch;
};
function coachBody(data: Fields) {
  const { kind, payload, repair } = data;
  if (
    !allowed(data, ['kind', 'payload', 'repair', 'consent']) || typeof kind !== 'string' ||
    !['ask', 'review', 'debrief', 'create', 'adapt'].includes(kind) || !record(payload) ||
    payload.task !== kind || payload.coach_contract !== 1 || !record(payload.meta) ||
    !payload.meta.profile || payload.meta.web || JSON.stringify(payload).length > 384 * 1024
  ) return null;
  if (
    repair != null && (!record(repair) || !allowed(repair, ['previous', 'errors']) ||
      typeof repair.previous !== 'string' || repair.previous.length > 100000 ||
      !Array.isArray(repair.errors) || repair.errors.length > 80 ||
      repair.errors.some((e) => typeof e !== 'string' || e.length > 1000))
  ) return null;
  const parts = buildPromptParts(kind, payload, repair);
  const schema = SCHEMAS[parts.task as keyof typeof SCHEMAS];
  return {
    ...openaiSpec.body({
      model,
      base,
      prompt: parts.user,
      system: parts.system +
        '\nFor Gruntz, use the fitness goal, test date and performance data the athlete supplies. ' +
        'Prioritize the limiting fitness event, recovery between hard days, and a manageable taper. ' +
        'Do not infer branch, role or service status. Do not invent official standards or pass/fail scores. ' +
        'Keep advice limited to physical fitness.',
      schema,
      maxTokens: kind === 'create' ? 12000 : 5000,
    }),
    store: false,
  };
}

async function runCoach(body: Fields, deps: Dependencies) {
  const reply = await deps.transport(base + '/v1/chat/completions', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(100000),
    headers: { Authorization: 'Bearer ' + deps.apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!reply.ok) {
    // Only the HTTP status goes to operational logs. Provider errors can echo
    // credential fragments or data from the user's question.
    console.warn('Gruntz Coach provider status', reply.status);
    await reply.body?.cancel();
    return null;
  }
  const parsed = openaiSpec.readText(await reply.json());
  if (!('text' in parsed)) return null;
  const { text, truncated } = parsed;
  if (!text?.trim() || truncated || text.length > 100000) return null;
  return { text };
}

export async function coach(uid: string, data: Fields, deps: Dependencies) {
  if (!deps.apiKey) return fail(503, 'unavailable');
  const meal = data.feature === 'nutrition';
  if (meal && (!allowed(data, ['feature', 'input']) || !record(data.input))) {
    return fail(400, 'invalid_request');
  }
  if ((meal ? (data.input as Fields).consent : data.consent) !== true) return fail(403, 'consent_required');
  const body = meal ? null : coachBody(data);
  if (meal) {
    try {
      inputFor(data.input);
    } catch {
      return fail(400, 'invalid_request');
    }
  } else if (!body) return fail(400, 'invalid_request');
  if (!await deps.reserve(uid, meal ? 'nutrition' : 'coach')) return fail(429, 'rate_limited');
  if (meal) {
    const result = await inferNutrition(
      { nutrition: model, base, key: deps.apiKey },
      data.input,
      deps.transport,
    );
    return respond(200, { result });
  }
  const result = await runCoach(body!, deps);
  return result ? respond(200, result) : fail(502, 'unavailable');
}
