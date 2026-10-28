-- Indexes for the Pickup pages (entry, list / search, cancel, the automatic pickup of a booked docket, journey).
--   Pick_up_entry (from_branch, pickup_date): the list and the automatic pickup look a branch's pickups of a date up;
--     the automatic pickup locks what it reads (updlock, holdlock) so two bookings share one pickup — without this
--     index the lock covered the whole table and every other booking's pickup step queued behind it
--   Pick_Up_grn (Pickup_no) / (docket_no): a pickup's dockets; the pickup a docket is on
--   grn_master (origin_branch, booking_date): the dockets of a branch still waiting for a pickup (and later a manifest)
-- Same rules as 56-indexes-docket.sql: made only when the table and columns exist and no index already starts with
-- that column; built offline — on a live database apply it when nobody is working.
set nocount on;
declare @ix table (tbl sysname, cols nvarchar(200), name sysname);
insert @ix values
  ('Pick_up_entry', 'from_branch, pickup_date',   'IX_Pick_up_entry_branch_date'),
  ('Pick_Up_grn',   'Pickup_no',                  'IX_Pick_Up_grn_Pickup_no'),
  ('Pick_Up_grn',   'docket_no',                  'IX_Pick_Up_grn_docket_no'),
  ('grn_master',    'origin_branch, booking_date', 'IX_grn_master_branch_date');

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
