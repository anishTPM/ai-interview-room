// The site owner's links in the credit line: their website, then LinkedIn. Either may be missing.

const shortUrl = (url) => url.replace(/^https?:\/\//, '').replace(/\/$/, '');

/** @param {{ owner: { name?: string, url?: string, linkedin?: string } }} props */
export default function OwnerLinks({ owner }) {
  const links = [];
  if (owner.url) links.push({ href: owner.url, text: shortUrl(owner.url), label: undefined });
  if (owner.linkedin) links.push({ href: owner.linkedin, text: 'LinkedIn', label: `${owner.name} on LinkedIn` });
  if (!links.length) return null;
  return (
    <span className="owner-links">
      {links.map((l, i) => (
        <span key={l.href}>
          {i > 0 && ' · '}
          <a href={l.href} target="_blank" rel="noreferrer" aria-label={l.label}>
            {l.text}
          </a>
        </span>
      ))}
    </span>
  );
}
