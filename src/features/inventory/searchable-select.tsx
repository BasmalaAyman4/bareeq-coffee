import { useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Popover } from 'radix-ui';
import { UIButton } from '@/components/ui/button';
import { SearchInput } from '@/components/ui/search-input';
import { useDebouncedSearch } from './hooks';
import { useInventoryLabels } from './ui';
import type { Page } from './types';

export function SearchableSelect<Item extends { id: string }>({
  queryKey,
  loadPage,
  value,
  onSelect,
  optionLabel,
  excluded,
  disabled,
  isDisabled,
  labels,
}: {
  queryKey: readonly unknown[];
  loadPage: (search: string, page: number) => Promise<Page<Item>>;
  value?: Item;
  onSelect: (item: Item) => void;
  optionLabel: (item: Item) => string;
  excluded: ReadonlySet<string>;
  disabled?: boolean;
  isDisabled?: (item: Item) => boolean;
  labels?: { field: string; placeholder: string; search: string };
}) {
  const { label, isArabic } = useInventoryLabels();
  const fieldLabel = labels?.field ?? label('صنف المخزون', 'Inventory item');
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const term = useDebouncedSearch(search);
  const results = useInfiniteQuery({
    queryKey: [...queryKey, term],
    enabled: open,
    initialPageParam: 1,
    queryFn: ({ pageParam }) => loadPage(term, pageParam),
    getNextPageParam: (page, pages, index) =>
      page.rows.length &&
      pages.reduce((total, current) => total + current.rows.length, 0) <
        page.total
        ? index + 1
        : undefined,
  });
  const options = results.data?.pages.flatMap((page) => page.rows) ?? [];
  const searching = results.isPending || term !== search;

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setSearch('');
      }}
    >
      <Popover.Trigger asChild>
        <UIButton
          tone="secondary"
          disabled={disabled}
          className="w-full justify-start"
          aria-label={
            value ? `${fieldLabel}: ${optionLabel(value)}` : fieldLabel
          }
        >
          <span className="truncate">
            {value
              ? optionLabel(value)
              : (labels?.placeholder ?? label('اختر صنفًا', 'Select an item'))}
          </span>
        </UIButton>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          dir={isArabic ? 'rtl' : 'ltr'}
          aria-label={fieldLabel}
          align="start"
          sideOffset={4}
          className="z-[80] grid w-[var(--radix-popover-trigger-width)] max-w-[calc(100vw-2rem)] gap-2 rounded-xl border border-[#DDD3CA] bg-white p-2 shadow-lg"
        >
          <SearchInput
            aria-label={
              labels?.search ??
              label('ابحث بالاسم أو رمز الصنف', 'Search by item name or SKU')
            }
            placeholder={
              labels?.search ??
              label('ابحث بالاسم أو رمز الصنف', 'Search by name or SKU')
            }
            value={search}
            onChange={(event) => setSearch(event.target.value.slice(0, 120))}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.preventDefault();
            }}
          />
          <div
            className="grid max-h-52 gap-1 overflow-auto"
            onScroll={(event) => {
              const list = event.currentTarget;
              if (
                !searching &&
                !results.isFetchNextPageError &&
                results.hasNextPage &&
                !results.isFetching &&
                list.scrollHeight - list.scrollTop - list.clientHeight < 40
              )
                void results.fetchNextPage();
            }}
          >
            {searching ? (
              <small role="status">{label('جارٍ البحث…', 'Searching…')}</small>
            ) : (
              <>
                {options.map((item) => (
                  <UIButton
                    key={item.id}
                    tone="quiet"
                    size="sm"
                    className="justify-start"
                    disabled={excluded.has(item.id) || isDisabled?.(item)}
                    onClick={() => {
                      onSelect(item);
                      setOpen(false);
                      setSearch('');
                    }}
                  >
                    {optionLabel(item)}
                  </UIButton>
                ))}
                {!options.length && !results.isError && (
                  <small>
                    {label('لا توجد أصناف مطابقة', 'No matching items')}
                  </small>
                )}
                {results.isError && !options.length && (
                  <UIButton
                    tone="quiet"
                    size="xs"
                    onClick={() => void results.refetch()}
                  >
                    {label('أعد البحث', 'Retry search')}
                  </UIButton>
                )}
                {results.hasNextPage && (
                  <UIButton
                    tone="quiet"
                    size="xs"
                    disabled={results.isFetching}
                    onClick={() => void results.fetchNextPage()}
                  >
                    {label('عرض مزيد من الأصناف', 'Show more items')}
                  </UIButton>
                )}
              </>
            )}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
