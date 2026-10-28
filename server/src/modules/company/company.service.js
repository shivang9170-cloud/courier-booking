// Company Master — the company's own details (CompanyMster): name, short name, address, phone, e-mail, website, GSTIN,
// PAN, CIN and the logo. They are shown wherever the app names the company: the menu header, the login screen and the
// prints (utils/printHeader.js). A division belongs to a company (DivisionMaster.CompanyCode = SlNo), so a user sees the
// company of the division they logged in to (companyForDivision). Columns: db/dev/50-company-master.sql.
import { query, sql } from '../../db/index.js';
import { badRequest, conflict, notFound } from '../../middleware/errors.js';
import { s, n } from '../../utils/values.js';

const COLS = `c.SlNo, c.CName, c.CCode, c.ShortName, c.Address, c.City, c.State, c.PinCode, c.Phone, c.Email, c.Website,
              c.GSTIN, c.PAN, c.CIN, c.Division, c.LogoType, c.LogoVersion, c.UpdatedBy, c.UpdatedDate`;
export const LOGO_MAX_BYTES = 500 * 1024;

/** Address of the logo image (public, so it also shows on the login screen); the version busts the browser cache. */
export const logoUrl = (id, type, version) => (s(type) ? `/api/company/${Number(id)}/logo?v=${n(version) || 1}` : '');

function shape(r, divisions = []) {
  return {
    id: Number(r.SlNo),
    name: s(r.CName),
    code: s(r.CCode),
    shortName: s(r.ShortName),
    address: s(r.Address),
    city: s(r.City),
    state: s(r.State),
    pinCode: s(r.PinCode),
    phone: s(r.Phone),
    email: s(r.Email),
    website: s(r.Website),
    gstin: s(r.GSTIN),
    pan: s(r.PAN),
    cin: s(r.CIN),
    logoUrl: logoUrl(r.SlNo, r.LogoType, r.LogoVersion),
    divisions,
    updatedBy: s(r.UpdatedBy),
    updatedDate: r.UpdatedDate ? new Date(r.UpdatedDate).toISOString() : '',
  };
}

async function divisionsByCompany() {
  const rows = await query('select rtrim(DivCode) as code, DivName as name, CompanyCode from DivisionMaster order by Id');
  const map = new Map();
  for (const r of rows) {
    const id = Number(s(r.CompanyCode));
    if (!map.has(id)) map.set(id, []);
    map.get(id).push({ code: s(r.code), name: s(r.name) });
  }
  return map;
}

export async function list() {
  const [rows, divs] = await Promise.all([query(`select ${COLS} from CompanyMster c order by c.SlNo`), divisionsByCompany()]);
  return rows.map((r) => shape(r, divs.get(Number(r.SlNo)) ?? []));
}

export async function get(id) {
  const [r] = await query(`select ${COLS} from CompanyMster c where c.SlNo = @id`, { id: Number(id) });
  if (!r) throw notFound('Company not found');
  return shape(r, (await divisionsByCompany()).get(Number(r.SlNo)) ?? []);
}

/** The company of a division: the one the division is linked to, else the one naming the division, else the first. */
export async function companyForDivision(divCode) {
  const [r] = await query(
    `select top 1 ${COLS} from CompanyMster c
      order by case when c.SlNo = (select top 1 try_cast(d.CompanyCode as int) from DivisionMaster d where d.DivCode = @d) then 0
                    when c.Division = @d then 1 else 2 end, c.SlNo`, { d: s(divCode) });
  return r ? shape(r) : null;
}

/** The logo bytes, or null. */
export async function logo(id) {
  const [r] = await query('select LogoData, LogoType from CompanyMster where SlNo = @id', { id: Number(id) || 0 });
  return r?.LogoData && s(r.LogoType) ? { data: r.LogoData, type: s(r.LogoType) } : null;
}

// the image type is read from the file's first bytes (the browser's own claim is not trusted); no SVG — it can carry script
function imageType(buf) {
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 6 && ['GIF87a', 'GIF89a'].includes(buf.subarray(0, 6).toString('latin1'))) return 'image/gif';
  if (buf.length > 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return '';
}

function decodeLogo(base64) {
  const buf = Buffer.from(String(base64).replace(/^data:[^,]*,/, ''), 'base64');
  if (!buf.length) throw badRequest('The logo file is empty', [{ path: 'logo', message: 'The logo file is empty' }]);
  if (buf.length > LOGO_MAX_BYTES) throw badRequest('The logo must be at most 500 KB', [{ path: 'logo', message: 'At most 500 KB' }]);
  const type = imageType(buf);
  if (!type) throw badRequest('The logo must be a PNG, JPG, WebP or GIF image', [{ path: 'logo', message: 'PNG, JPG, WebP or GIF only' }]);
  return { buf, type };
}

async function assertUnique(body, id) {
  const [byName] = await query('select top 1 SlNo from CompanyMster where upper(ltrim(rtrim(CName))) = @n and SlNo <> @id', { n: body.name.toUpperCase(), id: id ?? 0 });
  if (byName) throw conflict('A company with this name already exists');
  if (id == null) {
    const [byCode] = await query('select top 1 SlNo from CompanyMster where upper(ltrim(rtrim(CCode))) = @c', { c: body.code });
    if (byCode) throw conflict('This company code is already used');
  }
}

const fields = (b, user) => ({
  name: b.name, short: b.shortName, address: b.address, city: b.city, state: b.state, pin: b.pinCode, phone: b.phone,
  email: b.email, web: b.website, gstin: b.gstin, pan: b.pan || (b.gstin ? b.gstin.slice(2, 12) : ''), cin: b.cin, u: user.userId,
});
const binary = (buf) => ({ type: sql().VarBinary(sql().MAX), value: buf });

export async function create(body, user) {
  await assertUnique(body);
  const lg = body.logo ? decodeLogo(body.logo) : null;
  const [r] = await query(
    `insert into CompanyMster(CName, CCode, ShortName, Address, City, State, PinCode, Phone, Email, Website, GSTIN, PAN, CIN,
                              LogoData, LogoType, LogoVersion, UpdatedBy, UpdatedDate)
     output inserted.SlNo
     values (@name, @code, @short, @address, @city, @state, @pin, @phone, @email, @web, @gstin, @pan, @cin,
             @logo, @logoType, @logoVer, @u, getdate())`,
    { ...fields(body, user), code: body.code, logo: binary(lg?.buf ?? null), logoType: lg?.type ?? null, logoVer: lg ? 1 : null });
  return { message: `Company ${body.name} saved`, company: await get(r.SlNo) };
}

export async function update(id, body, user) {
  const current = await get(id);
  await assertUnique(body, current.id);
  const lg = body.logo ? decodeLogo(body.logo) : null;
  // logo: a new file replaces it, removeLogo clears it, neither keeps it
  const logoSql = lg ? ', LogoData = @logo, LogoType = @logoType, LogoVersion = isnull(LogoVersion, 0) + 1'
    : body.removeLogo ? ', LogoData = null, LogoType = null, LogoVersion = isnull(LogoVersion, 0) + 1' : '';
  await query(
    `update CompanyMster set CName = @name, ShortName = @short, Address = @address, City = @city, State = @state, PinCode = @pin,
            Phone = @phone, Email = @email, Website = @web, GSTIN = @gstin, PAN = @pan, CIN = @cin, UpdatedBy = @u, UpdatedDate = getdate()
            ${logoSql}
      where SlNo = @id`,
    { ...fields(body, user), id: current.id, ...(lg ? { logo: binary(lg.buf), logoType: lg.type } : {}) });
  return { message: `Company ${body.name} updated`, company: await get(current.id) };
}

export async function remove(id) {
  const c = await get(id);
  const checks = [
    ['select top 1 1 as x from DivisionMaster where try_cast(CompanyCode as int) = @id', 'a division belongs to it (Division Master)'],
    ['select top 1 1 as x from branch_master where ltrim(rtrim(company)) = @code', 'branches belong to it (Branch Master)'],
    ['select top 1 1 as x from Employee_Master where ltrim(rtrim(Company)) = @code', 'employees belong to it (Employee Master)'],
  ];
  for (const [q, why] of checks) {
    if ((await query(q, { id: c.id, code: c.code })).length) throw conflict(`Cannot delete ${c.name}: ${why}`);
  }
  if ((await query('select count(*) as k from CompanyMster'))[0].k <= 1) throw conflict('The last company cannot be deleted');
  await query('delete from CompanyMster where SlNo = @id', { id: c.id });
  return { message: `Company ${c.name} deleted` };
}
