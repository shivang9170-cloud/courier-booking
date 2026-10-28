-- Client billing (2026-10-28, courier booking copy): a bill is finalized as it is generated (server/src/modules/clientbill),
-- so INVOICE keeps Client Bill, Client Bill View / Cancel and Bill Receive. Bill Submission, Bill Finalize and the
-- Paid / To Pay bills go off the menu (once; the rows stay, ActiveStatus 'N'). Safe to re-run.
update SubMenu set ActiveStatus = 'N' where SubMenuid in (
  'S062',   -- Bill Submission              (Invoice/Client_Bill_Summation.aspx)
  'S063',   -- Bill Finalize                (Invoice/Bill_Finalized.aspx)
  'S065',   -- Paid / To Pay Bill           (Invoice/client_topay_paid_bill.aspx)
  'S066')   -- Paid / To Pay Bill Finalize  (Invoice/PaidAndTopayBill_Finalized.aspx)
  and ActiveStatus <> 'N';
update SubMenu set SubMenuName = 'Client Bill' where SubMenuid = 'S060' and SubMenuName = 'Client Bill (GST)';
