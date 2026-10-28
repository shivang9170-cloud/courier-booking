-- Reports (2026-10-19, more on 2026-10-21): the REPORT menu (M003) for the report module — server/src/modules/reports,
-- page client/src/pages/reports. The list comes from shared/reportCatalog.js (the URLs below are its "page" values):
--   S200        All Reports — the page listing every report the user may open, by category
--   S201..S206  one sub menu per category (Booking, Operations, Delivery & POD, Billing & Accounts, Vendor & Franchisee,
--               Admin), each with its reports as items SR101.. ; Docket Booking Register stays S020
-- An employee may open a report only with the access right to its menu item (the API checks it too). Employees who could
-- open the Docket Booking Register (S020) get each batch of new reports once — an administrator can then take them away
-- in User Access Rights; they are not given back. Batch 1: the first 41 reports; batch 2: the 15 added on 2026-10-21.
-- The work is in usp_ApplyReportMenus, run here, at the end of 99-seed.sql and by the API at every start
-- (server/src/db/upgrade.js). Safe to re-run, also on the live database.

create or alter procedure usp_ApplyReportMenus as
begin
  set nocount on;
  if not exists (select 1 from MasterMenu where Menuid = 'M003') return;
  declare @divs varchar(500) = isnull((select string_agg(rtrim(DivCode), ',') from DivisionMaster), 'DIV1001,DIV1002,DIV1003');

  declare @subs table (id varchar(10) primary key, name varchar(100), url varchar(200));
  insert into @subs values
    ('S200', 'All Reports', 'Report/All_Reports.aspx'),
    ('S201', 'Booking Reports', '#'),
    ('S202', 'Operations Reports', '#'),
    ('S203', 'Delivery & POD Reports', '#'),
    ('S204', 'Billing & Accounts Reports', '#'),
    ('S205', 'Vendor & Franchisee Reports', '#'),
    ('S206', 'Admin Reports', '#');
  insert into SubMenu(Menuid, SubMenuid, SubMenuName, SubMenuUrl, ActiveStatus, division)
  select 'M003', s.id, s.name, s.url, 'Y', @divs from @subs s where not exists (select 1 from SubMenu x where x.SubMenuid = s.id);

  declare @items table (id varchar(10) primary key, sub varchar(10), name varchar(100), url varchar(200), batch int);
  insert into @items values
    ('SR101', 'S201', 'Booking Summary', 'Report/Booking_Summary_Report.aspx', 1),
    ('SR102', 'S201', 'Month-wise Booking', 'Report/MonthWiseReport.aspx', 1),
    ('SR103', 'S201', 'Client-wise Sales', 'Report/SalesReport.aspx', 1),
    ('SR104', 'S201', 'Paid / To Pay / TBB', 'Report/PaidToPayReport.aspx', 1),
    ('SR105', 'S201', 'Weight-slab Booking', 'Report/WeightWiseBookingReport.aspx', 1),
    ('SR106', 'S201', 'Lane-wise Booking', 'Report/Lane_Wise_Booking_Report.aspx', 1),
    ('SR107', 'S201', 'Cancelled Dockets', 'Report/cancel_grn_report.aspx', 1),
    ('SR108', 'S201', 'Docket Dimensions', 'Report/GRN_Dimention_Report.aspx', 1),
    ('SR109', 'S201', 'E-Way Bill Expiry', 'Report/Eway_Bill_Expiry_Report.aspx', 1),
    ('SR110', 'S201', 'ODA Dockets', 'Report/ODA_Report.aspx', 1),
    ('SR111', 'S201', 'User Work Summary', 'Report/User_Work_Detail.aspx', 1),
    ('SR112', 'S201', 'Booking & Delivery Summary', 'Report/BookingAndDeliverySummaryReport.aspx', 2),
    ('SR201', 'S202', 'Pickup (PRS) Register', 'Report/Pickup_Register.aspx', 1),
    ('SR202', 'S202', 'Loading Sheet Register', 'Report/LoadingReport.aspx', 1),
    ('SR203', 'S202', 'Manifest Register', 'Report/manifest_Report.aspx', 1),
    ('SR204', 'S202', 'Challan / Truck Loading', 'Report/TruckLoadingReport.aspx', 1),
    ('SR205', 'S202', 'Truck Hire (THC) Summary', 'Report/THCReport.aspx', 1),
    ('SR206', 'S202', 'Arrival Register', 'Report/ArrivalDetails.aspx', 1),
    ('SR207', 'S202', 'Weight Difference', 'Report/Weight_Loss_Report.aspx', 1),
    ('SR208', 'S202', 'Excess / Short Arrival', 'Report/missing_report.aspx', 1),
    ('SR209', 'S202', 'Booking Stock (not manifested)', 'Report/Pending_Document_Report.aspx', 1),
    ('SR210', 'S202', 'Delivery Stock', 'Report/StockReport.aspx', 1),
    ('SR211', 'S202', 'Pending Dockets Age-wise', 'Report/Docket_Agewise_Report.aspx', 1),
    ('SR212', 'S202', 'MIS Report (docket journey)', 'Report/MIS_Report.aspx', 2),
    ('SR213', 'S202', 'Client MIS', 'Report/Mis_Report_Client.aspx', 2),
    ('SR214', 'S202', 'Docket Status', 'Report/Special_Booking_Status_Report.aspx', 2),
    ('SR301', 'S203', 'DRS Register', 'Report/DLY_REPORT.aspx', 1),
    ('SR302', 'S203', 'Delivery Status', 'Report/Delivery_Status_Report.aspx', 1),
    ('SR303', 'S203', 'Undelivered / RTO / Lost', 'Report/Undelivered_Report.aspx', 1),
    ('SR304', 'S203', 'Delivery Performance (SLA)', 'Report/Sla_Generate_Report.aspx', 1),
    ('SR305', 'S203', 'To Pay Collection', 'Report/COLLECTION_REPORT.aspx', 1),
    ('SR306', 'S203', 'POD Dispatch Register', 'Report/poddispatch_0.aspx', 1),
    ('SR307', 'S203', 'POD Pending', 'Report/ReceivedUnreceivedPODReport.aspx', 1),
    ('SR308', 'S203', 'DRS-wise To Pay Collection', 'Report/Money_Receive_DRS_Report.aspx', 2),
    ('SR309', 'S203', 'POD Tracking', 'Report/POD_TrackingReport.aspx', 2),
    ('SR310', 'S203', 'POD Courier to Head Office', 'Report/HO_Copy_Pending_Reports.aspx', 2),
    ('SR311', 'S203', 'POD Dispatched / Not Dispatched', 'Report/DispatchUndispatchPODReport.aspx', 2),
    ('SR401', 'S204', 'Bill Register', 'Report/bill_register.aspx', 1),
    ('SR402', 'S204', 'Billed / Unbilled Dockets', 'Report/Billed_unbilled_report.aspx', 1),
    ('SR403', 'S204', 'Client Outstanding', 'Report/Client_Outstanding_Reports.aspx', 1),
    ('SR404', 'S204', 'Outstanding Age-wise', 'Report/BillAgewise_Report.aspx', 1),
    ('SR405', 'S204', 'Money Receipt (MR) Register', 'Report/mrregister.aspx', 1),
    ('SR406', 'S204', 'GST Output Summary', 'Report/Stax_Payable_Report.aspx', 1),
    ('SR407', 'S204', 'Challan-wise Profit', 'Report/Margin_Report.aspx', 1),
    ('SR408', 'S204', 'Bill Status', 'Report/Bill_Status_Report.aspx', 2),
    ('SR409', 'S204', 'Bill-wise Outstanding', 'Report/client_Bill_Outstanding.aspx', 2),
    ('SR410', 'S204', 'Docket-wise Profit', 'Report/DocketwiseProfit.aspx', 2),
    ('SR501', 'S205', 'Vendor Hire Outstanding', 'Report/Vendor_Outstanding_Reports.aspx', 1),
    ('SR502', 'S205', 'Other Vendor Invoices', 'Report/OtherVendorInvoice_Report.aspx', 1),
    ('SR503', 'S205', 'Franchisee Commission', 'Report/Franchisee_Commission_Report.aspx', 1),
    ('SR504', 'S205', 'Pending Balance Truck Hire (BTH)', 'Report/PendingBTHPaymentReport.aspx', 2),
    ('SR505', 'S205', 'Truck Hire TDS', 'Report/ChallanTDS_Report.aspx', 2),
    ('SR506', 'S205', 'Franchisee Commission Invoices', 'Report/Commission_And_Reimbursement_Consolidated_Report.aspx', 2),
    ('SR507', 'S205', 'Franchisee Branch Business', 'Report/Agent_Branch_Collection_Report.aspx', 2),
    ('SR601', 'S206', 'Docket Stock (Shipper) Status', 'Report/Shipper_Status_Report.aspx', 1),
    ('SR602', 'S206', 'Employee Access Report', 'Report/EmployeeAccess_Report.aspx', 1);
  insert into Sub_SubMenu(SubSubMenuId, Menuid, SubMenuid, SubMenuName, SubMenuUrl, ActiveStatus, division)
  select i.id, 'M003', i.sub, i.name, i.url, 'Y', @divs from @items i
   where not exists (select 1 from Sub_SubMenu x where x.SubSubMenuId = i.id or x.SubMenuUrl = i.url);
  -- first named like the admin page (Admin -> User Access Rights); renamed so the two are not mixed up
  update Sub_SubMenu set SubMenuName = 'Employee Access Report' where SubSubMenuId = 'SR602' and SubMenuName = 'User Access Rights';

  -- report users (access to S020) get each batch once: only users who have none of that batch yet
  declare @grant table (emp varchar(50), batch int);
  insert into @grant
  select distinct p.Employeeid, b.batch from Employee_Permission p cross join (select distinct batch from @items) b
   where p.Sub_Menuid = 'S020' and isnull(p.ActiveStatus, 'Y') = 'Y'
     and not exists (select 1 from Employee_Permission x where x.Employeeid = p.Employeeid
                       and x.Sub_SubMenuid in (select id from @items i where i.batch = b.batch));
  insert into Employee_Permission(Employeeid, MainMenuid, Sub_Menuid, Sub_SubMenuid, ActiveStatus)
  select distinct g.emp, 'M003', 'S200', null, 'Y' from @grant g
   where not exists (select 1 from Employee_Permission x where x.Employeeid = g.emp and x.Sub_Menuid = 'S200');
  insert into Employee_Permission(Employeeid, MainMenuid, Sub_Menuid, Sub_SubMenuid, ActiveStatus)
  select g.emp, 'M003', i.sub, i.id, 'Y' from @grant g join @items i on i.batch = g.batch;
end
GO

exec usp_ApplyReportMenus;
GO
