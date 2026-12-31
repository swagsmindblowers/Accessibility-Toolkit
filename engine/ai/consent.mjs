// What the owner agrees to before any AI call. The audit refuses to call a provider without a matching,
// accepted consent, so it is a gate in the engine, not only a screen in the app.
export function describeConsent(settings, plan) {
  if (settings.local) {
    return {
      local: true, provider: settings.kind, model: settings.model, host: 'this computer', maxCalls: plan.maxCalls, estimatedCost: 0, cap: null, costKnown: true,
      sends: ['small cropped pictures of images and page areas (with form fields blanked)', 'the alt text of those images', 'short excerpts of visible page text (email addresses and phone numbers replaced)'],
      sendsTo: 'These go only to the AI model running on this computer, through Ollama. Nothing is sent over the internet by this app for this step.',
      doesNotSend: ['cookies or logins', 'anything typed into a form', 'whole pages', 'results of other audits'],
    };
  }
  return {
    local: false, provider: settings.kind, service: settings.service || null, model: settings.model, host: safeHost(settings.baseUrl),
    maxCalls: plan.maxCalls, estimatedCost: plan.estimatedCost, cap: plan.cap, costKnown: settings.costKnown !== false,
    sends: ['small cropped pictures of images and page areas (with form fields blanked)', 'the alt text of those images', 'short excerpts of visible page text (email addresses and phone numbers replaced)'],
    sendsTo: `These are sent over the internet to ${safeHost(settings.baseUrl)}, the company running the AI service you chose.`,
    doesNotSend: ['cookies or logins', 'anything typed into a form', 'whole pages', 'results of other audits', 'your key (it is only used to sign the request)'],
  };
}
export const safeHost = (u) => { try { return new URL(u || 'https://api.anthropic.com').host; } catch { return ''; } };
export function consentOk(ai) {
  return !!(ai && ai.enabled && ai.consent && ai.consent.accepted === true
    && ai.consent.provider === ai.settings?.kind && ai.consent.model === ai.settings?.model);
}
