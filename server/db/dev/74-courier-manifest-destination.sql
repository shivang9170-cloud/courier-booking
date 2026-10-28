-- Manifest destination (2026-10-28, courier booking copy): a manifest goes to a destination city (city master) instead of
-- a branch. branch_code stays for the manifests saved before; new ones leave it empty. Safe to re-run.
if col_length('courier_manifest', 'dest_city') is null
  alter table courier_manifest add dest_city varchar(20) null;   -- city_master.city_code
