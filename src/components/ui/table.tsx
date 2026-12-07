import { cn } from '@/lib/utils';
import { formatQuantity } from '@/lib/number-format';
import type { ReactNode } from 'react';
import { UIButton } from './button';
import { Select } from './select';
import { useI18n } from '@/i18n/i18n-provider';

export function TableFrame({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'overflow-x-auto rounded-2xl border border-solid border-[#E7DFD8] bg-white shadow-[0_1px_3px_rgba(33,22,19,0.03)]',
        className,
      )}
    >
      <table className="w-full border-collapse text-start text-sm text-[#211613] [&_td]:px-4 [&_td]:py-3.5 [&_th]:bg-[#F6F1EC] [&_th]:px-4 [&_th]:py-3 [&_th]:text-start [&_th]:text-xs [&_th]:font-bold [&_th]:text-[#6D5F59] [&_tr]:border-b [&_tr]:border-[#EFE9E3] last:[&_tbody_tr]:border-b-0">
        {children}
      </table>
    </div>
  );
}

export type DataColumn<Row> = {
  key: string;
  header: ReactNode;
  cell: (row: Row, index: number) => ReactNode;
  align?: 'start' | 'end' | 'center';
  className?: string;
  hideOnMobile?: boolean;
};

export function DataTable<Row extends object>({
  columns,
  rows,
  empty = 'Nothing to show yet.',
  title,
  count,
  headerActions,
  selectedRowKey,
  getRowKey,
  onRowClick,
  mobileCard,
  footer,
  className,
}: {
  columns: DataColumn<Row>[];
  rows: Row[];
  empty?: ReactNode;
  title?: ReactNode;
  count?: number;
  headerActions?: ReactNode;
  selectedRowKey?: string | number | null;
  getRowKey?: (row: Row, index: number) => string | number;
  onRowClick?: (row: Row) => void;
  mobileCard?: (row: Row, index: number) => ReactNode;
  footer?: ReactNode;
  className?: string;
}) {
  const resolveKey = (row: Row, index: number) =>
    getRowKey
      ? getRowKey(row, index)
      : ((row as { id?: string | number }).id ?? index);
  const { language } = useI18n();
  const renderCell = (column: DataColumn<Row>, row: Row, index: number) => {
    const value = column.cell(row, index);
    return typeof value === 'number' ? formatQuantity(value, language) : value;
  };

  return (
    <div
      className={cn(
        'overflow-hidden rounded-2xl border border-solid border-[#E7DFD8] bg-white shadow-[0_1px_3px_rgba(33,22,19,0.03)]',
        className,
      )}
    >
      {(title || headerActions) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-solid border-[#EFE9E3] px-4 py-3.5 sm:px-5">
          <div className="flex items-center gap-2 text-sm font-bold text-[#2E1E1B]">
            {typeof count === 'number' && (
              <span
                className="size-2 rounded-full bg-[#16A34A]"
                aria-hidden="true"
              />
            )}
            <span>{title}</span>
            {typeof count === 'number' && (
              <span className="text-xs font-bold text-[#741F28]">
                ({formatQuantity(count, language)})
              </span>
            )}
          </div>
          {headerActions && (
            <div className="flex flex-wrap items-center gap-2">
              {headerActions}
            </div>
          )}
        </div>
      )}

      {/* Mobile card list */}
      <div className="divide-y divide-[#EFE9E3] md:hidden">
        {rows.length ? (
          rows.map((row, index) => {
            const key = resolveKey(row, index);
            const selected =
              selectedRowKey !== undefined &&
              selectedRowKey !== null &&
              selectedRowKey === key;
            if (mobileCard) {
              return (
                <div
                  key={key}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={cn(
                    'p-4 transition-colors',
                    selected && 'bg-[#FBF0EE]',
                    onRowClick && 'cursor-pointer hover:bg-[#FAF7F4]',
                  )}
                >
                  {mobileCard(row, index)}
                </div>
              );
            }
            return (
              <div
                key={key}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={cn(
                  'grid gap-2.5 p-4',
                  selected && 'bg-[#FBF0EE]',
                  onRowClick && 'cursor-pointer hover:bg-[#FAF7F4]',
                )}
              >
                {columns
                  .filter((c) => !c.hideOnMobile)
                  .map((column) => (
                    <div
                      key={column.key}
                      className="flex items-center justify-between gap-3 text-sm"
                    >
                      <span className="text-xs font-semibold text-[#7A6E68]">
                        {column.header}
                      </span>
                      <div className="text-end font-medium text-[#211613]">
                        {renderCell(column, row, index)}
                      </div>
                    </div>
                  ))}
              </div>
            );
          })
        ) : (
          <div className="px-4 py-10 text-center text-sm text-[#7A6E68]">
            {empty}
          </div>
        )}
      </div>

      {/* Desktop table */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full min-w-[38rem] border-collapse text-start text-sm text-[#211613]">
          <thead className="bg-[#F6F1EC] text-xs font-bold text-[#6D5F59]">
            <tr>
              {columns.map((column) => (
                <th
                  className={cn(
                    'px-4 py-3 text-start whitespace-nowrap',
                    column.align === 'end' && 'text-end',
                    column.align === 'center' && 'text-center',
                    column.className,
                  )}
                  key={column.key}
                  scope="col"
                >
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EFE9E3]">
            {rows.length ? (
              rows.map((row, index) => {
                const key = resolveKey(row, index);
                const selected =
                  selectedRowKey !== undefined &&
                  selectedRowKey !== null &&
                  selectedRowKey === key;
                return (
                  <tr
                    key={key}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    className={cn(
                      'transition-colors',
                      selected ? 'bg-[#FBF0EE]' : 'hover:bg-[#FAF7F4]/80',
                      onRowClick && 'cursor-pointer',
                    )}
                  >
                    {columns.map((column) => (
                      <td
                        className={cn(
                          'px-4 py-3.5 align-middle',
                          column.align === 'end' && 'text-end',
                          column.align === 'center' && 'text-center',
                          column.className,
                        )}
                        key={column.key}
                      >
                        {renderCell(column, row, index)}
                      </td>
                    ))}
                  </tr>
                );
              })
            ) : (
              <tr>
                <td
                  className="px-4 py-12 text-center text-sm text-[#7A6E68]"
                  colSpan={columns.length}
                >
                  {empty}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {footer && (
        <div className="border-t border-solid border-[#EFE9E3] bg-[#FAF8F6] px-4 py-3 sm:px-5">
          {footer}
        </div>
      )}
    </div>
  );
}

export function TablePagination({
  page,
  total,
  pageSize = 20,
  onPage,
  onPageSize,
  pageSizeOptions,
}: {
  page: number;
  total: number;
  pageSize?: number;
  onPage: (page: number) => void;
  onPageSize?: (size: number) => void;
  pageSizeOptions?: number[];
}) {
  const { isArabic, language } = useI18n();
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, total);

  const visiblePages: number[] = [];
  const from = Math.max(1, page - 2);
  const to = Math.min(totalPages, from + 4);
  for (let p = Math.max(1, to - 4); p <= to; p++) {
    visiblePages.push(p);
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs text-[#6D5F59]">
      <span>
        {isArabic
          ? `عرض ${formatQuantity(start, language)}–${formatQuantity(end, language)} من ${formatQuantity(total, language)}`
          : `Showing ${formatQuantity(start, language)}–${formatQuantity(end, language)} of ${formatQuantity(total, language)}`}
      </span>
      <div className="flex flex-wrap items-center gap-1.5">
        <UIButton
          tone="secondary"
          size="icon"
          className="size-8 rounded-lg"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
          aria-label={isArabic ? 'السابق' : 'Previous'}
          leadingIcon={isArabic ? 'chevronRight' : 'chevronLeft'}
        />
        {visiblePages.map((p) => (
          <UIButton
            key={p}
            size="xs"
            tone={p === page ? 'primary' : 'secondary'}
            className="size-8 rounded-lg p-0"
            onClick={() => onPage(p)}
          >
            {p}
          </UIButton>
        ))}
        <UIButton
          tone="secondary"
          size="icon"
          className="size-8 rounded-lg"
          disabled={page >= totalPages}
          onClick={() => onPage(page + 1)}
          aria-label={isArabic ? 'التالي' : 'Next'}
          leadingIcon={isArabic ? 'chevronLeft' : 'chevronRight'}
        />
      </div>
      {onPageSize && pageSizeOptions && (
        <div className="flex items-center gap-2">
          <Select
            aria-label={isArabic ? 'لكل صفحة' : 'Per page'}
            wrapperClassName="w-24"
            className="!h-8 !rounded-lg !py-1 !text-xs"
            value={pageSize}
            onChange={(e) => onPageSize(Number(e.target.value))}
          >
            {pageSizeOptions.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </Select>
          <span>{isArabic ? 'لكل صفحة' : 'per page'}</span>
        </div>
      )}
    </div>
  );
}
