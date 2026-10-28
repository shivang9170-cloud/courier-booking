// Shared pieces of the report definitions (defs/courier.js): common filters, the branch / client limits and the docket base
// query. Every value a user chooses reaches SQL as a parameter; the SQL text here is constant.
import { config } from '../../config.js';
import { s } from '../../utils/values.js';

// ------------------------------------------------------------------ filters
export const FROM = { name: 'from', label: 'From', type: 'date', required: true };
export const TO = { name: 'to', label: 'To', type: 'date', required: true };
export const PERIOD = [FROM, TO];
export const CLIENT = { name: 'client', label: 'Client', type: 'client' };
export const MODE = { name: 'mode', label: 'Mode', type: 'mode' };

// ------------------------------------------------------------------ columns
export const col = {
  docket: (key = 'docket_no', title = 'Docket no.') => ({ key, title, type: 'docket' }),
  text: (key, title) => ({ key, title }),
  date: (key, title) => ({ key, title, type: 'date' }),
  num: (key, title, total = 'sum') => ({ key, title, type: 'number', total }),
  wt: (key, title, total = 'sum') => ({ key, title, type: 'weight', total }),
  money: (key, title, total = 'sum') => ({ key, title, type: 'money', total }),
  pct: (key, title, total) => ({ key, title, type: 'percent', total }),
};

/** "Group by" filter: options are the labels of `groups` ({ label: sql expression }). */
export const groupFilter = (groups, def) => ({ name: 'groupBy', label: 'Group by', type: 'select', options: Object.keys(groups), default: def ?? Object.keys(groups)[0] });

/** Head office and admin see every branch (and may pick one); everybody else only their own branch. */
export const seesAllBranches = (user) => user.role === 'admin' || user.currentBranch?.code === config.headOfficeBranch;

/**
 * What a report's run() gets besides the filters: the parameters object (division, period) and helpers that add the
 * branch / client limits as parameters.
 */
export function context(user, f) {
  const params = { div: s(user.divCode), from: f.from || null, to: f.to || null };
  const branch = seesAllBranches(user) ? s(f.branch) : s(user.currentBranch?.code);
  const clientCode = user.role === 'client' ? s(user.userId) : s(f.client);
  return {
    params,
    branch,
    clientCode,
    /** rows of the report's branch: the one chosen (or the user's own); none chosen at head office = all branches */
    branchWhere(col) {
      if (!branch) return '1 = 1';
      params.br = branch;
      return `${col} = @br`;
    },
    /** rows of the chosen client (a client login: always his own); col holds the client code */
    clientWhere(col) {
      if (!clientCode) return '1 = 1';
      params.cl = clientCode;
      return `${col} = @cl`;
    },
    /** a select filter's value as a parameter, or no limit for "All" / empty */
    pick(col, value, name) {
      if (!value || value === 'All') return '1 = 1';
      params[name] = value;
      return `${col} = @${name}`;
    },
  };
}

// ------------------------------------------------------------------ dockets
const STAGE = `case when isnull(try_cast(g.IsCancel as int), 0) = 1 then 'Cancelled'
    when ds.pkt_status = 'DLVRD' then 'Delivered' when ds.pkt_status = 'UNDELIVERED' then 'Undelivered'
    when ds.pkt_status = 'RTO' then 'RTO' when ds.pkt_status = 'LOST' then 'Lost'
    when g.DocketStatus = 'OUT FOR DELIVERY' or g.drs_status is not null then 'Out for delivery'
    when g.DocketStatus = 'ARRIVED' or g.Arrived_status is not null then 'Arrived'
    when g.DocketStatus = 'CHALLAN GENERATED' then 'In transit'
    when g.manifest_status is not null then 'Manifested' else 'Booked' end`;

/**
 * One row per docket with its booking charges (the booking branch's grn_docket_charge row), client (on account of,
 * else the consignor), latest delivery result and stage. `where` is added to the division limit; use it as
 *   with d as (${docketBase('…')}) select … from d
 */
export function docketBase(where = '1 = 1') {
  return `select g.docket_no, cast(g.booking_date as date) as booking_date, g.booking_type, g.booking_mode,
      isnull(bm.mode_name, g.booking_mode) as mode_name, g.customer_type, g.origin_branch, isnull(ob.branch_name, g.origin_branch) as origin_name,
      isnull(oz.zone_name, ob.zone_code) as origin_zone, g.destination, g.destination_branch, isnull(db.branch_name, g.destination_branch) as dest_name,
      g.consigner_name, g.consignee_name, g.consignee_city,
      case when charindex(':', isnull(g.on_account_of, '')) > 0 then left(g.on_account_of, charindex(':', g.on_account_of) - 1)
           else isnull(nullif(g.consigner_name, ''), '') end as client_name,
      case when charindex(':', isnull(g.on_account_of, '')) > 0 then substring(g.on_account_of, charindex(':', g.on_account_of) + 1, 50) else '' end as client_code,
      g.user_id, try_cast(g.ExpectedDate as date) as expected_date, g.ODA_Location as oda_location, g.E_WayBill as eway_bill,
      g.ManualDocketNo as manual_no, g.remarks, isnull(try_cast(g.IsCancel as int), 0) as cancelled, g.CancelRemark as cancel_remark,
      g.cancelled_by, g.DocketStatus as docket_status, g.manifest_status, g.Arrived_status as arrived_status, g.drs_status, g.drs_no,
      g.bill_no, g.Invoice_status as invoice_status, g.current_branch,
      isnull(c.pcs, 0) as pcs, isnull(c.actual_weight, 0) as actual_weight, isnull(c.charge_weight, 0) as charge_weight,
      case when isnull(c.freight, 0) = 0 and isnull(c.FtlRate, 0) > 0 then c.FtlRate else isnull(c.freight, 0) end as freight,
      isnull(c.docket_charge, 0) as docket_charge, isnull(c.other_charge, 0) as other_charge, isnull(c.service_tax, 0) as gst,
      isnull(c.charges, 0) as total, c.freight_type, c.rate_on, c.pod_dispatch, c.PODRCV_status as pod_received,
      ds.pkt_status, cast(ds.rcv_date as date) as delivered_on, ds.rcv_time, ds.rcvr_name, ds.rcvr_phone,
      ds.remarks as delivery_remarks, ds.drs_no as delivery_drs, ${STAGE} as stage
    from grn_master g
    outer apply (select top 1 x.* from grn_docket_charge x where x.Docket_No = g.docket_no
                  order by case when isnull(x.branch, g.origin_branch) = g.origin_branch then 0 else 1 end) c
    outer apply (select top 1 x.pkt_status, x.rcv_date, x.rcv_time, x.rcvr_name, x.rcvr_phone, x.remarks, x.drs_no
                   from delivery_status_entry_details x
                  where x.docket_no = g.docket_no and isnull(x.IsCancelled, 0) = 0 order by x.id desc) ds
    left join branch_master ob on ob.branch_code = g.origin_branch
    left join zone_master oz on oz.zone_code = ob.zone_code
    left join branch_master db on db.branch_code = g.destination_branch
    left join booking_mode bm on bm.mode_code = g.booking_mode
   where g.Division = @div and (${where})`;
}

/**
 * Docket rows of the period (booking date) for the report's branch and client. branchCol: the docket column the branch
 * limit applies to (null: the report limits the branch elsewhere); period false: any booking date.
 */
export function bookedDockets(ctx, extra = '1 = 1', { branchCol = 'g.origin_branch', period = true } = {}) {
  const parts = [branchCol ? ctx.branchWhere(branchCol) : '1 = 1', ctx.clientWhere(`case when charindex(':', isnull(g.on_account_of, '')) > 0
    then substring(g.on_account_of, charindex(':', g.on_account_of) + 1, 50) else '' end`), extra];
  if (period) parts.unshift('g.booking_date between @from and @to');
  return docketBase(parts.join(' and '));
}
