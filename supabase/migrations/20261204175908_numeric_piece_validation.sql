begin;
-- Validate count-based inputs before they create stock obligations. Existing
-- movement/recipe/count RPCs already enforce whole pieces and positive amounts.
alter table public.inventory_items add constraint whole_pieces_required_threshold
  check (base_unit <> 'piece' or minimum_quantity = trunc(minimum_quantity));
alter table public.vendor_items add constraint whole_pieces_required_pack
  check (unit_id <> 'piece' or pack_size = trunc(pack_size));
alter table public.purchase_items add constraint whole_pieces_required_purchase
  check (base_unit <> 'piece' or (
    ordered_quantity * base_factor = trunc(ordered_quantity * base_factor)
    and received_quantity * base_factor = trunc(received_quantity * base_factor)
  ));
commit;
