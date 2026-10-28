// The company (Company Master) on the bill prints: <CompanyTitle> is its logo and name as the print's heading,
// <CompanyName> its name in text ("For …"). Both fall back to what the print showed before (the branch name) when no
// company is set up.
import { useCompany } from './useCompany.js';

export function CompanyTitle({ as: Heading = 'h2', fallback = '', style }) {
  const company = useCompany();
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
      {company?.logoUrl && <img src={company.logoUrl} alt="" style={{ maxHeight: 54, maxWidth: 160, objectFit: 'contain' }} />}
      <div>
        <Heading style={{ margin: 0, ...style }}>{company?.name || fallback}</Heading>
        {(company?.pan || company?.cin) && (
          <div style={{ fontSize: '0.9em' }}>{[company.pan && `PAN ${company.pan}`, company.cin && `CIN ${company.cin}`].filter(Boolean).join(' · ')}</div>
        )}
      </div>
    </div>
  );
}

export function CompanyName({ fallback = '' }) {
  const company = useCompany();
  return company?.name || fallback;
}
