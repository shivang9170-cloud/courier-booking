-- Docket Excel Upload (2026-10-16): menu item OPERATION → Docket → "Docket Excel Upload", listed above Docket Entry.
-- Page: client/src/pages/docket/DocketUploadPage.jsx; API: /api/dockets/upload/* (server/src/modules/docket/upload.service.js).
-- Admin sees it always; other users need the access right (User Access Rights), which the API checks too — nobody gets
-- it automatically. The work is in usp_ApplyDocketUploadMenu, run here and again at the end of 99-seed.sql (a fresh dev
-- database seeds its menu after this file). Safe to re-run, also on the live database.

create or alter procedure usp_ApplyDocketUploadMenu as
begin
  set nocount on;
  declare @url varchar(300) = 'Operation/Docket_Excel_Upload.aspx';
  if exists (select 1 from Sub_SubMenu where SubMenuUrl = @url) return;

  -- under the same menu as Docket Entry
  declare @menu varchar(10), @sub varchar(10), @div varchar(200);
  select top 1 @menu = Menuid, @sub = SubMenuid, @div = division from Sub_SubMenu
   where SubMenuUrl = 'Operation/GrnEntry.aspx?x=0' order by SubSubMenuId;
  if @sub is null return;

  -- SS00 sorts before Docket Entry (SS01); a database that already uses SS00 gets a free id instead
  declare @id varchar(10) = 'SS00';
  if exists (select 1 from Sub_SubMenu where SubSubMenuId = @id)
  begin
    declare @k int = 1;
    while exists (select 1 from Sub_SubMenu where SubSubMenuId = 'SSU' + cast(@k as varchar(7))) set @k += 1;
    set @id = 'SSU' + cast(@k as varchar(7));
  end
  insert into Sub_SubMenu(SubSubMenuId, Menuid, SubMenuid, SubMenuName, SubMenuUrl, ActiveStatus, division)
  values (@id, @menu, @sub, 'Docket Excel Upload', @url, 'Y', isnull(@div, 'DIV1001,DIV1002,DIV1003'));
end
GO

exec usp_ApplyDocketUploadMenu;
GO
