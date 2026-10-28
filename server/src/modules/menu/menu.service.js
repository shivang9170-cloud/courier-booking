// Port of IOS.master.cs#bindNavigationLink (sidebar menu), MainDashboard.aspx.cs
// (module tiles) and User/UserAccessRights.aspx.cs (permission editor).
//
// Menu data model (unchanged):
//   MasterMenu(Menuid 'M001', MenuName, MenuUrl, ActiveStatus)
//   SubMenu(Menuid, SubMenuid 'S001', SubMenuName, SubMenuUrl, ActiveStatus, division)
//   Sub_SubMenu(SubSubMenuId, Menuid, SubMenuid, SubMenuName, SubMenuUrl, ActiveStatus, division)
//   Employee_Permission(Employeeid, MainMenuid, Sub_Menuid, Sub_SubMenuid, ActiveStatus)
//   Client_Permission(ClientId, ...)
// A franchisee login gets the same fixed menu as every other franchisee (franchiseeMenu.js), not Franchisee_Permission.

import { query } from '../../db/index.js';
import { FRANCHISEE_MENU, menuUrlKey } from './franchiseeMenu.js';

// Server-side constants only — never built from input.
const PERMISSION_SOURCE = {
  employee: { table: 'Employee_Permission', key: 'Employeeid', subSubDivision: 'sub.division' },
  client: { table: 'Client_Permission', key: 'ClientId', subSubDivision: 'sm.division' },
};

// by number, except MASTER (M008, db/dev/46-master-menus.sql) which sits right after GENERAL MASTER (M001)
const ORDER_MAIN = "case mm.Menuid when 'M008' then 1.5 when 'M010' then 1.9 else cast(replace(mm.Menuid,'M','') as decimal(9,2)) end";   // M010 COURIER before M002 OPERATION

function buildTree(mains, subs, subSubs) {
  const trim = (v) => (v == null ? '' : String(v).trim());
  const bySub = new Map();
  for (const s of subSubs) {
    const key = `${trim(s.Menuid)}|${trim(s.SubMenuid)}`;
    if (!bySub.has(key)) bySub.set(key, []);
    bySub.get(key).push({ id: trim(s.SubSubMenuId), name: trim(s.SubMenuName), url: trim(s.SubMenuUrl) });
  }
  const byMain = new Map();
  for (const s of subs) {
    const mid = trim(s.Menuid);
    if (!byMain.has(mid)) byMain.set(mid, []);
    const node = { id: trim(s.SubMenuid), name: trim(s.SubMenuName), url: trim(s.SubMenuUrl) };
    const children = bySub.get(`${mid}|${node.id}`);
    if (children?.length) node.children = children;
    byMain.get(mid).push(node);
  }
  return mains.map((m) => ({
    id: trim(m.Menuid),
    name: trim(m.MenuName),
    url: trim(m.MenuUrl),
    children: byMain.get(trim(m.Menuid)) ?? [],
  }));
}

/** Every active menu row of the division: [mains, subs, subSubs] */
function allMenuRows(div) {
  return Promise.all([
    query(`select mm.Menuid, mm.MenuName, mm.MenuUrl from MasterMenu mm
            where mm.ActiveStatus='Y' order by ${ORDER_MAIN}`),
    query(`select Menuid, SubMenuid, SubMenuName, SubMenuUrl from SubMenu
            where ActiveStatus='Y' and division like @div
            order by cast(replace(SubMenuid,'S','') as int)`, { div }),
    query(`select SubSubMenuId, Menuid, SubMenuid, SubMenuName, SubMenuUrl from Sub_SubMenu
            where ActiveStatus='Y' and division like @div order by SubSubMenuId`, { div }),
  ]);
}

/** The fixed franchisee menu (franchiseeMenu.js): the listed items and their parents. */
async function franchiseeMenu(div) {
  const [mains, subs, subSubs] = await allMenuRows(div);
  const wanted = new Set(FRANCHISEE_MENU.map(menuUrlKey));
  const id = (v) => String(v ?? '').trim();
  const items = subSubs.filter((s) => wanted.has(menuUrlKey(s.SubMenuUrl)));
  const parents = new Set(items.map((s) => `${id(s.Menuid)}|${id(s.SubMenuid)}`));
  const menuSubs = subs.filter((s) => wanted.has(menuUrlKey(s.SubMenuUrl)) || parents.has(`${id(s.Menuid)}|${id(s.SubMenuid)}`));
  return buildTree(mains, menuSubs, items).filter((m) => m.children.length);
}

/** Sidebar menu for the logged-in user, filtered by role, permissions and division. */
export async function getMenuForUser(user) {
  const div = `%${user.divCode}%`;

  if (user.role === 'admin') {
    const [mains, subs, subSubs] = await allMenuRows(div);
    return buildTree(mains, subs, subSubs);
  }
  if (user.role === 'franchisee') return franchiseeMenu(div);

  const src = PERMISSION_SOURCE[user.role];
  if (!src) return [];
  const uid = user.userId;
  const [mains, subs, subSubs] = await Promise.all([
    query(`select mm.Menuid, mm.MenuName, mm.MenuUrl from MasterMenu mm
            where mm.ActiveStatus='Y'
              and mm.Menuid in (select distinct MainMenuid from ${src.table} where ${src.key} = @uid)
            order by ${ORDER_MAIN}`, { uid }),
    query(`select distinct ep.MainMenuid as Menuid, sm.SubMenuid, sm.SubMenuName, sm.SubMenuUrl
             from ${src.table} ep inner join SubMenu sm on sm.SubMenuid = ep.Sub_Menuid
            where sm.ActiveStatus='Y' and ep.${src.key} = @uid and sm.division like @div`, { uid, div }),
    query(`select distinct ep.MainMenuid as Menuid, sm.SubMenuid, sub.SubSubMenuId,
                  sub.SubMenuName, sub.SubMenuUrl
             from ${src.table} ep
             inner join SubMenu sm on ep.Sub_Menuid = sm.SubMenuid
             inner join Sub_SubMenu sub on ep.Sub_SubMenuid = sub.SubSubMenuId
            where ep.${src.key} = @uid and sub.ActiveStatus='Y' and ${src.subSubDivision} like @div`, { uid, div }),
  ]);
  const num = (id) => Number(String(id).replace(/\D/g, '')) || 0;
  subs.sort((a, b) => num(a.SubMenuid) - num(b.SubMenuid));
  // same order as the admin menu (by id): e.g. Docket Excel Upload (SS00) above Docket Entry (SS01)
  subSubs.sort((a, b) => String(a.SubSubMenuId).trim().localeCompare(String(b.SubSubMenuId).trim()));
  return buildTree(mains, subs, subSubs);
}

/** Module tiles on MainDashboard.aspx: TMS, HRM, CASH MANAGEMENT, ADMIN, MARKETING. */
