// What the owner agrees to before any AI call. The audit refuses to call a provider without a matching,
// accepted consent, so it is a gate in the engine, not only a screen in the app.
export function describeConsent(settings, plan) {
  return {
    provider: settings.kind, model: settings.model, host: safeHost(settings.baseUrl),
    maxCalls: plan.maxCalls, estimatedCost: plan.estimatedCost, cap: plan.cap,
    sends: ['small cropped pictures of images and page areas (with form fields blanked)', 'the alt text of those images', 'short excerpts of visible page text (email addresses and phone numbers replaced)'],
    doesNotSend: ['cookies or logins', 'anything typed into a form', 'whole pages', 'results of other audits', 'your key (it is only used to sign the request)'],
  };
}
export const safeHost = (u) => { try { return new URL(u || 'https://api.anthropic.com').host; } catch { return ''; } };
export function consentOk(ai) {
  return !!(ai && ai.enabled && ai.consent && ai.consent.accepted === true
    && ai.consent.provider === ai.settings?.kind && ai.consent.model === ai.settings?.model);
}
