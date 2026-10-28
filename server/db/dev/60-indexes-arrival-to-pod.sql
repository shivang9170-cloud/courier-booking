-- Indexes for Arrival, DRS, Delivery status, POD dispatch, POD courier (HO dispatch) and POD receive: each page's list
-- (branch + date), its own number, and the docket look-ups the pending lists, cancels and the journey make.
-- Same rules as 56-indexes-docket.sql: made only when the table and columns exist and no index already starts with
-- that column; built offline — on a live database apply it when nobody is working.
set nocount on;
declare @ix table (tbl sysname, cols nvarchar(200), name sysname);
insert @ix values
  -- Arrival (the number itself already has a unique index)
  ('Arrival_entry',                 'from_branch, Receive_Date', 'IX_Arrival_entry_branch_date'),
  ('Arrival_entry',                 'challan_no',                'IX_Arrival_entry_challan_no'),
  ('Arrival_Packg',                 'ArrivalNo',                 'IX_Arrival_Packg_ArrivalNo'),
  ('Arrival_Packg',                 'docket_no',                 'IX_Arrival_Packg_docket_no'),
  -- DRS (the number itself already has a unique index)
  ('drs_entry_details',             'from_branch, Drs_date',     'IX_drs_entry_details_branch_date'),
  ('drs_entry_details_grn',         'Drs_no',                    'IX_drs_entry_details_grn_Drs_no'),
  ('drs_entry_details_grn',         'docket_no',                 'IX_drs_entry_details_grn_docket_no'),
  -- Delivery status (also read by the manifest / DRS pending lists: "not delivered yet")
  ('delivery_status_entry_details', 'docket_no',                 'IX_delivery_status_entry_details_docket_no'),
  ('delivery_status_entry_details', 'drs_no',                    'IX_delivery_status_entry_details_drs_no'),
  ('delivery_status_entry_details', 'from_branch, rcv_date',     'IX_delivery_status_entry_details_branch_date'),
  ('delivery_status_entry_grn',     'docket_no',                 'IX_delivery_status_entry_grn_docket_no'),   -- skipped where docket_no is varchar(max)
  ('delivery_status_entry_grn',     'drs_no',                    'IX_delivery_status_entry_grn_drs_no'),
  -- POD dispatch (IOM)
  ('pod_dispatch',                  'docket_no',                 'IX_pod_dispatch_docket_no'),
  ('pod_dispatch',                  'IOM_number',                'IX_pod_dispatch_IOM_number'),
  ('pod_dispatch',                  'From_Branch, Iom_date',     'IX_pod_dispatch_branch_date'),
  ('pod_dispatch_image',            'IOM_number, docket_no',     'IX_pod_dispatch_image_IOM_docket'),
  ('grn_docket_charge',             'IOM_num',                   'IX_grn_docket_charge_IOM_num'),
  -- POD courier to HO (the document number itself already has a unique index) and POD receive
  ('POD_Dispatch_H',                'Branch_Code, Doc_Dt',       'IX_POD_Dispatch_H_branch_date'),
  ('POD_Dispatch_D',                'Doc_No',                    'IX_POD_Dispatch_D_Doc_No'),
  ('POD_Dispatch_D',                'IOM_No',                    'IX_POD_Dispatch_D_IOM_No'),
  ('pod_received',                  'docket_no',                 'IX_pod_received_docket_no'),
  ('pod_received',                  'Doc_No',                    'IX_pod_received_Doc_No'),
  ('pod_received',                  'IOM_number',                'IX_pod_received_IOM_number');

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
