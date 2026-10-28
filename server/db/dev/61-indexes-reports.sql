-- Indexes for the Reports (REPORT menu, reports.service.js / defs): most reports take a period (from / to) and, at head
-- office, every branch — so the (branch, date) indexes of 56-60 do not help them; these start with the date. The
-- billing reports also read bills by date / client / branch and a bill's dockets and receipts.
-- Same rules as 56-indexes-docket.sql: made only when the table and columns exist, the columns can be indexed and no
-- index already starts with that column; built offline — on a live database apply it when nobody is working.
set nocount on;
declare @ix table (tbl sysname, cols nvarchar(200), name sysname);
insert @ix values
  -- the period of each operation (all-branch reports)
  ('grn_master',                    'booking_date',              'IX_grn_master_booking_date'),
  ('Pick_up_entry',                 'pickup_date',               'IX_Pick_up_entry_pickup_date'),
  ('mainfest_entry',                'mainfest_date',             'IX_mainfest_entry_mainfest_date'),
  ('dispatch_master',               'challan_date',              'IX_dispatch_master_challan_date'),
  ('Arrival_entry',                 'Receive_Date',              'IX_Arrival_entry_Receive_Date'),
  ('drs_entry_details',             'Drs_date',                  'IX_drs_entry_details_Drs_date'),
  ('delivery_status_entry_details', 'rcv_date',                  'IX_delivery_status_entry_details_rcv_date'),
  ('pod_dispatch',                  'Iom_date',                  'IX_pod_dispatch_Iom_date'),
  -- bills, their dockets and their receipts (the bill number itself already has a unique index)
  ('client_bill',                   'bill_date',                 'IX_client_bill_bill_date'),
  ('client_bill',                   'client_code, bill_date',    'IX_client_bill_client_date'),
  ('client_bill',                   'origin_branch, bill_date',  'IX_client_bill_branch_date'),
  ('client_bill_charge_details',    'bill_no',                   'IX_client_bill_charge_details_bill_no'),
  ('client_bill_charge_details',    'docket_no',                 'IX_client_bill_charge_details_docket_no'),
  ('Bill_Receive',                  'Receive_Date',              'IX_Bill_Receive_Receive_Date'),
  ('Bill_Receive_Details',          'Bill_no',                   'IX_Bill_Receive_Details_Bill_no'),
  ('Bill_Receive_Details',          'BR_No',                     'IX_Bill_Receive_Details_BR_No');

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
