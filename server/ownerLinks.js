// Checks for the owner's credit links, kept apart from config.js so they can be tested without loading .env.

/**
 * The owner's LinkedIn profile link, or '' when not set. Anything that is not an https linkedin.com
 * address stops the server, so a typo is caught at startup rather than shipped as a broken link.
 * @param {string | undefined} value
 * @returns {string}
 */
export function linkedinUrl(value) {
  const raw = (value || '').trim();
  if (!raw) return '';
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('OWNER_LINKEDIN is not a valid URL. Use the full profile link, e.g. https://www.linkedin.com/in/your-profile');
  }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== 'https:' || !(host === 'linkedin.com' || host.endsWith('.linkedin.com'))) {
    throw new Error('OWNER_LINKEDIN must be an https://www.linkedin.com/... address.');
  }
  return url.href;
}
