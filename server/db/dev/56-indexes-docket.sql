-- Indexes for the Docket pages (entry, view / edit, cancel, print, tracking, journey's docket part, next number).
-- Every one of these tables is read by docket number, which had no index: each look-up read the whole table and,
-- inside a save, locked it — five bookings at the same moment queued behind each other until they timed out.
-- Safe to run again: an index is made only when the table and columns exist and no index already starts with that
-- column (the live database may have its own). Built offline (SQL Express): the table is locked for the few seconds
-- it takes — on a live database apply it when nobody is booking.
set nocount on;
declare @ix table (tbl sysname, cols nvarchar(200), name sysname);
insert @ix values
  ('grn_master',             'docket_no',         'IX_grn_master_docket_no'),
  ('grn_docket_charge',      'Docket_No',         'IX_grn_docket_charge_Docket_No'),
  ('docket_other_charges',   'docket',            'IX_docket_other_charges_docket'),
  ('docket_invoice',         'docketNo',          'IX_docket_invoice_docketNo'),
  ('docket_insurance',       'docketNo',          'IX_docket_insurance_docketNo'),
  ('docket_dimension',       'docket_no',         'IX_docket_dimension_docket_no'),
  ('docket_charge_entry',    'Docket_No, IsTax',  'IX_docket_charge_entry_Docket_No'),
  ('docket_tracking',        'docket_no',         'IX_docket_tracking_docket_no'),
  ('docket_international',   'docket_no',         'IX_docket_international_docket_no'),
  ('docket_franchisee_comm', 'Docket_No',         'IX_docket_franchisee_comm_Docket_No');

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
