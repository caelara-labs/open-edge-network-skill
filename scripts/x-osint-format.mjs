// Queue post for the Caelara Labs X release queue: one verified multi-vantage observation in the house format (parent,
// pillar and named surface first; the signature last). Pure and dependency-free, so every variant can be tested offline.
export const EDGE = 'https://edge.caelaralabs.com';
export const SIGNATURE = 'Powered by Caelara Labs';
export const QUEUE_MAX = 280; // raw characters: the queue counts every character, links included

const sameOf = (c = {}) => (c.cloaking === 'none' ? 'Same page for all' : c.cloaking === 'variant' ? 'Small differences by visitor' : 'Differs by visitor');
const certOf = (ct = {}) => (ct.ok === false ? null : ct.fresh ? 'new certificate' : 'certificate logged');
const mailOf = (dns = {}) => {
  const spf = dns.spf?.present, dmarc = dns.dmarc?.present;
  return spf && dmarc ? 'email protected' : spf || dmarc ? 'email partly protected' : 'no email protection';
};

// The longest form that fits: first without the vantage count, then with a shorter proof line. null when nothing fits.
export function composeQueuePost(target, obs, proofRoot) {
  const c = obs.consensus ?? {};
  const short = `${proofRoot.slice(0, 8)}…${proofRoot.slice(-4)}`;
  const facts = [sameOf(c), certOf(obs.ct), mailOf(obs.dns), obs.mutated ? 'changed since last check' : 'no change'].filter(Boolean).join(' · ');
  const n = c.answered ?? c.vantages;
  const where = Number.isInteger(n) && n > 0 ? [` from ${n} places`, ''] : [''];
  const proofs = [`Signed record ${short}, verifiable offline.`, `Record ${short}, verify offline.`];
  for (const proof of proofs) {
    for (const w of where) {
      const text = [`Caelara Labs · 02 Intelligence APIs: Open Edge Network checked ${target}${w}.`, facts, proof, EDGE, SIGNATURE].join('\n');
      if (text.length <= QUEUE_MAX) return { text, length: text.length };
    }
  }
  return null;
}
