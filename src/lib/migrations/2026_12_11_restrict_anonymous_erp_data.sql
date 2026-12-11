-- Public careers and tenant branding have separate access paths.
-- Internal ERP tables must never inherit access from the anonymous API role.
do $migration$
declare
  target text;
begin
  foreach target in array array[
    'employees',
    'finance_accounts', 'finance_cash_accounts', 'finance_credit_notes',
    'finance_debit_notes', 'finance_expenses', 'finance_fiscal_periods',
    'finance_invoice_items', 'finance_invoices', 'finance_journal_entries',
    'finance_journal_lines', 'finance_purchase_order_items', 'finance_purchase_orders',
    'finance_purchase_returns', 'finance_treasury', 'finance_vendor_invoice_items',
    'finance_vendor_invoices',
    'fleet_fuel_logs', 'fleet_units', 'fleet_work_orders',
    'hr_departments', 'hr_employees', 'hr_leave_compensations', 'hr_leaves',
    'hr_payroll', 'hr_payroll_runs', 'hr_settlements', 'hr_terminations',
    'project_extracts'
  ] loop
    if to_regclass(format('public.%I', target)) is not null then
      execute format(
        'revoke all privileges on table public.%I from public, anon',
        target
      );
    end if;
  end loop;
end
$migration$;
