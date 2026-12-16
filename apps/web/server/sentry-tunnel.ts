/**
 * Where to forward a Sentry envelope: the ingest URL of the configured DSN, or null when the
 * envelope names another DSN (or none). The envelope header is the first line, JSON with `dsn`.
 */
export function sentryTunnelTarget(envelope: string, configuredDsn: string): string | null {
  let configured: URL;
  try {
    configured = new URL(configuredDsn);
  } catch {
    return null;
  }
  const newline = envelope.indexOf('\n');
  const firstLine = newline === -1 ? envelope : envelope.slice(0, newline);
  let header: { dsn?: unknown };
  try {
    header = JSON.parse(firstLine) as { dsn?: unknown };
  } catch {
    return null;
  }
  if (typeof header.dsn !== 'string') return null;
  let dsn: URL;
  try {
    dsn = new URL(header.dsn);
  } catch {
    return null;
  }
  const project = configured.pathname.replace(/^\//, '');
  if (
    dsn.host !== configured.host ||
    dsn.protocol !== configured.protocol ||
    dsn.pathname.replace(/^\//, '') !== project ||
    !/^\d+$/.test(project)
  )
    return null;
  return `${configured.protocol}//${configured.host}/api/${project}/envelope/`;
}
