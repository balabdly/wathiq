begin;

alter table public.finance_vendor_invoices add column if not exists asset_type text;

-- Reuse the trusted employee and finance delegation checks for the invoker RPC.
grant execute on function public.wathiq_is_finance_approver(uuid, text, numeric) to authenticated;

create function public.wathiq_approve_vendor_invoice(
  p_tenant uuid, p_invoice_id bigint, p_number text, p_lines jsonb
) returns bigint
language plpgsql security invoker
set search_path = ''
as $function$
declare
  invoice public.finance_vendor_invoices%rowtype;
  item public.finance_vendor_invoice_items%rowtype;
  warehouse record;
  warehouse_id bigint;
  material_id bigint;
  before_qty numeric;
  item_unit text;
  voucher_no text;
  receipt_note text;
  journal_id bigint;
begin
  if public.wathiq_current_employee_id(p_tenant) is null then
    raise insufficient_privilege using message = 'لا توجد صلاحية لهذه الشركة';
  end if;

  select * into strict invoice from public.finance_vendor_invoices v
  where v.id = p_invoice_id and v.tenant_id::text = p_tenant::text
  for update;

  if not public.wathiq_is_finance_approver(p_tenant, 'vendor_invoice', invoice.total_amount) then
    raise insufficient_privilege using message = 'اعتماد فاتورة المورد يتطلب صلاحية مالية';
  end if;
  if invoice.status is distinct from 'مسودة' then
    raise invalid_parameter_value using message = 'يجب أن تكون الفاتورة مسودة';
  end if;

  if round(invoice.total_amount, 2) is distinct from (
    select sum(round(line.debit, 2)) from jsonb_to_recordset(p_lines) as line(debit numeric)
  ) then
    raise invalid_parameter_value using message = 'مبلغ القيد لا يطابق إجمالي الفاتورة';
  end if;

  if exists (
    select 1 from public.finance_journal_entries j
    where j.tenant_id::text = p_tenant::text and j.reference_id = p_invoice_id
      and j.reference_type = 'فاتورة مورد' and j.status = 'معتمد'
  ) then
    raise invalid_parameter_value using message = 'يوجد قيد سابق مرتبط بالفاتورة؛ راجع القيد قبل اعتمادها';
  end if;

  if invoice.delivery_to = 'مستودع' then
    warehouse_id := invoice.warehouse_id;
    select w.id, w.branch_id, w.name into strict warehouse from public.warehouses w
    where w.id = warehouse_id and w.tenant_id = p_tenant
    for update;

    receipt_note := 'استلام من فاتورة مورد ' || invoice.invoice_number;
    if exists (
      select 1 from public.stock_ledger s
      where s.tenant_id = p_tenant and s.doc_code = invoice.invoice_number
        and (s.movement_category = 'استلام_مورد'
          or (s.movement_category = 'استلام_عام' and s.dispatch_note = receipt_note))
    ) then
      raise invalid_parameter_value using message = 'يوجد استلام سابق مرتبط بالفاتورة؛ راجع حركة المخزون';
    end if;
    if not exists (select 1 from public.finance_vendor_invoice_items i where i.invoice_id = invoice.id) then
      raise invalid_parameter_value using message = 'لا يمكن استلام فاتورة بلا بنود';
    end if;

    voucher_no := public.generate_txn_number('استلام');
    if nullif(voucher_no, '') is null then
      raise invalid_parameter_value using message = 'تعذر توليد رقم إذن الاستلام';
    end if;
    for item in select * from public.finance_vendor_invoice_items i where i.invoice_id = invoice.id order by i.id
    loop
      if item.quantity is null or item.quantity <= 0 or item.quantity::text in ('NaN', 'Infinity', '-Infinity')
         or nullif(btrim(item.description), '') is null then
        raise invalid_parameter_value using message = 'يوجد بند استلام بكمية أو وصف غير صالح';
      end if;
      item_unit := coalesce(nullif(btrim(item.unit), ''), 'وحدة');

      begin
        select m.id, coalesce(m.qty, 0)
        into strict material_id, before_qty
        from public.materials m
        where m.tenant_id = p_tenant and m.branch_id = warehouse.branch_id
          and m.warehouse_id = warehouse.id and m.name = btrim(item.description)
          and coalesce(m.unit, 'وحدة') = item_unit
        for update;
        update public.materials set qty = before_qty + item.quantity where id = material_id;
      exception
        when no_data_found then
          before_qty := 0;
          insert into public.materials (tenant_id, branch_id, warehouse_id, catalog_no, name, unit, qty, reorder, source)
          values (p_tenant, warehouse.branch_id, warehouse.id, 'VINV-' || invoice.id || '-' || item.id,
            btrim(item.description), item_unit, item.quantity, 0, 'مورد');
        when too_many_rows then
          raise invalid_parameter_value using message = 'يوجد أكثر من صنف مطابق لبند الفاتورة في المستودع';
      end;

      insert into public.stock_ledger (
        tenant_id, branch_id, txn_number, type, movement_category, mat_name, unit, qty,
        qty_before, qty_after, wh_name, vendor_name, doc_code, dispatch_note
      ) values (
        p_tenant, warehouse.branch_id, voucher_no, 'استلام', 'استلام_عام', btrim(item.description),
        item_unit, item.quantity, before_qty, before_qty + item.quantity, warehouse.name,
        invoice.vendor_name, invoice.invoice_number, receipt_note
      );
    end loop;
  end if;

  journal_id := public.wathiq_post_journal_entry(
    p_tenant, p_number, invoice.invoice_date,
    'فاتورة مورد ' || invoice.invoice_number || ' — ' || coalesce(invoice.vendor_name, ''),
    'فاتورة مورد', p_invoice_id, 'آلي', p_lines
  );

  update public.finance_vendor_invoices set status = 'معتمدة' where id = invoice.id;
  if not found then
    raise insufficient_privilege using message = 'تعذر تحديث حالة فاتورة المورد';
  end if;
  return journal_id;
end;
$function$;

revoke all on function public.wathiq_approve_vendor_invoice(uuid, bigint, text, jsonb) from public, anon;
grant execute on function public.wathiq_approve_vendor_invoice(uuid, bigint, text, jsonb) to authenticated;

commit;
