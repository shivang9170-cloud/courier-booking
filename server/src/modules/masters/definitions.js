// Declarative definitions for the simple "General" masters.
//
// Each definition reproduces one legacy page (General/*.aspx) and the matching
// ClassLibrary DAL. SQL identifiers here are server-side constants; request
// values only ever reach SQL as parameters.
//
// Shape:
//   key, title, legacyPage       identity + the old URL (used for menu mapping)
//   table, keyField              primary table and business key column
//   fields[]                     drives validation AND the generic React form
//     { name, label, type: text|number|select|status|textarea|checkbox,
//       required, upper, max, createOnly, list, options }
//   listSql                      grid query (select * ... as the old page did)
//   statusValues                 [active, inactive] strings used by this table
//   unique[]                     { field, message } duplicate checks (excluding self)
//   inUse[]                      { sql, message } checks before delete (param @code)
//   blockUpdateWhenInUse[]       same, but blocks updates (legacy validate())
//   create/update/remove         { proc, inputs(body,user), outputs, check } | { sql, inputs }
//   mirrorFleet                  repeat write on the fleet DB (legacy *FMS methods)
//   group                        'general' (GENERAL MASTER menu) | 'master' (MASTER menu) — documentation only
//   autoCode                     { prefix, width } the Add form is opened with the next free code (prefix + number)
//   field.autofill               sql (param @v = the field's new value) returning one row whose columns are other
//                                field names: the form fills them in when the user picks / types this field
//   field.default                value of the field on a new record
//   field.quick                  { master, value } a select whose list is another master: the form offers "+ New …" to
//                                add one there and then (value = the column of the new row the select stores).
//                                Fields with options.master get it automatically (masters.service.js publicDefinition)
//   nameField                    the field a quick add pre-fills with what the user typed (default: first text field
//                                that is not the key)

const ACTIVE = ['Active', 'Deactive'];

const STATE_OPTIONS = { sql: "select state_code as value, state_name as label from state_master where active_flag = 'Active' order by state_name" };
const CITY_OPTIONS = { sql: "select city_code as value, city_name as label from city_master where active_flag = 'Active' order by city_name" };
const Q_STATE = { master: 'state', value: 'state_code' };
const Q_CITY = { master: 'city', value: 'city_code' };

export const definitions = [
  // ------------------------------------------------------------------ State
  {
    key: 'state',
    title: 'State Master',
    legacyPage: 'General/State_Master.aspx',
    table: 'state_master',
    keyField: 'state_code',
    autoCode: { fromName: 2 },
    statusValues: ACTIVE,
    fields: [
      { name: 'state_code', label: 'State Code', type: 'text', required: true, upper: true, max: 10, createOnly: true, list: true },
      { name: 'state_name', label: 'State Name', type: 'text', required: true, upper: true, max: 100, list: true },
      { name: 'StateCode', label: 'GST State Code', type: 'text', max: 5, list: true },
      { name: 'Gstin_No', label: 'GSTIN No', type: 'text', upper: true, max: 20, list: true },
      { name: 'active_flag', label: 'Status', type: 'status', list: true },
    ],
    listSql: 'select * from state_master order by state_name',
    unique: [
      { field: 'state_name', message: 'State name already exists' },
      { field: 'state_code', message: 'State code already exists', createOnly: true },
    ],
    inUse: [
      { sql: 'select top 1 1 from city_master where state_code = @code', message: 'This state is used in City Master' },
      { sql: 'select top 1 1 from DistrictMaster where DistrictState = @code', message: 'This state is used in District Master' },
      { sql: 'select top 1 1 from New_Location_master where State_code = @code', message: 'This state is used in Location Master' },
      { sql: 'select top 1 1 from Branch_Master where State_code = @code', message: 'This state is used in Branch Master' },
      { sql: 'select top 1 1 from MasterFranchise where State = @code', message: 'This state is used in Master Franchisee' },
      { sql: 'select top 1 1 from Franchise_Master where State = @code', message: 'This state is used in Franchisee Master' },
    ],
    create: {
      proc: 'usp_Insert_State_Master',
      inputs: (b) => ({ state_code: b.state_code, state_name: b.state_name, StateCode: b.StateCode, status: b.active_flag, Gstin_No: b.Gstin_No }),
      outputs: { retval: 'Int' },
    },
    update: {
      proc: 'sp_Update_state_master',
      inputs: (b) => ({ state_code: b.state_code, state_name: b.state_name, status: b.active_flag, Gstin_No: b.Gstin_No, StateCode: b.StateCode }),
      outputs: { retval: 'Int' },
    },
    remove: { proc: 'sp_Delete_state_master', inputs: (code) => ({ state_code: code }), outputs: { retval: 'Int' } },
    mirrorFleet: true,
  },

  // ------------------------------------------------------------------ Zone
  {
    key: 'zone',
    title: 'Zone Master',
    legacyPage: 'General/Zone_Master.aspx',
    table: 'zone_master',
    keyField: 'zone_code',
    autoCode: { fromName: 2 },
    statusValues: ACTIVE,
    fields: [
      { name: 'zone_code', label: 'Zone Code', type: 'text', required: true, upper: true, max: 10, createOnly: true, list: true },
      { name: 'zone_name', label: 'Zone Name', type: 'text', required: true, upper: true, max: 100, list: true },
      { name: 'zone_description', label: 'Description', type: 'textarea', max: 250, list: true },
      { name: 'active_flag', label: 'Status', type: 'status', list: true },
    ],
    listSql: 'select * from zone_master order by zone_name',
    unique: [
      { field: 'zone_name', message: 'Zone name already exists' },
      { field: 'zone_code', message: 'Zone code already exists', createOnly: true },
    ],
    // zone_master_dal.validate: the page refused to update a zone used by an active city.
    blockUpdateWhenInUse: [
      { sql: "select top 1 1 from city_master where zone_code = @code and active_flag = 'Active'", message: 'Cannot update zone as it is already in use by an active city' },
    ],
    inUse: [
      { sql: 'select top 1 1 from city_master where zone_code = @code', message: 'This zone is used in City Master' },
      { sql: 'select top 1 1 from Branch_Master where zone_code = @code', message: 'This zone is used in Branch Master' },
      { sql: 'select top 1 1 from MasterFranchise where Zone = @code', message: 'This zone is used in Master Franchisee' },
      { sql: 'select top 1 1 from Franchise_Master where Zone = @code', message: 'This zone is used in Franchisee Master' },
    ],
    create: {
      proc: 'usp_Insert_Zone_Master',
      inputs: (b) => ({ zone_code: b.zone_code, zone_name: b.zone_name, zone_description: b.zone_description, active_flag: b.active_flag }),
      outputs: { retval: 'Int' },
    },
    update: {
      proc: 'Update_zone_master',
      inputs: (b) => ({ zone_code: b.zone_code, zone_name: b.zone_name, zone_description: b.zone_description, active_flag: b.active_flag }),
      outputs: { retval: 'Int' },
    },
    remove: { proc: 'Delete_zone_master', inputs: (code) => ({ zone_code: code }), outputs: { retval: 'Int' } },
    mirrorFleet: true,
  },

  // ------------------------------------------------------------------ City
  {
    key: 'city',
    title: 'City Master',
    legacyPage: 'General/City_Master.aspx',
    table: 'city_master',
    keyField: 'city_code',
    autoCode: { fromName: 3 },
    statusValues: ACTIVE,
    fields: [
      { name: 'city_code', label: 'City Code', type: 'text', required: true, upper: true, max: 10, createOnly: true, list: true },
      { name: 'city_name', label: 'City Name', type: 'text', required: true, upper: true, max: 100, list: true },
      // picking the state fills the zone most of its cities are in
      { name: 'state_code', label: 'State', type: 'select', required: true, options: { master: 'state' }, list: true, display: 'state_name',
        autofill: 'select top 1 zone_code from city_master where state_code = @v group by zone_code order by count(*) desc' },
      { name: 'zone_code', label: 'Zone', type: 'select', required: true, options: { master: 'zone' }, list: true, display: 'zone_name' },
      { name: 'Districtcode', label: 'District', type: 'select', options: { sql: "select DistrictCode as value, DistrictName as label from DistrictMaster where status='Active' order by DistrictName" }, list: true, display: 'DistrictName',
        quick: { master: 'district', value: 'DistrictCode' } },
      { name: 'oda', label: 'ODA', type: 'checkbox', yes: 'yes', no: 'no', list: true },
      { name: 'oda_km', label: 'ODA Km', type: 'number', min: 0, list: true },
      { name: 'active_flag', label: 'Status', type: 'status', list: true },
    ],
    listSql: `select c.*, s.state_name, z.zone_name, d.DistrictName
                 from city_master c
                 left join state_master s on c.state_code = s.state_code
                 left join zone_master z on c.zone_code = z.zone_code
                 left join districtmaster d on d.DistrictCode = c.Districtcode
                order by c.city_name asc`,
    unique: [
      { field: 'city_name', message: 'City name already exists', scope: ['state_code'] },
      { field: 'city_code', message: 'City code already exists', createOnly: true },
    ],
    // city_master_dal.validate + validate_city_bind_to_branch
    blockUpdateWhenInUse: [
      { sql: "select top 1 1 from Branch_Master where city_code = @code and status = 'Active'", message: 'Cannot update city as it is already in use by an active branch' },
    ],
    inUse: [
      { sql: 'select top 1 1 from New_Location_master where City_Code = @code', message: 'This city is used in Location Master' },
      { sql: 'select top 1 1 from Branch_Master where city_code = @code', message: 'This city is used in Branch Master' },
      { sql: 'select top 1 1 from client_Master where city = @code', message: 'This city is used in Client Master' },
      { sql: 'select top 1 1 from MasterFranchise where city = @code', message: 'This city is used in Master Franchisee' },
      { sql: 'select top 1 1 from Franchise_Master where city = @code', message: 'This city is used in Franchisee Master' },
    ],
    create: {
      proc: 'usp_Insert_City_Master',
      inputs: (b) => ({ city_code: b.city_code, city_name: b.city_name, state_code: b.state_code, zone_code: b.zone_code, Active_flag: b.active_flag, Districtcode: b.Districtcode }),
      // usp_Insert_City_Master has no ODA parameters, so the legacy page silently
      // dropped the ODA tick-box on create. Apply them with the update SP.
      followWithUpdate: (b) => b.oda === 'yes' || Number(b.oda_km) > 0,
    },
    update: {
      proc: 'sp_update_City_master',
      inputs: (b) => ({
        city_code: b.city_code, city_name: b.city_name, state_code: b.state_code, zone_code: b.zone_code,
        oda: b.oda, oda_km: Number(b.oda_km) || 0, activ: b.active_flag, Districtcode: b.Districtcode,
      }),
      outputs: { retval: 'Int' },
    },
    remove: { proc: 'Delete_city_master', inputs: (code) => ({ city_code: code }), outputs: { retval: 'Int' } },
    mirrorFleet: true,
  },

  // ------------------------------------------------------------------ Item (package type)
  {
    key: 'item',
    title: 'Item / Package Master',
    legacyPage: 'General/Item_master.aspx',
    table: 'item_master',
    keyField: 'item_code',
    autoCode: { fromName: 3 },
    statusValues: ACTIVE,
    fields: [
      { name: 'item_code', label: 'Package Code', type: 'text', required: true, upper: true, max: 20, createOnly: true, list: true },
      { name: 'item_name', label: 'Package Name', type: 'text', required: true, upper: true, max: 100, list: true },
      { name: 'active_flag', label: 'Status', type: 'status', list: true },
    ],
    listSql: 'select * from item_master order by item_code',
    unique: [
      { field: 'item_name', message: 'Package name already exists' },
      { field: 'item_code', message: 'Package code already exists', createOnly: true },
    ],
    // item_master_dal.validate: refuses changes once dockets use the package.
    blockUpdateWhenInUse: [
      { sql: 'select top 1 1 from grn_master where item_content = @code', message: 'Cannot update as package is in use' },
    ],
    inUse: [
      { sql: 'select top 1 1 from grn_master where item_content = @code', message: 'This package is used in dockets' },
    ],
    create: {
      proc: 'usp_Insert_Item_Master',
      inputs: (b) => ({ item_code: b.item_code, item_name: b.item_name, active_flag: b.active_flag }),
    },
    update: {
      sql: 'update item_master set item_name = @item_name, active_flag = @active_flag where item_code = @item_code',
      inputs: (b) => ({ item_code: b.item_code, item_name: b.item_name, active_flag: b.active_flag }),
    },
    // Legacy deleted "where slno=@item_code" (a bug that compared the id to the code).
    remove: { sql: 'delete from item_master where item_code = @item_code', inputs: (code) => ({ item_code: code }) },
  },

  // ------------------------------------------------------------------ Department
  {
    key: 'department',
    title: 'Department Master',
    legacyPage: 'General/DepartmentMaster.aspx',
    table: 'HeadOfficeDepartmentMaster',
    keyField: 'DepartmentCode',
    autoCode: { fromName: 3 },
    fields: [
      { name: 'DepartmentCode', label: 'Department Code', type: 'text', required: true, upper: true, max: 20, createOnly: true, list: true },
      { name: 'DepartmentName', label: 'Department Name', type: 'text', required: true, max: 100, list: true },
    ],
    listSql: 'select * from HeadOfficeDepartmentMaster order by DepartmentName',
    unique: [
      { field: 'DepartmentName', message: 'Department name already exists' },
      { field: 'DepartmentCode', message: 'Department code already exists', createOnly: true },
    ],
    inUse: [],
    // uspHeadOfficeDepartmentMaster @operation: 1 insert, 2 update, 3 delete
    create: { proc: 'uspHeadOfficeDepartmentMaster', inputs: (b) => ({ DepartmentCode: b.DepartmentCode, DepartmentName: b.DepartmentName, operation: 1 }) },
    update: { proc: 'uspHeadOfficeDepartmentMaster', inputs: (b) => ({ DepartmentCode: b.DepartmentCode, DepartmentName: b.DepartmentName, operation: 2 }) },
    remove: { proc: 'uspHeadOfficeDepartmentMaster', inputs: (code) => ({ DepartmentCode: code, operation: 3 }) },
  },

  // ================================================================== GENERAL MASTER (added 2026-10-09)
  // ------------------------------------------------------------------ District (General/District_Master.aspx)
  {
    key: 'district',
    group: 'general',
    title: 'District Master',
    legacyPage: 'General/District_Master.aspx',
    table: 'DistrictMaster',
    keyField: 'DistrictCode',
    autoCode: { prefix: 'D', width: 3 },
    statusValues: ACTIVE,
    fields: [
      { name: 'DistrictCode', label: 'District Code', type: 'text', required: true, upper: true, max: 20, createOnly: true, list: true },
      { name: 'DistrictName', label: 'District Name', type: 'text', required: true, upper: true, max: 100, list: true },
      { name: 'DistrictState', label: 'State', type: 'select', required: true, options: STATE_OPTIONS, list: true, display: 'state_name', quick: Q_STATE },
      { name: 'status', label: 'Status', type: 'status', list: true },
    ],
    listSql: `select d.*, s.state_name from DistrictMaster d left join state_master s on s.state_code = d.DistrictState
               order by d.DistrictName`,
    unique: [
      { field: 'DistrictName', message: 'District name already exists in this state', scope: ['DistrictState'] },
      { field: 'DistrictCode', message: 'District code already exists', createOnly: true },
    ],
    inUse: [{ sql: 'select top 1 1 from city_master where Districtcode = @code', message: 'This district is used in City Master' }],
    create: {
      sql: 'insert into DistrictMaster(DistrictCode, DistrictName, DistrictState, status) values (@DistrictCode, @DistrictName, @DistrictState, @status)',
      inputs: (b) => ({ DistrictCode: b.DistrictCode, DistrictName: b.DistrictName, DistrictState: b.DistrictState, status: b.status }),
    },
    update: {
      sql: 'update DistrictMaster set DistrictName = @DistrictName, DistrictState = @DistrictState, status = @status where DistrictCode = @DistrictCode',
      inputs: (b) => ({ DistrictCode: b.DistrictCode, DistrictName: b.DistrictName, DistrictState: b.DistrictState, status: b.status }),
    },
    remove: { sql: 'delete from DistrictMaster where DistrictCode = @c', inputs: (code) => ({ c: code }) },
  },

  // ------------------------------------------------------------------ Location (General/NewLocationMaster.aspx)
  {
    key: 'location',
    group: 'general',
    title: 'Location Master',
    legacyPage: 'General/NewLocationMaster.aspx',
    table: 'New_Location_master',
    keyField: 'Location_Code',
    autoCode: { prefix: 'L', width: 3 },
    statusValues: ACTIVE,
    fields: [
      { name: 'Location_Code', label: 'Location Code', type: 'text', required: true, upper: true, max: 20, createOnly: true, list: true },
      { name: 'Location_Name', label: 'Location Name', type: 'text', required: true, upper: true, max: 100, list: true },
      // picking the city fills its state
      { name: 'City_Code', label: 'City', type: 'select', required: true, options: CITY_OPTIONS, list: true, display: 'city_name', quick: Q_CITY,
        autofill: 'select c.state_code as State_code from city_master c where c.city_code = @v' },
      { name: 'State_code', label: 'State', type: 'select', required: true, options: STATE_OPTIONS, list: true, display: 'state_name', quick: Q_STATE },
      // courier booking copy: one branch, no Branch box — a new location is the login's branch, an edit keeps its branch
      { name: 'Pin_Code', label: 'Pin Code', type: 'text', max: 10, list: true },
      { name: 'IsActinve_Flag', label: 'Status', type: 'status', list: true },
    ],
    listSql: `select l.*, c.city_name, s.state_name from New_Location_master l
                left join city_master c on c.city_code = l.City_Code
                left join state_master s on s.state_code = l.State_code
               order by l.Location_Name`,
    unique: [
      { field: 'Location_Name', message: 'Location name already exists in this city', scope: ['City_Code'] },
      { field: 'Location_Code', message: 'Location code already exists', createOnly: true },
    ],
    inUse: [
      { sql: 'select top 1 1 from branch_master where location = @code', message: 'This location is used in Branch Master' },
      { sql: 'select top 1 1 from Pick_Up_grn where Location_Code = @code', message: 'This location is used in pickups' },
      { sql: 'select top 1 1 from ODA_Charge where Location_Code = @code', message: 'This location is used in ODA Charge' },
      { sql: 'select top 1 1 from employee_master where vc_Location_Code = @code', message: 'This location is used in Employee Master' },
      { sql: 'select top 1 1 from client_contract_location where destination_location = @code', message: 'This location is used in client contracts' },
    ],
    create: {
      sql: `insert into New_Location_master(Location_Code, Location_Name, City_Code, State_code, branch_code, Pin_Code, IsActinve_Flag)
            values (@Location_Code, @Location_Name, @City_Code, @State_code, @branch_code, @Pin_Code, @IsActinve_Flag)`,
      inputs: (b, user) => ({ Location_Code: b.Location_Code, Location_Name: b.Location_Name, City_Code: b.City_Code, State_code: b.State_code,
        branch_code: user?.currentBranch?.code ?? '', Pin_Code: b.Pin_Code, IsActinve_Flag: b.IsActinve_Flag }),
    },
    update: {
      sql: `update New_Location_master set Location_Name = @Location_Name, City_Code = @City_Code, State_code = @State_code,
              Pin_Code = @Pin_Code, IsActinve_Flag = @IsActinve_Flag where Location_Code = @Location_Code`,
      inputs: (b) => ({ Location_Code: b.Location_Code, Location_Name: b.Location_Name, City_Code: b.City_Code, State_code: b.State_code,
        Pin_Code: b.Pin_Code, IsActinve_Flag: b.IsActinve_Flag }),
    },
    remove: { sql: 'delete from New_Location_master where Location_Code = @c', inputs: (code) => ({ c: code }) },
  },

  // ------------------------------------------------------------------ Booking mode (Road / Air / Train ...)
  {
    key: 'booking-mode',
    group: 'general',
    title: 'Booking Mode Master',
    legacyPage: 'General/Booking_Mode_Master.aspx',
    table: 'booking_mode',
    keyField: 'mode_code',
    fields: [
      { name: 'mode_code', label: 'Mode Code', type: 'text', required: true, upper: true, max: 10, createOnly: true, list: true },
      { name: 'mode_name', label: 'Mode Name', type: 'text', required: true, upper: true, max: 50, list: true },
    ],
    listSql: 'select * from booking_mode order by mode_name',
    unique: [
      { field: 'mode_name', message: 'Mode name already exists' },
      { field: 'mode_code', message: 'Mode code already exists', createOnly: true },
    ],
    inUse: [
      { sql: 'select top 1 1 from grn_master where booking_mode = @code', message: 'This mode is used on dockets' },
      { sql: 'select top 1 1 from client_rate where mode_id = @code', message: 'This mode is used in client rates' },
    ],
    create: { sql: 'insert into booking_mode(mode_code, mode_name) values (@mode_code, @mode_name)', inputs: (b) => ({ mode_code: b.mode_code, mode_name: b.mode_name }) },
    update: { sql: 'update booking_mode set mode_name = @mode_name where mode_code = @mode_code', inputs: (b) => ({ mode_code: b.mode_code, mode_name: b.mode_name }) },
    remove: { sql: 'delete from booking_mode where mode_code = @c', inputs: (code) => ({ c: code }) },
  },

  // ------------------------------------------------------------------ Delivery mode (door / godown)
  {
    key: 'delivery-mode',
    group: 'general',
    title: 'Delivery Mode Master',
    legacyPage: 'General/Delivery_Mode_Master.aspx',
    table: 'delivery_mode_master',
    keyField: 'mode_code',
    autoCode: { prefix: 'DM-', width: 3 },
    fields: [
      { name: 'mode_code', label: 'Mode Code', type: 'text', required: true, upper: true, max: 20, createOnly: true, list: true },
      { name: 'mode_name', label: 'Mode Name', type: 'text', required: true, upper: true, max: 50, list: true },
    ],
    listSql: 'select * from delivery_mode_master order by mode_code',
    unique: [
      { field: 'mode_name', message: 'Mode name already exists' },
      { field: 'mode_code', message: 'Mode code already exists', createOnly: true },
    ],
    inUse: [{ sql: 'select top 1 1 from grn_master where delivery_mode = @code', message: 'This mode is used on dockets' }],
    create: { sql: 'insert into delivery_mode_master(mode_code, mode_name) values (@mode_code, @mode_name)', inputs: (b) => ({ mode_code: b.mode_code, mode_name: b.mode_name }) },
    update: { sql: 'update delivery_mode_master set mode_name = @mode_name where mode_code = @mode_code', inputs: (b) => ({ mode_code: b.mode_code, mode_name: b.mode_name }) },
    remove: { sql: 'delete from delivery_mode_master where mode_code = @c', inputs: (code) => ({ c: code }) },
  },

  // ------------------------------------------------------------------ Other charge heads on a docket
  {
    key: 'charge-code',
    group: 'general',
    title: 'Charge Code Master',
    legacyPage: 'General/Charge_Code_Master.aspx',
    table: 'charge_code_master',
    keyField: 'mode_code',
    autoCode: { prefix: 'CH', width: 2 },
    fields: [
      { name: 'mode_code', label: 'Charge Code', type: 'text', required: true, upper: true, max: 20, createOnly: true, list: true },
      { name: 'mode_name', label: 'Charge Name', type: 'text', required: true, upper: true, max: 50, list: true },
      // is_tax = 1: a "charge after tax" on the docket (added after GST, no GST on it); 0: a taxable additional charge
      { name: 'is_tax', label: 'Charged after tax (no GST on it)', type: 'checkbox', yes: 1, no: 0, list: true },
    ],
    listSql: 'select * from charge_code_master order by mode_code',
    unique: [
      { field: 'mode_name', message: 'Charge name already exists' },
      { field: 'mode_code', message: 'Charge code already exists', createOnly: true },
    ],
    inUse: [],
    create: { sql: 'insert into charge_code_master(mode_code, mode_name, is_tax) values (@mode_code, @mode_name, @is_tax)', inputs: (b) => ({ mode_code: b.mode_code, mode_name: b.mode_name, is_tax: b.is_tax }) },
    update: { sql: 'update charge_code_master set mode_name = @mode_name, is_tax = @is_tax where mode_code = @mode_code', inputs: (b) => ({ mode_code: b.mode_code, mode_name: b.mode_name, is_tax: b.is_tax }) },
    remove: { sql: 'delete from charge_code_master where mode_code = @c', inputs: (code) => ({ c: code }) },
  },

  // ------------------------------------------------------------------ Nature of business (client master)
  {
    key: 'nature-of-business',
    group: 'general',
    title: 'Nature Of Business Master',
    legacyPage: 'General/Nature_Of_Business_Master.aspx',
    table: 'nature_of_business_master',
    keyField: 'ID',
    fields: [
      { name: 'nob_name', label: 'Nature Of Business', type: 'text', required: true, upper: true, max: 100, list: true },
      { name: 'IsActive', label: 'Active', type: 'checkbox', yes: 1, no: 0, list: true },
    ],
    listSql: 'select * from nature_of_business_master order by nob_name',
    unique: [{ field: 'nob_name', message: 'Already exists' }],
    inUse: [{ sql: 'select top 1 1 from client_Master where nature_of_business_id = @code', message: 'This is used in Client Master' }],
    create: { sql: 'insert into nature_of_business_master(nob_name, IsActive) values (@nob_name, @IsActive)', inputs: (b) => ({ nob_name: b.nob_name, IsActive: b.IsActive }) },
    update: { sql: 'update nature_of_business_master set nob_name = @nob_name, IsActive = @IsActive where ID = @ID', inputs: (b) => ({ ID: Number(b.ID), nob_name: b.nob_name, IsActive: b.IsActive }) },
    remove: { sql: 'delete from nature_of_business_master where ID = @ID', inputs: (code) => ({ ID: Number(code) }) },
  },

  // ------------------------------------------------------------------ Designation (General/Designation_Master.aspx) — employee master
  {
    key: 'designation',
    group: 'general',
    title: 'Designation Master',
    legacyPage: 'General/Designation_Master.aspx',
    table: 'emp_type_master',
    keyField: 'emp_type_code',
    autoCode: { fromName: 3 },
    statusValues: ACTIVE,
    fields: [
      { name: 'emp_type_code', label: 'Designation Code', type: 'text', required: true, upper: true, max: 20, createOnly: true, list: true },
      { name: 'emp_type_name', label: 'Designation', type: 'text', required: true, upper: true, max: 100, list: true },
      { name: 'desig_status', label: 'Status', type: 'status', list: true },
    ],
    listSql: 'select * from emp_type_master order by emp_type_name',
    unique: [
      { field: 'emp_type_name', message: 'Designation already exists' },
      { field: 'emp_type_code', message: 'Designation code already exists', createOnly: true },
    ],
    // emp_type_master_dal.validate: no changes once employees have the designation
    inUse: [{ sql: 'select top 1 1 from employee_master where emptype = @code', message: 'This designation is given to employees' }],
    create: {
      sql: 'insert into emp_type_master(emp_type_code, emp_type_name, desig_status) values (@c, @n, @s)',
      inputs: (b) => ({ c: b.emp_type_code, n: b.emp_type_name, s: b.desig_status }),
    },
    update: {
      sql: 'update emp_type_master set emp_type_name = @n, desig_status = @s where emp_type_code = @c',
      inputs: (b) => ({ c: b.emp_type_code, n: b.emp_type_name, s: b.desig_status }),
    },
    remove: { sql: 'delete from emp_type_master where emp_type_code = @c', inputs: (code) => ({ c: code }) },
  },

  // ------------------------------------------------------------------ Consignor / consignee (Master/ConsignerConsignee.aspx)
  {
    key: 'consignor',
    group: 'master',
    title: 'Consignor / Consignee Master',
    legacyPage: 'Master/ConsignerConsignee.aspx',
    table: 'consigner_master',
    keyField: 'consigner_code',
    autoCode: { prefix: 'CN', width: 3 },
    fields: [
      { name: 'consigner_code', label: 'Party Code', type: 'text', required: true, upper: true, max: 60, createOnly: true, list: true },
      { name: 'company_name', label: 'Party Name', type: 'text', required: true, upper: true, max: 200, list: true },
      // the GSTIN's first two digits are the state: typing it fills the state
      { name: 'GSTIN_No', label: 'GSTIN', type: 'text', upper: true, max: 20, list: true,
        autofill: "select top 1 state_name as state from state_master where StateCode = left(upper(@v), 2) and len(@v) >= 2" },
      { name: 'address', label: 'Address', type: 'textarea', max: 500 },
      // picking a city fills its state
      { name: 'city', label: 'City', type: 'select', list: true,
        options: { sql: "select city_name as value, city_name as label from city_master where active_flag = 'Active' order by city_name" },
        quick: { master: 'city', value: 'city_name' },
        autofill: 'select top 1 s.state_name as state from city_master c join state_master s on s.state_code = c.state_code where c.city_name = @v' },
      { name: 'state', label: 'State', type: 'select', list: true,
        options: { sql: "select state_name as value, state_name as label from state_master where active_flag = 'Active' order by state_name" },
        quick: { master: 'state', value: 'state_name' } },
      { name: 'pin_code', label: 'Pin Code', type: 'text', max: 10, list: true },
      { name: 'phone', label: 'Phone', type: 'text', max: 30, list: true },
    ],
    listSql: "select * from consigner_master where isnull(IsTemp, 'false') <> 'true' order by company_name",
    unique: [
      { field: 'GSTIN_No', message: 'A party with this GSTIN already exists', skipEmpty: true },
      { field: 'consigner_code', message: 'Party code already exists', createOnly: true },
    ],
    inUse: [],
    create: {
      sql: `insert into consigner_master(consigner_code, company_name, address, city, state, pin_code, phone, GSTIN_No, IsTemp)
            values (@consigner_code, @company_name, @address, @city, @state, @pin_code, @phone, @GSTIN_No, 'false')`,
      inputs: (b) => ({ consigner_code: b.consigner_code, company_name: b.company_name, address: b.address, city: b.city, state: b.state,
        pin_code: b.pin_code, phone: b.phone, GSTIN_No: b.GSTIN_No }),
    },
    update: {
      sql: `update consigner_master set company_name = @company_name, address = @address, city = @city, state = @state, pin_code = @pin_code,
              phone = @phone, GSTIN_No = @GSTIN_No where consigner_code = @consigner_code`,
      inputs: (b) => ({ consigner_code: b.consigner_code, company_name: b.company_name, address: b.address, city: b.city, state: b.state,
        pin_code: b.pin_code, phone: b.phone, GSTIN_No: b.GSTIN_No }),
    },
    remove: { sql: 'delete from consigner_master where consigner_code = @c', inputs: (code) => ({ c: code }) },
  },

  // ------------------------------------------------------------------ Forwarder (courier: who bookings are handed to — Manifest)
  {
    key: 'forwarder',
    group: 'master',
    title: 'Forwarder Master',
    legacyPage: 'Master/Forwarder_Master.aspx',
    table: 'courier_forwarder',
    keyField: 'code',
    autoCode: { prefix: 'FW', width: 3 },
    statusValues: ACTIVE,
    fields: [
      { name: 'code', label: 'Code', type: 'text', required: true, upper: true, max: 20, createOnly: true, list: true },
      { name: 'name', label: 'Forwarder Name', type: 'text', required: true, upper: true, max: 150, list: true },
      { name: 'contact_person', label: 'Contact Person', type: 'text', upper: true, max: 100, list: true },
      { name: 'mobile', label: 'Mobile', type: 'text', max: 15, list: true },
      { name: 'address', label: 'Address', type: 'text', upper: true, max: 500 },
      { name: 'gstin', label: 'GSTIN', type: 'text', upper: true, max: 20, list: true },
      { name: 'status', label: 'Status', type: 'status', list: true },
    ],
    listSql: 'select * from courier_forwarder order by name',
    unique: [
      { field: 'name', message: 'Forwarder name already exists' },
      { field: 'code', message: 'Forwarder code already exists', createOnly: true },
    ],
    inUse: [{ sql: 'select top 1 1 from courier_manifest where forwarder_code = @code', message: 'This forwarder is used on manifests' }],
    create: {
      sql: `insert into courier_forwarder(code, name, contact_person, mobile, address, gstin, status)
            values (@code, @name, @contact_person, @mobile, @address, @gstin, @status)`,
      inputs: (b) => ({ code: b.code, name: b.name, contact_person: b.contact_person, mobile: b.mobile, address: b.address, gstin: b.gstin, status: b.status }),
    },
    update: {
      sql: `update courier_forwarder set name = @name, contact_person = @contact_person, mobile = @mobile, address = @address, gstin = @gstin,
              status = @status where code = @code`,
      inputs: (b) => ({ code: b.code, name: b.name, contact_person: b.contact_person, mobile: b.mobile, address: b.address, gstin: b.gstin, status: b.status }),
    },
    remove: { sql: 'delete from courier_forwarder where code = @c', inputs: (code) => ({ c: code }) },
  },
];

export const definitionsByKey = new Map(definitions.map((d) => [d.key, d]));
