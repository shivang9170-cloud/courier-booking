-- Indexes for the Challan pages (entry, list / view / cancel, print, the truck check, journey's challan part).
--   dispatch_master (challan_no): one challan (view, print, cancel, the save's "already exists" check)
--   dispatch_master (from_branch, challan_date): the list
--   dispatch_master (truck_no): "this truck is still on a challan that has not arrived"
--   tblAccountTrasaction (VoucherNo): the challan's truck-hire voucher (posted on save, cancelled with the challan);
--     the voucher pages look vouchers up the same way
-- dispatch_master.manifest_no holds a comma list searched with like '%,…,%' — no index can help that one.
-- Same rules as 56-indexes-docket.sql: made only when the table and columns exist and no index already starts with
-- that column; built offline — on a live database apply it when nobody is working.
set nocount on;
declare @ix table (tbl sysname, cols nvarchar(200), name sysname);
insert @ix values
  ('dispatch_master',      'challan_no',                'IX_dispatch_master_challan_no'),
  ('dispatch_master',      'from_branch, challan_date', 'IX_dispatch_master_branch_date'),
  ('dispatch_master',      'truck_no',                  'IX_dispatch_master_truck_no'),
  ('tblAccountTrasaction', 'VoucherNo',                 'IX_tblAccountTrasaction_VoucherNo');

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
