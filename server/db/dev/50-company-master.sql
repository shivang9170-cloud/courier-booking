-- Company Master (2026-10-19): the company's own details — name, short name, address, phone, e-mail, GSTIN, PAN, CIN,
-- logo — shown wherever the app names the company: the menu header, the login screen and the prints (docket, manifest,
-- bills). A division belongs to a company (DivisionMaster.CompanyCode = CompanyMster.SlNo), so each user sees the company
-- of the division they logged in to. Page: client/src/pages/masters/CompanyMasterPage.jsx; API: /api/company
-- (server/src/modules/company). Blank address / phone / GSTIN fall back to the head-office branch on the prints.
--
-- Adds the columns to CompanyMster and the menu item MASTER → "Company Master" (S000, listed first). Admin only: the API
-- refuses everybody else and nobody gets the menu right automatically. The menu work is in usp_ApplyCompanyMasterMenu,
-- run here and again at the end of 99-seed.sql (a fresh dev database seeds its menu after this file). Safe to re-run,
-- also on the live database; the API applies it by itself when it starts (server/src/db/upgrade.js).

if col_length('CompanyMster', 'ShortName') is null alter table CompanyMster add ShortName varchar(60) null;
if col_length('CompanyMster', 'Address') is null alter table CompanyMster add Address varchar(500) null;
if col_length('CompanyMster', 'City') is null alter table CompanyMster add City varchar(100) null;
if col_length('CompanyMster', 'State') is null alter table CompanyMster add State varchar(100) null;
if col_length('CompanyMster', 'PinCode') is null alter table CompanyMster add PinCode varchar(10) null;
if col_length('CompanyMster', 'Phone') is null alter table CompanyMster add Phone varchar(50) null;
if col_length('CompanyMster', 'Email') is null alter table CompanyMster add Email varchar(100) null;
if col_length('CompanyMster', 'Website') is null alter table CompanyMster add Website varchar(100) null;
if col_length('CompanyMster', 'GSTIN') is null alter table CompanyMster add GSTIN varchar(15) null;
if col_length('CompanyMster', 'PAN') is null alter table CompanyMster add PAN varchar(10) null;
if col_length('CompanyMster', 'CIN') is null alter table CompanyMster add CIN varchar(25) null;
-- the logo itself (PNG / JPEG / WebP / GIF, at most 500 KB); LogoVersion changes with every new logo (browser cache)
if col_length('CompanyMster', 'LogoData') is null alter table CompanyMster add LogoData varbinary(max) null;
if col_length('CompanyMster', 'LogoType') is null alter table CompanyMster add LogoType varchar(30) null;
if col_length('CompanyMster', 'LogoVersion') is null alter table CompanyMster add LogoVersion int null;
if col_length('CompanyMster', 'UpdatedBy') is null alter table CompanyMster add UpdatedBy varchar(50) null;
if col_length('CompanyMster', 'UpdatedDate') is null alter table CompanyMster add UpdatedDate datetime null;
GO

create or alter procedure usp_ApplyCompanyMasterMenu as
begin
  set nocount on;
  declare @url varchar(300) = 'Master/Company_Master.aspx';
  if exists (select 1 from SubMenu where SubMenuUrl = @url) return;
  if not exists (select 1 from MasterMenu where Menuid = 'M008') return;   -- 46-master-menus.sql makes the MASTER menu

  -- S000 sorts first in the menu (sub menus sort by their number); a database that already uses it gets a free S1xx
  declare @id varchar(10) = 'S000';
  if exists (select 1 from SubMenu where SubMenuid = @id)
  begin
    declare @k int = 124;
    while exists (select 1 from SubMenu where SubMenuid = 'S' + cast(@k as varchar(7))) set @k += 1;
    set @id = 'S' + cast(@k as varchar(7));
  end
  declare @divs varchar(500) = isnull((select string_agg(rtrim(DivCode), ',') from DivisionMaster), 'DIV1001,DIV1002,DIV1003');
  insert into SubMenu(Menuid, SubMenuid, SubMenuName, SubMenuUrl, ActiveStatus, division)
  values ('M008', @id, 'Company Master', @url, 'Y', @divs);
end
GO

exec usp_ApplyCompanyMasterMenu;
GO
