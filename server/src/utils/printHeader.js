// The company block printed on documents (manifest, docket …): the details of the division's company from the Company
// Master (modules/company); an address, phone or GSTIN left blank there is taken from the head office's branch_master
// row (config.headOfficeBranch), as the prints did before the Company Master had them.
import { config } from '../config.js';
import { query } from '../db/index.js';
import { s } from './values.js';
import { companyForDivision } from '../modules/company/company.service.js';

export async function companyHeader(divCode) {
  const [c, [office]] = await Promise.all([
    companyForDivision(divCode),
    query(`select b.address, b.phone, b.Branch_Gstin_no, c.city_name
             from branch_master b left join city_master c on c.city_code = b.city_code where b.branch_code = @b`, { b: config.headOfficeBranch }),
  ]);
  const own = [c?.address, c?.city, [c?.state, c?.pinCode].filter(Boolean).join(' - ')].filter(Boolean);
  const gstin = (c?.gstin || s(office?.Branch_Gstin_no)).toUpperCase();
  return {
    name: c?.name ?? '',
    shortName: c?.shortName ?? '',
    address: own.length ? own.join(', ') : [s(office?.address), s(office?.city_name)].filter(Boolean).join(', '),
    phone: c?.phone || s(office?.phone),
    email: c?.email ?? '',
    website: c?.website ?? '',
    gstin,
    // a GSTIN carries the PAN in characters 3–12
    pan: c?.pan || (/^\d{2}[A-Z]{5}\d{4}[A-Z]/.test(gstin) ? gstin.slice(2, 12) : ''),
    cin: c?.cin ?? '',
    logoUrl: c?.logoUrl ?? '',
  };
}
