// How the app talks to Postgres.
// 1. An explicit sslmode in the connection string wins: disable/allow means plain, require/prefer means TLS
//    without pinning the certificate, verify-ca/verify-full means TLS and check the chain.
// 2. Without one, a hostname that cannot be a public address is plain: loopback, or a single label such as
//    the compose service name "db" (which only resolves inside the compose network). Anything with a dot is
//    treated as a hosted database (Neon and friends) and gets TLS.
const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '0.0.0.0']);

export const isLoopback = (host) => LOOPBACK.has(String(host || '').toLowerCase());

export const isInternal = (host) => {
  const h = String(host || '').toLowerCase();
  return isLoopback(h) || (h.length > 0 && !h.includes('.') && !h.includes(':'));
};

export function sslFor(host, mode) {
  const m = String(mode || '').toLowerCase();
  if (m === 'disable' || m === 'allow') return false;
  if (m === 'require' || m === 'prefer') return { rejectUnauthorized: false };
  if (m === 'verify-ca' || m === 'verify-full') return { rejectUnauthorized: true };
  return isInternal(host) ? false : { rejectUnauthorized: false };
}
