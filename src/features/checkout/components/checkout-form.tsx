import {
  Banknote,
  Bike,
  Coffee,
  Info,
  CreditCard,
  NotebookPen,
  Phone,
  ShoppingBag,
  Smartphone,
  Store,
  User,
} from 'lucide-react';
import { Select } from '@/components/ui/select';
import site from '@/data/site.json';
import { useI18n } from '@/i18n/i18n-provider';
import { formatCurrency } from '@/lib/number-format';
import type { Controller } from '../hooks/use-checkout';
import { fieldErrorMessage, type CheckoutField } from '../validation';

export function CheckoutForm(c: Controller) {
  const { isArabic } = useI18n();
  const label = (en: string, ar: string) => (isArabic ? ar : en);

  const change = (set: (value: string) => void, value: string) => {
    set(value);
    c.setQuote(null);
  };

  const errorText = (field: CheckoutField) =>
    c.fieldErrors[field] ? (
      <span
        id={`checkout-${field}-error`}
        role="alert"
        className="mt-1 block text-xs font-medium text-[#b42318]"
      >
        {fieldErrorMessage(field, isArabic)}
      </span>
    ) : null;

  const branchLabel =
    c.menu.data?.branches.find((b) => b.id === c.selectedBranch)?.name ??
    label('Bareeq – Helwan', 'بريق – حلوان');

  const fulfillmentOptions = [
    {
      value: 'dine_in',
      title: label('Dine-in', 'داخل المقهى'),
      subtitle: label('Enjoy at the café', 'تناول الطلب في المكان'),
      icon: Coffee,
      mobileVisible: false,
    },
    {
      value: 'takeaway',
      title: label('Takeaway', 'استلام من الفرع'),
      subtitle: branchLabel,
      icon: Store,
      mobileVisible: true,
    },
    ...(!c.staff
      ? [
          {
            value: 'delivery',
            title: label('Delivery', 'توصيل للعنوان'),
            subtitle: label('Fee depends on your area', 'الرسوم حسب المنطقة'),
            icon: Bike,
            mobileVisible: true,
          },
        ]
      : []),
  ];

  const paymentOptions = [
    {
      value: 'cash',
      title: label('Cash on collection', 'كاش عند الاستلام'),
      subtitle: '',
      icon: Banknote,
      disabled: false,
    },
    ...(c.staff
      ? [
          {
            value: 'card',
            title: label('Visa / Fawry', 'فيزا / فوري'),
            subtitle: label('Card terminal', 'بطاقة بنكية'),
            icon: CreditCard,
            disabled: false,
          },
        ]
      : [
          {
            value: 'instapay',
            title: label('InstaPay on collection', 'إنستا باي عند الاستلام'),
            subtitle:
              c.paymentMethods?.instapay ||
              c.paymentMethods?.failed ||
              !c.paymentMethods
                ? ''
                : label(
                    'Unavailable for this branch or order type',
                    'غير متاح لهذا الفرع أو نوع الطلب',
                  ),
            icon: Smartphone,
            disabled: !c.paymentMethods?.instapay,
          },
        ]),
  ];

  const activeTotalMinor = c.quote?.total_minor ?? c.estimatedTotal;
  const activeCurrency = c.quote?.currency ?? site.currency;

  return (
    <form
      ref={c.formRef}
      noValidate
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void c.confirmOrder();
      }}
    >
      <fieldset
        disabled={c.busy}
        className="m-0 grid min-w-0 gap-4 border-0 p-0"
      >
        {/* Card 1: Personal Details */}
        <section className="rounded-[22px] border border-solid border-[#e8d9d0] bg-white p-4 shadow-[0_4px_18px_rgba(33,22,19,0.03)] sm:p-5">
          <div className="mb-3 flex items-center gap-2">
            <User
              size={18}
              className="text-bareeq-burgundy"
              aria-hidden="true"
            />
            <div>
              <h2 className="m-0 text-base font-bold text-bareeq-wine">
                {label('Personal details', 'البيانات الشخصية')}
              </h2>
              <p className="m-0 hidden text-xs text-[#7a5d52] lg:block">
                {label(
                  'We need a few quick details to prepare your order.',
                  'نحتاج بعض البيانات البسيطة لتجهيز طلبك بسهولة.',
                )}
              </p>
            </div>
          </div>

          {(c.staff || (c.menu.data?.branches.length ?? 0) > 1) && (
            <div className="mb-3">
              <label className="mb-1 block text-xs font-semibold text-bareeq-wine">
                {label('Branch', 'الفرع')}
              </label>
              <Select
                value={c.selectedBranch}
                onChange={(event) => {
                  change(c.setBranch, event.target.value);
                }}
              >
                {c.menu.data?.branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </Select>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="checkout-name"
                className="mb-1.5 block text-xs font-semibold text-bareeq-wine"
              >
                {label('Full name *', 'الاسم الكامل *')}
              </label>
              <div className="flex min-h-11 items-center gap-2.5 rounded-xl border border-solid border-[#dfd0c7] bg-[#fffcf8] px-3.5 transition focus-within:border-[#741f28] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#741f28]/10">
                <User
                  size={16}
                  className="shrink-0 text-[#8a6e63]"
                  aria-hidden="true"
                />
                <input
                  id="checkout-name"
                  name="name"
                  required={!c.staff}
                  minLength={2}
                  maxLength={80}
                  autoComplete="name"
                  value={c.name}
                  onChange={(event) => change(c.setName, event.target.value)}
                  placeholder={label(
                    'Enter your full name',
                    'أدخل اسمك الكامل',
                  )}
                  aria-invalid={!!c.fieldErrors.name}
                  aria-describedby={
                    c.fieldErrors.name ? 'checkout-name-error' : undefined
                  }
                  className="w-full min-w-0 border-0 bg-transparent text-sm text-bareeq-wine placeholder:text-[#a18c84] focus:outline-none"
                />
              </div>
              {errorText('name')}
            </div>

            <div>
              <label
                htmlFor="checkout-phone"
                className="mb-1.5 block text-xs font-semibold text-bareeq-wine"
              >
                {label('Phone number *', 'رقم الهاتف *')}
              </label>
              <div className="flex min-h-11 items-center gap-2.5 rounded-xl border border-solid border-[#dfd0c7] bg-[#fffcf8] px-3.5 transition focus-within:border-[#741f28] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#741f28]/10">
                <Phone
                  size={16}
                  className="shrink-0 text-[#8a6e63]"
                  aria-hidden="true"
                />
                <input
                  id="checkout-phone"
                  name="phone"
                  required={!c.staff}
                  type="tel"
                  inputMode="tel"
                  dir="ltr"
                  maxLength={30}
                  autoComplete="tel"
                  value={c.phone}
                  onChange={(event) => change(c.setPhone, event.target.value)}
                  placeholder={label('e.g. 01012345678', 'مثال: 01012345678')}
                  aria-invalid={!!c.fieldErrors.phone}
                  aria-describedby={
                    c.fieldErrors.phone ? 'checkout-phone-error' : undefined
                  }
                  className="w-full min-w-0 border-0 bg-transparent text-sm text-bareeq-wine placeholder:text-[#a18c84] focus:outline-none"
                />
              </div>
              {errorText('phone')}
            </div>
          </div>
        </section>

        {/* Card 2: Fulfillment Method */}
        <section className="rounded-[22px] border border-solid border-[#e8d9d0] bg-white p-4 shadow-[0_4px_18px_rgba(33,22,19,0.03)] sm:p-5">
          <div className="mb-3 flex items-center gap-2">
            <ShoppingBag
              size={18}
              className="text-bareeq-burgundy"
              aria-hidden="true"
            />
            <div>
              <h2 className="m-0 text-base font-bold text-bareeq-wine">
                {label('Order type', 'طريقة الاستلام')}
              </h2>
              <p className="m-0 hidden text-xs text-[#7a5d52] lg:block">
                {label(
                  'Choose how you would like to receive your order.',
                  'اختر الطريقة الأنسب لاستلام طلبك.',
                )}
              </p>
            </div>
          </div>

          <div
            role="radiogroup"
            aria-label={label('Order type', 'طريقة الاستلام')}
            className="grid grid-cols-1 gap-2.5 lg:grid-cols-3"
          >
            {fulfillmentOptions.map(
              ({ value, title, subtitle, icon: Icon, mobileVisible }) => {
                const selected = c.fulfillment === value;
                return (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => change(c.setFulfillment, value)}
                    className={
                      (!mobileVisible ? 'hidden lg:flex ' : 'flex ') +
                      'w-full items-center justify-between gap-3 rounded-2xl border border-solid px-3.5 py-3 text-start transition ' +
                      (selected
                        ? 'border-[#741f28] bg-[#fbf0ee] shadow-[0_2px_10px_rgba(116,31,40,0.08)]'
                        : 'border-[#e6d7ce] bg-[#fffcf8] hover:border-[#c99152]')
                    }
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={
                          'grid size-9 shrink-0 place-items-center rounded-xl ' +
                          (selected
                            ? 'bg-white text-bareeq-burgundy'
                            : 'bg-[#f5ebdd]/60 text-bareeq-wine')
                        }
                      >
                        <Icon size={18} strokeWidth={1.85} aria-hidden="true" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-bold text-bareeq-wine">
                          {title}
                        </span>
                        <span className="block truncate text-xs text-[#7a5d52]">
                          {subtitle}
                        </span>
                      </span>
                    </span>
                    <span
                      aria-hidden="true"
                      className={
                        'grid size-5 shrink-0 place-items-center rounded-full border border-solid ' +
                        (selected
                          ? 'border-[#741f28] bg-[#741f28] text-white'
                          : 'border-[#cbb8ae] bg-white')
                      }
                    >
                      {selected && (
                        <span className="size-2 rounded-full bg-white" />
                      )}
                    </span>
                  </button>
                );
              },
            )}
          </div>

          {!c.staff && c.fulfillment === 'delivery' && (
            <div className="mt-3 space-y-3">
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="grid gap-1 text-xs font-semibold text-bareeq-wine">
                  {label('Governorate', 'المحافظة')}
                  <Select
                    value={c.selectedGovernorate ?? ''}
                    onChange={(event) =>
                      c.selectGovernorate(event.target.value)
                    }
                  >
                    <option value="">
                      {label('Choose governorate', 'اختر المحافظة')}
                    </option>
                    {(c.governors ?? []).map((zone) => (
                      <option
                        key={zone.governorate_id}
                        value={zone.governorate_id}
                      >
                        {isArabic ? zone.governorate_ar : zone.governorate_en}
                      </option>
                    ))}
                  </Select>
                </label>
                <label className="grid gap-1 text-xs font-semibold text-bareeq-wine">
                  {label('Delivery area', 'منطقة التوصيل')}
                  <Select
                    value={c.selectedZone?.id ?? ''}
                    disabled={!c.availableZones?.length}
                    onChange={(event) =>
                      c.selectDeliveryZone(event.target.value)
                    }
                  >
                    <option value="">
                      {label('Choose delivery area', 'اختر منطقة التوصيل')}
                    </option>
                    {(c.availableZones ?? []).map((zone) => (
                      <option key={zone.id} value={zone.id}>
                        {isArabic ? zone.name_ar : zone.name_en}
                      </option>
                    ))}
                  </Select>
                </label>
              </div>
              {c.selectedZone && !c.deliveryReady && (
                <p role="status" className="text-xs text-bareeq-wine">
                  {label(
                    'Minimum order for this area',
                    'الحد الأدنى للطلب في هذه المنطقة',
                  )}{' '}
                  <bdi>
                    {formatCurrency(
                      c.selectedZone.minimum_minor / 100,
                      activeCurrency,
                      'en',
                    )}
                  </bdi>
                </p>
              )}
              <label
                htmlFor="checkout-address"
                className="mb-1.5 block text-xs font-semibold text-bareeq-wine"
              >
                {label('Delivery address *', 'عنوان التوصيل *')}
              </label>
              <textarea
                id="checkout-address"
                name="address"
                required
                minLength={5}
                maxLength={300}
                rows={2}
                autoComplete="street-address"
                value={c.address}
                onChange={(event) => change(c.setAddress, event.target.value)}
                placeholder={label(
                  'Street, building, apartment, area',
                  'الشارع، رقم العمارة، الشقة، المنطقة',
                )}
                aria-invalid={!!c.fieldErrors.address}
                aria-describedby={
                  c.fieldErrors.address ? 'checkout-address-error' : undefined
                }
                className="w-full min-w-0 rounded-xl border border-solid border-[#dfd0c7] bg-[#fffcf8] px-3.5 py-2.5 text-sm text-bareeq-wine placeholder:text-[#a18c84] focus:border-[#741f28] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#741f28]/10"
              />
              {errorText('address')}
            </div>
          )}
        </section>

        {/* Card 3: Payment Method */}
        <section className="rounded-[22px] border border-solid border-[#e8d9d0] bg-white p-4 shadow-[0_4px_18px_rgba(33,22,19,0.03)] sm:p-5">
          <div className="mb-3 flex items-center gap-2">
            <CreditCard
              size={18}
              className="text-bareeq-burgundy"
              aria-hidden="true"
            />
            <div>
              <h2 className="m-0 text-base font-bold text-bareeq-wine">
                {label('Payment method', 'طريقة الدفع')}
              </h2>
              <p className="m-0 hidden text-xs text-[#7a5d52] lg:block">
                {label(
                  'Choose your preferred payment method.',
                  'اختر طريقة الدفع المناسبة لك.',
                )}
              </p>
            </div>
          </div>

          <div
            role="radiogroup"
            aria-label={label('Payment method', 'طريقة الدفع')}
            className="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
          >
            {paymentOptions.map(
              ({ value, title, subtitle, icon: Icon, disabled }) => {
                const selected = c.method === value;
                return (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    disabled={disabled}
                    aria-checked={selected}
                    onClick={() => {
                      change(c.setMethod, value);
                    }}
                    className={
                      'flex w-full items-center justify-between gap-3 rounded-2xl border border-solid px-3.5 py-3 text-start transition ' +
                      (selected
                        ? 'border-[#741f28] bg-[#fbf0ee] shadow-[0_2px_10px_rgba(116,31,40,0.08)]'
                        : 'border-[#e6d7ce] bg-[#fffcf8] hover:border-[#c99152]') +
                      (disabled ? ' opacity-55' : '')
                    }
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={
                          'grid size-9 shrink-0 place-items-center rounded-xl ' +
                          (selected
                            ? 'bg-white text-bareeq-burgundy'
                            : 'bg-[#f5ebdd]/60 text-bareeq-wine')
                        }
                      >
                        <Icon size={18} strokeWidth={1.85} aria-hidden="true" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-bold text-bareeq-wine">
                          {title}
                        </span>
                        <span className="block truncate text-xs text-[#7a5d52]">
                          {subtitle}
                        </span>
                      </span>
                    </span>
                    <span
                      aria-hidden="true"
                      className={
                        'grid size-5 shrink-0 place-items-center rounded-full border border-solid ' +
                        (selected
                          ? 'border-[#741f28] bg-[#741f28] text-white'
                          : 'border-[#cbb8ae] bg-white')
                      }
                    >
                      {selected && (
                        <span className="size-2 rounded-full bg-white" />
                      )}
                    </span>
                  </button>
                );
              },
            )}
          </div>

          {c.method === 'instapay' && (
            <p className="mt-3 flex items-start gap-2 rounded-xl bg-bareeq-cream/60 px-3 py-2 text-xs text-bareeq-wine">
              <Info
                size={15}
                className="mt-0.5 shrink-0 text-bareeq-burgundy"
                aria-hidden
              />
              <span>
                {c.fulfillment === 'delivery'
                  ? label(
                      'When your order arrives, transfer the total via InstaPay and show the confirmation to your delivery rider.',
                      'لما طلبك يوصل، حوّل المبلغ عن طريق إنستا باي وورّي المندوب تأكيد التحويل.',
                    )
                  : label(
                      'When collecting your order, transfer the total via InstaPay and show the confirmation to the cashier.',
                      'عند استلام طلبك، حوّل المبلغ عن طريق إنستا باي وورّي الكاشير تأكيد التحويل.',
                    )}
              </span>
            </p>
          )}
          {!c.staff && c.paymentMethods?.cash === false && (
            <p role="status" className="mt-2 text-xs text-bareeq-wine">
              {c.paymentMethods.failed
                ? label(
                    'Payment options could not load. Refresh and try again.',
                    'تعذر تحميل طرق الدفع. حدّث الصفحة وحاول مرة أخرى.',
                  )
                : label(
                    'Choose another branch or order type to continue.',
                    'اختر فرعًا أو نوع طلب آخر للمتابعة.',
                  )}
            </p>
          )}
        </section>

        {/* Card 4: Order Notes */}
        <section className="rounded-[22px] border border-solid border-[#e8d9d0] bg-white p-4 shadow-[0_4px_18px_rgba(33,22,19,0.03)] sm:p-5">
          <label
            htmlFor="checkout-notes"
            className="mb-2 flex items-center gap-2 text-sm font-bold text-bareeq-wine"
          >
            <NotebookPen
              size={17}
              className="text-bareeq-burgundy"
              aria-hidden="true"
            />
            <span>
              {label('Order notes (optional)', 'ملاحظات على الطلب (اختياري)')}
            </span>
          </label>
          <input
            id="checkout-notes"
            name="notes"
            type="text"
            maxLength={500}
            value={c.notes}
            onChange={(event) => change(c.setNotes, event.target.value)}
            placeholder={label(
              'e.g. No sugar / special note for the barista…',
              'مثال: بدون سكر / ملاحظة خاصة للمحضر...',
            )}
            aria-invalid={!!c.fieldErrors.notes}
            aria-describedby={
              c.fieldErrors.notes ? 'checkout-notes-error' : undefined
            }
            className="min-h-11 w-full min-w-0 rounded-xl border border-solid border-[#dfd0c7] bg-[#fffcf8] px-3.5 text-sm text-bareeq-wine placeholder:text-[#a18c84] focus:border-[#741f28] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#741f28]/10"
          />
          {errorText('notes')}
        </section>

        {/* Confirm Order Button */}
        <button
          type="submit"
          disabled={
            c.busy ||
            !c.canOrder ||
            (c.fulfillment === 'delivery' && !c.deliveryReady) ||
            (!c.staff &&
              (!c.paymentMethods?.cash ||
                (c.method === 'instapay' && !c.paymentMethods.instapay)))
          }
          className="flex min-h-[54px] w-full items-center justify-center gap-3 rounded-2xl border-0 bg-bareeq-burgundy px-5 text-base font-bold text-[#fff9f1] shadow-[0_10px_24px_rgba(116,31,40,0.24)] transition hover:bg-bareeq-wine disabled:opacity-55"
        >
          <span>
            {c.busy
              ? label('Confirming order…', 'جاري تأكيد الطلب…')
              : label('Confirm order', 'تأكيد الطلب')}
          </span>
          <bdi dir="ltr" className="text-sm font-bold">
            {formatCurrency(activeTotalMinor / 100, activeCurrency, 'en')}
          </bdi>
        </button>
      </fieldset>
    </form>
  );
}
