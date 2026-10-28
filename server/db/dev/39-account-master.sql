-- Account Master (ledgers + account groups) — modern take on Accounts/LedgerBind_Add.aspx.
-- No new tables: it manages the existing tblAccountGroup / tblAccountLedger (06-challan.sql).
-- This file only wires the menu entry, and is written to be safe to re-run on an already-seeded dev DB.
-- 46-master-menus.sql later moves S075 (and its permissions) from M001 to the MASTER menu M008, so the checks look
-- for S075 under any menu — checking M001 only made a re-run fail (duplicate S075) and add the permission again.

if not exists (select 1 from SubMenu where SubMenuid = 'S075')
  insert into SubMenu(Menuid, SubMenuid, SubMenuName, SubMenuUrl, ActiveStatus, division)
  values ('M001', 'S075', 'Account Master', 'Accounts/LedgerBind_Add.aspx', 'Y', 'DIV1001,DIV1002,DIV1003');

if not exists (select 1 from Employee_Permission where Employeeid = 'EMP001' and Sub_Menuid = 'S075')
  insert into Employee_Permission(Employeeid, MainMenuid, Sub_Menuid, Sub_SubMenuid, ActiveStatus)
  values ('EMP001', 'M001', 'S075', null, 'Y');

-- earlier re-runs left the same EMP001 / S075 permission more than once: keep one
delete p from Employee_Permission p
 where p.Employeeid = 'EMP001' and p.Sub_Menuid = 'S075' and p.Sub_SubMenuid is null
   and exists (select 1 from Employee_Permission q where q.Employeeid = p.Employeeid and q.MainMenuid = p.MainMenuid
                 and q.Sub_Menuid = p.Sub_Menuid and q.Sub_SubMenuid is null and q.id < p.id);
GO
