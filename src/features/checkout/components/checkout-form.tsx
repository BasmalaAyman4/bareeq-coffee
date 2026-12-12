import { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Banknote,
  Bike,
  CheckCircle2,
  Coffee,
  CreditCard,
  Headphones,
  Leaf,
  Loader2,
  NotebookPen,
  Phone,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Store,
  User,
} from 'lucide-react';
import { ImageUpload } from '@/components/ui/image-upload';
import { Select } from '@/components/ui/select';
import site from '@/data/site.json';
import { useI18n } from '@/i18n/i18n-provider';
import { useMoney } from '@/i18n/use-money';
import { formatCurrency } from '@/lib/number-format';
import type { Controller } from '../hooks/use-checkout';
import { fieldErrorMessage, type CheckoutField } from '../validation';

export function CheckoutForm(c: Controller) {
  const { isArabic } = useI18n();
  const money = useMoney();
  const [uploadError, setUploadError] = useState('');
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
            subtitle: label(
              '+ EGP 30.00 to your address',
              '+ EGP 30.00 إلى عنوانك',
            ),
            icon: Bike,
            mobileVisible: true,
          },
        ]
      : []),
  ];

  const paymentOptions = [
    {
      value: 'cash',
      title: label('Cash on pickup / delivery', 'الدفع عند الاستلام'),
      subtitle: label('Pay in cash', 'ادفع كاش عند الاستلام'),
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
            title: label('InstaPay', 'إنستاباي'),
            subtitle: c.transferDetails
              ? label('Instant bank transfer', 'تحويل فوري')
              : label('Currently unavailable', 'غير متاح حاليًا'),
            icon: Smartphone,
            disabled: !c.transferDetails,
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

          {c.staff && (
            <div className="mb-3">
              <label className="mb-1 block text-xs font-semibold text-bareeq-wine">
                {label('Branch', 'الفرع')}
              </label>
              <Select
                value={c.selectedBranch}
                onChange={(event) => {
                  change(c.setBranch, event.target.value);
                  c.setReceiptFile(null);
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
            <div className="mt-3">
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
                      c.setReceiptFile(null);
                      setUploadError('');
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
            <div className="mt-3 rounded-2xl border border-solid border-[#741f28]/20 bg-[#fffcf8] p-3.5">
              <p className="m-0 text-xs font-semibold text-[#7a5d52]">
                {label(
                  'InstaPay receiving number / address',
                  'رقم أو عنوان التحويل عبر إنستاباي',
                )}
              </p>
              <strong
                className="mt-1 block whitespace-pre-wrap text-lg text-bareeq-wine"
                dir="ltr"
              >
                {c.transferDetails}
              </strong>
              <p className="my-2 text-xs text-[#6f5349]">
                {c.quote
                  ? label(
                      `Transfer exactly ${money(c.quote.total_minor, c.quote.currency)} and upload your receipt.`,
                      `حوّل ${money(c.quote.total_minor, c.quote.currency)} وارفع صورة الإيصال.`,
                    )
                  : label(
                      `Estimated total: ${money(c.estimatedTotal)}. Upload your receipt below.`,
                      `الإجمالي المبدئي: ${money(c.estimatedTotal)}. ارفع صورة الإيصال بالأسفل.`,
                    )}
              </p>
              <ImageUpload
                file={c.receiptFile}
                disabled={c.busy}
                onChange={(file) => {
                  c.setReceiptFile(file);
                  setUploadError('');
                }}
                onInvalid={setUploadError}
                title={label(
                  'Upload your InstaPay receipt',
                  'ارفع صورة إيصال إنستاباي',
                )}
              />
              {uploadError && (
                <p
                  className="mt-2 text-xs font-medium text-[#b42318]"
                  role="alert"
                >
                  {uploadError}
                </p>
              )}
              {c.receiptFile && (
                <p role="status" className="mt-2 text-xs text-bareeq-wine">
                  {label('Receipt selected: ', 'تم اختيار الإيصال: ')}
                  {c.receiptFile.name}
                </p>
              )}
            </div>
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
          disabled={c.busy || !c.canOrder}
          className="flex min-h-[54px] w-full items-center justify-center gap-3 rounded-2xl border-0 bg-bareeq-burgundy px-5 text-base font-bold text-[#fff9f1] shadow-[0_10px_24px_rgba(116,31,40,0.24)] transition hover:bg-bareeq-wine disabled:opacity-55"
        >
          {c.busy ? (
            <Loader2 size={19} className="animate-spin" aria-hidden="true" />
          ) : (
            <CheckCircle2
              size={19}
              className="hidden lg:inline-block"
              aria-hidden="true"
            />
          )}
          <span>
            {c.busy
              ? label('Confirming order…', 'جاري تأكيد الطلب…')
              : label('Confirm order', 'تأكيد الطلب')}
          </span>
          <span
            aria-hidden="true"
            className="hidden h-4 w-px bg-white/30 lg:inline-block"
          />
          <bdi dir="ltr" className="hidden text-sm font-bold lg:inline-block">
            {formatCurrency(activeTotalMinor / 100, activeCurrency, 'en')}
          </bdi>
          <span className="lg:hidden" aria-hidden="true">
            {isArabic ? <ArrowLeft size={18} /> : <ArrowRight size={18} />}
          </span>
        </button>

        {/* Desktop Trust Strip */}
        <div className="hidden grid-cols-3 gap-3 pt-1 text-center lg:grid">
          <div className="flex items-center justify-center gap-2 border-0 border-e border-solid border-[#e7d6cd] px-3 py-1">
            <Leaf
              size={17}
              className="text-bareeq-burgundy"
              aria-hidden="true"
            />
            <div className="text-start">
              <p className="m-0 text-xs font-bold text-bareeq-wine">
                {label('Freshly prepared', 'تحضير طازج')}
              </p>
              <p className="m-0 text-[11px] text-[#7a5d52]">
                {label('Made to order', 'يُجهز طلبك فورًا بأفضل جودة')}
              </p>
            </div>
          </div>
          <div className="flex items-center justify-center gap-2 border-0 border-e border-solid border-[#e7d6cd] px-3 py-1">
            <ShieldCheck
              size={17}
              className="text-bareeq-burgundy"
              aria-hidden="true"
            />
            <div className="text-start">
              <p className="m-0 text-xs font-bold text-bareeq-wine">
                {label('Secure checkout', 'دفع آمن')}
              </p>
              <p className="m-0 text-[11px] text-[#7a5d52]">
                {label('Protected details', 'معلوماتك محمية دائمًا')}
              </p>
            </div>
          </div>
          <div className="flex items-center justify-center gap-2 px-3 py-1">
            <Headphones
              size={17}
              className="text-bareeq-burgundy"
              aria-hidden="true"
            />
            <div className="text-start">
              <p className="m-0 text-xs font-bold text-bareeq-wine">
                {label('Fast support', 'دعم سريع')}
              </p>
              <p className="m-0 text-[11px] text-[#7a5d52]">
                {label('Here whenever you need', 'نحن هنا لمساعدتك في أي وقت')}
              </p>
            </div>
          </div>
        </div>
      </fieldset>
    </form>
  );
}
