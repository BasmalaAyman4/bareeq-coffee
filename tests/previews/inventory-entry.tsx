import { createRoot } from 'react-dom/client';
import { BackendProvider } from '@/providers/query-provider';
import { I18nProvider, useI18n } from '@/i18n/i18n-provider';
import { InventoryWorkspace } from '@/features/inventory/inventory-workspace';
import { UIButton } from '@/components/ui/button';
function Preview() {
  const { isArabic, toggleLanguage } = useI18n();
  return (
    <>
      <header className="preview-header">
        <strong>bareeq</strong>
        <span>
          {isArabic
            ? 'معاينة محلية · بيانات تجريبية فقط'
            : 'LOCAL PREVIEW · TEST DATA ONLY'}
        </span>
        <UIButton tone="secondary" onClick={toggleLanguage}>
          {isArabic ? 'EN' : 'عربي'}
        </UIButton>
      </header>
      <main
        style={{ maxWidth: 1200, margin: 'auto', padding: '24px 16px 80px' }}
      >
        <InventoryWorkspace userId="10000000-0000-4000-8000-000000000001" />
      </main>
    </>
  );
}
createRoot(document.getElementById('root')!).render(
  <I18nProvider>
    <BackendProvider>
      <Preview />
    </BackendProvider>
  </I18nProvider>,
);
