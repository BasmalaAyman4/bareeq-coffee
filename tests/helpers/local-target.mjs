export function localTestTarget(value) {
  if (!value)
    throw new Error(
      'Set TEST_SUPABASE_URL to an isolated local Supabase URL. Production tests are disabled.',
    );
  const url = new URL(value);
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== '/'
  ) {
    throw new Error(
      'HTTP integration tests only accept a loopback Supabase URL; hosted projects are forbidden.',
    );
  }
  return url.origin;
}
