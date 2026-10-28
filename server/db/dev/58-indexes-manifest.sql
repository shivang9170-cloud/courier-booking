-- Indexes for the Manifest pages (entry, list / view / cancel, print, loading sheet, journey's manifest part).
--   Manifest_grn (Manifest_no) / (docket_no) / (challan_no): a manifest's dockets; the manifests a docket is on; the
--     manifest rows a challan dispatches or cancels
--   mainfest_entry (from_branch, mainfest_date): the list, and the pending manifests on Challan entry
--   mainfest_entry (challan_no): the manifests of a challan (challan cancel, arrival)
--   Loading_Sheet_Details (Ls_no) / (docket_no): a loading sheet's dockets (manifest from a loading sheet)
-- The bag tables (tblManifestBag / tblManifestBagDocket) were indexed when they were made (48-manifest-bags.sql).
-- Same rules as 56-indexes-docket.sql: made only when the table and columns exist and no index already starts with
-- that column; built offline — on a live database apply it when nobody is working.
set nocount on;
declare @ix table (tbl sysname, cols nvarchar(200), name sysname);
insert @ix values
  ('Manifest_grn',          'Manifest_no',                'IX_Manifest_grn_Manifest_no'),
  ('Manifest_grn',          'docket_no',                  'IX_Manifest_grn_docket_no'),
  ('Manifest_grn',          'challan_no',                 'IX_Manifest_grn_challan_no'),
  ('mainfest_entry',        'from_branch, mainfest_date', 'IX_mainfest_entry_branch_date'),
  ('mainfest_entry',        'challan_no',                 'IX_mainfest_entry_challan_no'),
  ('Loading_Sheet_Details', 'Ls_no',                      'IX_Loading_Sheet_Details_Ls_no'),
  ('Loading_Sheet_Details', 'docket_no',                  'IX_Loading_Sheet_Details_docket_no');

declare @tbl sysname, @cols nvarchar(200), @name sysname, @first sysname, @sql nvarchar(max);
declare c cursor local fast_forward for select tbl, cols, name from @ix;
open c;
fetch next from c into @tbl, @cols, @name;
while @@fetch_status = 0
begin
  set @first = ltrim(rtrim(left(@cols, charindex(',', @cols + ',') - 1)));
  if object_id(@tbl, 'U') is not null
     and not exists (select 1 from string_split(@cols, ',') s where col_length(@tbl, ltrim(rtrim(s.value))) is null)
     and not exists (select 1 from string_split(@cols, ',') s join sys.columns cc on cc.object_id = object_id(@tbl) and cc.name = ltrim(rtrim(s.value))
                      where cc.max_length = -1 or type_name(cc.system_type_id) in ('text', 'ntext', 'image', 'xml'))   -- (max) / text: not indexable
     and not exists (select 1 from sys.index_columns ic join sys.columns cc on cc.object_id = ic.object_id and cc.column_id = ic.column_id
                      where ic.object_id = object_id(@tbl) and ic.key_ordinal = 1 and cc.name = @first)
  begin
    set @sql = N'create index ' + quotename(@name) + N' on ' + quotename(@tbl) + N' (' + @cols + N')';
    exec sp_executesql @sql;
  end
  fetch next from c into @tbl, @cols, @name;
end
close c; deallocate c;
