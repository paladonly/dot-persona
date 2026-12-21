const publications = ['1c.ru', '1c-dn.com', 'postgresql.org', 'rabbitmq.com', 'redis.io'];
const documentation = new Set([
  'docs.python.org',
  'peps.python.org',
  'www.python.org',
  'packaging.python.org',
  'docs.pytest.org',
  'datatracker.ietf.org',
  'www.rfc-editor.org',
  'docs.djangoproject.com',
  'fastapi.tiangolo.com',
  'learn.microsoft.com',
  'docs.aws.amazon.com',
  'developer.mozilla.org',
  'kafka.apache.org',
  'help.openai.com',
  'platform.openai.com',
  'developers.openai.com',
]);

export function permittedLink(url: URL, localOrigin: string) {
  if (url.username || url.password) return false;
  if (url.origin === localOrigin) {
    return url.pathname === '/capture.html' && !url.search && /^#[a-zA-Z0-9_-]+$/.test(url.hash);
  }
  if (url.protocol !== 'https:' || url.port) return false;
  if (url.hostname === 'github.com') {
    return (
      !url.search &&
      /^\/(?:Kelll31\/1C-Roadmap|yakimka\/python_interview_questions)\/blob\/[0-9a-f]{40}\/(?:08_Interview|questions)\.md$/.test(
        url.pathname,
      ) &&
      (!url.hash || /^#L[0-9]{1,6}$/.test(url.hash))
    );
  }
  return (
    documentation.has(url.hostname) ||
    publications.some((domain) => url.hostname === domain || url.hostname.endsWith(`.${domain}`))
  );
}
